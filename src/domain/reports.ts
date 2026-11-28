import { addDays, defaultTerm, isDateOnly, mondayOf } from "./schedule";

// Pure rules for the admin reports: no database, no clock, no framework. The queries only count; what a count MEANS (full,
// nearly full, a percentage, which term is shown first, how a trend is bucketed) is decided here and tested on its own.

/** A published section with at least this share of its seats taken (and not yet full) is "nearly full". */
export const NEARLY_FULL_PERCENT = 90;

export type SeatStatus = "FULL" | "NEARLY_FULL" | "AVAILABLE" | "EMPTY";

/** Seats still free. Never negative, even if the data were ever over capacity. */
export function seatsLeft(capacity: number, active: number): number {
  return Math.max(0, capacity - active);
}

/**
 * `part` as a percentage of `whole`, to one decimal place and always ROUNDED DOWN, so a section with 199 of 200 seats never reads
 * "100%". Null when there is nothing to divide by: a report shows "—", never NaN or a made-up 0%.
 * (Whole-number arithmetic first, so 57 of 100 is exactly 57, not 56.99999.)
 */
export function percentOf(part: number, whole: number): number | null {
  if (!Number.isFinite(part) || !Number.isFinite(whole) || whole <= 0 || part < 0) return null;
  return Math.floor((part * 1000) / whole) / 10;
}

/**
 * The state of one published section's seats, from exact whole-number comparisons (never from a rounded percentage):
 *  - FULL: every seat is taken;
 *  - NEARLY_FULL: at least {@link NEARLY_FULL_PERCENT} of the seats are taken, but not all;
 *  - EMPTY: nobody is registered;
 *  - AVAILABLE: anything in between.
 */
export function seatStatus(active: number, capacity: number): SeatStatus {
  if (active >= capacity) return "FULL";
  if (active * 100 >= capacity * NEARLY_FULL_PERCENT) return "NEARLY_FULL";
  if (active === 0) return "EMPTY";
  return "AVAILABLE";
}

// --- Which term is shown ----------------------------------------------------------------------------------------

export interface ReportTermChoice {
  id: string;
  /** Date-only text, "YYYY-MM-DD". */
  startDate: string;
  endDate: string;
}

/** "ALL" is the all-terms view. */
export type TermSelection = "ALL" | string;

/**
 * The term the reports start with, when the administrator has not chosen one: the term running today, else the next one to start,
 * else the latest one (the same rule as the student timetable). Null when there is no term at all.
 */
export function defaultReportTerm(terms: readonly ReportTermChoice[], today: string): string | null {
  return defaultTerm(terms, today)?.id ?? null;
}

/**
 * What the `term` address parameter means. "all" is the all-terms view; an id that is a known term is that term; anything else
 * (missing, unknown, someone else's guess) falls back to the default term. With no term at all there is nothing to select (null).
 */
export function resolveTermSelection(requested: string | undefined, terms: readonly ReportTermChoice[], today: string): TermSelection | null {
  if (terms.length === 0) return null;
  if (requested === "all") return "ALL";
  if (requested && terms.some((t) => t.id === requested)) return requested;
  return defaultReportTerm(terms, today);
}

// --- Registration trend -----------------------------------------------------------------------------------------

/** What the database counted for one Cambodia day. */
export interface DayCount {
  /** "YYYY-MM-DD", the day in Cambodia. */
  day: string;
  /** New registrations (a registration made by a section change replaces another one and is not new). */
  registrations: number;
  /** Real cancellations (the cancelled half of a section change is not one). */
  cancellations: number;
}

export type TrendGranularity = "DAY" | "WEEK";

export interface TrendPoint {
  /** The day, or the Monday that starts the week. "YYYY-MM-DD". */
  key: string;
  registrations: number;
  cancellations: number;
  /** registrations - cancellations. */
  net: number;
  /** The running total of `net` since the first registration in scope: the number of active registrations at the end of this point. */
  running: number;
}

export interface Trend {
  granularity: TrendGranularity;
  points: TrendPoint[];
}

/** Up to this many days the trend is one point per day; a longer span is one point per week. */
export const TREND_DAILY_MAX_DAYS = 92;
/** The most points a trend ever has (the latest ones are kept; the running total still counts everything before them). */
export const TREND_MAX_POINTS = 400;

function toUtcMs(day: string): number {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d);
}

/** Whole days from `a` to `b` (both "YYYY-MM-DD"); negative when `b` is earlier. */
export function daysBetween(a: string, b: string): number {
  return Math.round((toUtcMs(b) - toUtcMs(a)) / 86_400_000);
}

/**
 * Turns per-day counts into a trend with no gaps: every day (or week) between the first and last day has a point, with zeros where
 * nothing happened. `include` stretches the range (for example to the days a term's registration opens and closes). Rows that are not
 * valid dates are ignored. With nothing at all, the trend is empty.
 */
export function buildTrend(rows: readonly DayCount[], include?: { from?: string | undefined; to?: string | undefined }): Trend {
  const valid = rows.filter((r) => isDateOnly(r.day));
  const days = [...valid.map((r) => r.day), ...[include?.from, include?.to].filter((d): d is string => !!d && isDateOnly(d))].sort();
  if (days.length === 0) return { granularity: "DAY", points: [] };

  const first = days[0]!;
  const last = days[days.length - 1]!;
  const granularity: TrendGranularity = daysBetween(first, last) + 1 <= TREND_DAILY_MAX_DAYS ? "DAY" : "WEEK";
  const keyOf = (day: string) => (granularity === "DAY" ? day : mondayOf(day));

  const byKey = new Map<string, { registrations: number; cancellations: number }>();
  for (const row of valid) {
    const key = keyOf(row.day);
    const cell = byKey.get(key) ?? { registrations: 0, cancellations: 0 };
    cell.registrations += row.registrations;
    cell.cancellations += row.cancellations;
    byKey.set(key, cell);
  }

  const step = granularity === "DAY" ? 1 : 7;
  const points: TrendPoint[] = [];
  let running = 0;
  for (let key = keyOf(first); key <= keyOf(last); key = addDays(key, step)) {
    const cell = byKey.get(key) ?? { registrations: 0, cancellations: 0 };
    const net = cell.registrations - cell.cancellations;
    running += net;
    points.push({ key, registrations: cell.registrations, cancellations: cell.cancellations, net, running });
  }
  return { granularity, points: points.length > TREND_MAX_POINTS ? points.slice(points.length - TREND_MAX_POINTS) : points };
}
