/**
 * Date and time handling for terms.
 *
 * Two kinds of value, deliberately kept apart:
 *  - DATE-ONLY values (a term's start and end day) have no time and no time zone. They are written
 *    "YYYY-MM-DD" and held as a Date at 00:00 UTC, so no time-zone conversion can ever move them to
 *    another day.
 *  - INSTANTS (when registration opens and closes) are entered as wall-clock time in Cambodia
 *    ("YYYY-MM-DDTHH:mm", what a <input type="datetime-local"> produces), stored in UTC, and shown
 *    again in Cambodia time.
 *
 * Nothing here depends on the time zone of the server or the browser. The Cambodia offset comes from
 * the IANA time-zone database through Intl, not from a hard-coded "+7".
 */

export const CAMBODIA_TIME_ZONE = "Asia/Phnom_Penh";

// Four-digit years only (1000-9999). That avoids the two-digit-year trap in Date.UTC(0..99) and keeps
// every value well inside what PostgreSQL stores.
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const LOCAL_DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;
const MIN_YEAR = 1000;

/** A UTC timestamp for a calendar date and time, or null when that date or time does not exist. */
function utcFromParts(year: number, month: number, day: number, hour = 0, minute = 0): number | null {
  if (year < MIN_YEAR || month < 1 || month > 12 || day < 1 || hour > 23 || minute > 59) return null;
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(hour, minute, 0, 0);
  // JavaScript silently rolls 30 February over to 2 March; reject anything that did not stay put.
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.getTime();
}

const zoneFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: CAMBODIA_TIME_ZONE,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

/** The wall-clock time shown in Cambodia at a given instant. */
function cambodiaWallClock(instant: Date) {
  const parts: Record<string, number> = {};
  for (const part of zoneFormatter.formatToParts(instant)) {
    if (part.type !== "literal") parts[part.type] = Number(part.value);
  }
  return {
    year: parts.year!,
    month: parts.month!,
    day: parts.day!,
    hour: parts.hour!,
    minute: parts.minute!,
    second: parts.second!,
  };
}

/** How far Cambodia's wall clock is ahead of UTC at an instant, in milliseconds. */
function cambodiaOffsetMs(instant: Date): number {
  const w = cambodiaWallClock(instant);
  // The wall-clock reading, written down as if it were UTC (setUTCFullYear keeps years below 100 intact).
  const wallAsUtc = new Date(0);
  wallAsUtc.setUTCFullYear(w.year, w.month - 1, w.day);
  wallAsUtc.setUTCHours(w.hour, w.minute, w.second, 0);
  // Intl reports whole seconds, so compare against the instant rounded down to a second.
  return wallAsUtc.getTime() - Math.floor(instant.getTime() / 1000) * 1000;
}

const pad = (value: number, width = 2) => String(value).padStart(width, "0");

/** Parses "YYYY-MM-DD" into a Date at 00:00 UTC. Returns null for anything that is not a real calendar date. */
export function parseDateOnly(value: string): Date | null {
  const match = DATE_ONLY.exec(value);
  if (!match) return null;
  const time = utcFromParts(Number(match[1]), Number(match[2]), Number(match[3]));
  return time === null ? null : new Date(time);
}

/** The "YYYY-MM-DD" text of a date-only value (read in UTC, where date-only values are anchored). */
export function formatDateOnly(date: Date): string {
  return `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

/**
 * Converts Cambodia wall-clock text ("YYYY-MM-DDTHH:mm") to the instant it names.
 * Returns null for text in any other shape (seconds, a missing "T", an offset) and for times that do not exist.
 */
export function cambodiaLocalToUtc(value: string): Date | null {
  const match = LOCAL_DATE_TIME.exec(value);
  if (!match) return null;
  const wallAsUtc = utcFromParts(Number(match[1]), Number(match[2]), Number(match[3]), Number(match[4]), Number(match[5]));
  if (wallAsUtc === null) return null;

  // Subtract the zone's offset. Applied twice so the answer is right even where the offset itself
  // changes across the wall-clock time (not the case in Cambodia today, but this stays correct if it did).
  const first = new Date(wallAsUtc - cambodiaOffsetMs(new Date(wallAsUtc)));
  return new Date(wallAsUtc - cambodiaOffsetMs(first));
}

/** Converts an instant to Cambodia wall-clock text ("YYYY-MM-DDTHH:mm"), ready for a datetime-local input. */
export function utcToCambodiaLocal(instant: Date): string {
  const w = cambodiaWallClock(instant);
  return `${pad(w.year, 4)}-${pad(w.month)}-${pad(w.day)}T${pad(w.hour)}:${pad(w.minute)}`;
}

/** Today's date in Cambodia ("YYYY-MM-DD") at an instant: the day a student in Phnom Penh is living in right now. */
export function cambodiaToday(instant: Date): string {
  return utcToCambodiaLocal(instant).slice(0, 10);
}

/** The exact shape returned below; narrow enough to be accepted by next-intl's format.dateTime and by Intl.DateTimeFormat. */
export interface MomentFormatOptions {
  dateStyle: "medium";
  timeStyle: "short";
  timeZone: string;
  hourCycle?: "h23";
}

/**
 * Options for showing an instant as a date and time in Cambodia (for next-intl's format.dateTime).
 * Khmer uses a 24-hour clock, because the 12-hour clock would put a Latin "AM" or "PM" inside Khmer text.
 * English keeps AM/PM.
 */
export function cambodiaMomentFormat(locale: string): MomentFormatOptions {
  return {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: CAMBODIA_TIME_ZONE,
    ...(locale === "km" ? { hourCycle: "h23" as const } : {}),
  };
}
