import { registrationWindowState } from "@/domain/registration";
import { percentOf, seatStatus, type DayCount, type SeatStatus } from "@/domain/reports";
import { addDays, compareMeetings, defaultTerm, WEEKDAYS, type Weekday } from "@/domain/schedule";

// What the dashboard's panels mean. Pure: no database, no clock of its own, no framework, so every rule is tested on its own. The
// queries (dashboard.ts) only read; what counts as "needs attention" or "this week" is decided here.

/** How many days the registration chart covers, today included. */
export const TREND_DAYS = 30;
/** How many sections the "Seats by section" list shows. */
export const TOP_SECTIONS = 6;

/** How many courses the "Registrations by course" chart shows. */
export const TOP_COURSES = 6;
/** How many departments the ring names; the rest are added up. */
export const TOP_DEPARTMENTS = 4;

const DAY_MS = 86_400_000;

// --- Registrations, day by day -------------------------------------------------------------------------------------------

export interface DayPoint {
  /** "YYYY-MM-DD", the day in Cambodia. */
  day: string;
  registrations: number;
  cancellations: number;
  /** Active registrations at the end of that day. */
  active: number;
}

/**
 * The last `days` days up to today, with no gaps. The running figure is worked out backwards from the active registrations there are
 * now, so its last point is always the number on the card, whatever happened before the first day.
 */
export function recentDays(rows: readonly DayCount[], today: string, days: number, activeNow: number): DayPoint[] {
  const byDay = new Map(rows.map((row) => [row.day, row]));
  const points: DayPoint[] = [];
  let active = activeNow;
  for (let back = 0; back < days; back++) {
    const day = addDays(today, -back);
    const { registrations = 0, cancellations = 0 } = byDay.get(day) ?? {};
    points.unshift({ day, registrations, cancellations, active });
    active -= registrations - cancellations;
  }
  return points;
}

export function sumOf(points: readonly DayPoint[], key: "registrations" | "cancellations"): number {
  return points.reduce((sum, point) => sum + point[key], 0);
}

// --- Terms ---------------------------------------------------------------------------------------------------------------

export interface DashboardTerm {
  id: string;
  code: string;
  nameEn: string;
  nameKm: string | null;
  /** Date-only text, "YYYY-MM-DD". */
  startDate: string;
  endDate: string;
  registrationOpensAt: Date;
  registrationClosesAt: Date;
}

export type RegistrationBanner =
  | { state: "OPEN"; term: DashboardTerm; daysLeft: number; elapsedPercent: number; others: number }
  | { state: "UPCOMING"; term: DashboardTerm; daysLeft: number }
  | { state: "NONE" };

/**
 * What the top of the dashboard says about registration: the open term that closes first (and how many others are open), else the next
 * one to open, else nothing. Days are rounded up: "1 day left" lasts until the moment it closes.
 */
export function registrationBanner(terms: readonly DashboardTerm[], now: Date): RegistrationBanner {
  const stateOf = (term: DashboardTerm) => registrationWindowState({ opensAt: term.registrationOpensAt, closesAt: term.registrationClosesAt }, now);
  const daysUntil = (moment: Date) => Math.ceil((moment.getTime() - now.getTime()) / DAY_MS);

  const open = terms.filter((term) => stateOf(term) === "OPEN").sort((a, b) => a.registrationClosesAt.getTime() - b.registrationClosesAt.getTime());
  if (open[0]) {
    const [opens, closes] = [open[0].registrationOpensAt.getTime(), open[0].registrationClosesAt.getTime()];
    return { state: "OPEN", term: open[0], daysLeft: daysUntil(open[0].registrationClosesAt), elapsedPercent: Math.round(((now.getTime() - opens) / (closes - opens)) * 100), others: open.length - 1 };
  }
  const next = terms.filter((term) => stateOf(term) === "NOT_OPEN_YET").sort((a, b) => a.registrationOpensAt.getTime() - b.registrationOpensAt.getTime())[0];
  return next ? { state: "UPCOMING", term: next, daysLeft: daysUntil(next.registrationOpensAt) } : { state: "NONE" };
}

/** The term the seat list and the week are about: the running one, else the next, else the latest (the reports' rule). */
export function focusTerm(terms: readonly DashboardTerm[], today: string): DashboardTerm | null {
  return defaultTerm(terms, today);
}

// --- Sections ------------------------------------------------------------------------------------------------------------

export interface DashboardMeeting {
  day: number;
  startTime: string;
  endTime: string;
  room: string | null;
  building: string | null;
}

/** A published or draft section. */
export interface DashboardSection {
  id: string;
  sectionCode: string;
  status: "PUBLISHED" | "DRAFT";
  capacity: number;
  active: number;
  hasInstructor: boolean;
  termId: string;
  course: { code: string; titleEn: string; titleKm: string | null };
  meetings: DashboardMeeting[];
}

export interface SeatRow extends DashboardSection {
  percent: number | null;
  seats: SeatStatus;
}

const byName = (a: DashboardSection, b: DashboardSection) => a.course.code.localeCompare(b.course.code) || a.sectionCode.localeCompare(b.sectionCode) || a.id.localeCompare(b.id);

/** The published sections of one term, the fullest first. */
export function seatRows(sections: readonly DashboardSection[], termId: string): SeatRow[] {
  return sections
    .filter((s) => s.status === "PUBLISHED" && s.termId === termId)
    .map((s) => ({ ...s, percent: percentOf(s.active, s.capacity), seats: seatStatus(s.active, s.capacity) }))
    .sort((a, b) => (b.percent ?? 0) - (a.percent ?? 0) || byName(a, b));
}

export interface WeekClass extends DashboardMeeting {
  section: DashboardSection;
}

export interface WeekDay {
  day: Weekday;
  classes: WeekClass[];
}

/** The classes of one term's published sections, Monday to Sunday, each day in time order. */
export function weekOf(sections: readonly DashboardSection[], termId: string): WeekDay[] {
  const classes = sections.filter((s) => s.status === "PUBLISHED" && s.termId === termId).flatMap((section) => section.meetings.map((meeting) => ({ ...meeting, section })));
  return WEEKDAYS.map((day) => ({ day, classes: classes.filter((c) => c.day === day).sort((a, b) => compareMeetings(a, b) || byName(a.section, b.section)) }));
}

// --- The course columns and the department ring ----------------------------------------------------------------------------

export interface CourseCount {
  code: string;
  titleEn: string;
  titleKm: string | null;
  bbu: number;
  external: number;
}

/** The courses with the most registrations, shown in the order of their codes so a course keeps its place from day to day. */
export function topCourses(rows: readonly CourseCount[]): CourseCount[] {
  const total = (row: CourseCount) => row.bbu + row.external;
  return [...rows]
    .sort((a, b) => total(b) - total(a) || a.code.localeCompare(b.code))
    .slice(0, TOP_COURSES)
    .sort((a, b) => a.code.localeCompare(b.code));
}

export interface DepartmentCount {
  /** Null for the students without a department. */
  name: string | null;
  students: number;
}

/** The largest departments, and how many students the others have together. A department nobody is in is left out. */
export function topDepartments(rows: readonly DepartmentCount[]): { named: DepartmentCount[]; others: number } {
  const sorted = rows.filter((row) => row.students > 0).sort((a, b) => b.students - a.students || (a.name ?? "\uffff").localeCompare(b.name ?? "\uffff"));
  // One department too many is shown by name: "others" that is a single department would only hide it.
  const keep = sorted.length === TOP_DEPARTMENTS + 1 ? sorted.length : TOP_DEPARTMENTS;
  return { named: sorted.slice(0, keep), others: sorted.slice(keep).reduce((sum, row) => sum + row.students, 0) };
}

// --- What needs attention ------------------------------------------------------------------------------------------------

export type SectionIssue = "FULL" | "NEARLY_FULL" | "DRAFT" | "UNSCHEDULED" | "NO_INSTRUCTOR" | "EMPTY";
export type AttentionKind = SectionIssue | "NEW_ACCOUNTS";

export interface AttentionItem {
  kind: AttentionKind;
  count: number;
  /** The sections it is about; empty for the kinds that are not about sections. */
  sections: DashboardSection[];
}

/**
 * What an administrator may want to act on, the most urgent first; a kind with nothing in it is left out. Only sections of terms that
 * have not ended count (nobody fills last year's class), and "empty" only once registration for the term has opened.
 */
export function attentionItems(input: {
  sections: readonly DashboardSection[];
  terms: readonly DashboardTerm[];
  now: Date;
  today: string;
  newAccounts: number;
}): AttentionItem[] {
  const terms = new Map(input.terms.filter((term) => term.endDate >= input.today).map((term) => [term.id, term]));
  const current = input.sections.filter((s) => terms.has(s.termId)).sort(byName);
  const published = current.filter((s) => s.status === "PUBLISHED");
  const opened = (s: DashboardSection) => terms.get(s.termId)!.registrationOpensAt <= input.now;

  const about = (kind: SectionIssue, sections: DashboardSection[]): AttentionItem => ({ kind, count: sections.length, sections });
  return [
    about("FULL", published.filter((s) => seatStatus(s.active, s.capacity) === "FULL")),
    about("NEARLY_FULL", published.filter((s) => seatStatus(s.active, s.capacity) === "NEARLY_FULL")),
    about("DRAFT", current.filter((s) => s.status === "DRAFT")),
    about("UNSCHEDULED", published.filter((s) => s.meetings.length === 0)),
    about("NO_INSTRUCTOR", published.filter((s) => !s.hasInstructor)),
    about("EMPTY", published.filter((s) => opened(s) && seatStatus(s.active, s.capacity) === "EMPTY")),
    { kind: "NEW_ACCOUNTS" as const, count: input.newAccounts, sections: [] },
  ].filter((item) => item.count > 0);
}

/** Reports can list the sections of these kinds on their own (its `flag` filter). */
const REPORT_FLAGS: ReadonlySet<AttentionKind> = new Set(["FULL", "NEARLY_FULL", "EMPTY", "UNSCHEDULED"]);

/** Where an item leads: straight to the section when there is one, otherwise to the shortest list that holds them all. */
export function attentionHref(item: AttentionItem): string {
  if (item.kind === "NEW_ACCOUNTS") return "/admin/students";
  const [first, ...rest] = item.sections;
  if (!first) return "/admin/sections";
  const path = `/admin/sections/${first.id}`;
  if (rest.length === 0) return item.kind === "FULL" || item.kind === "NEARLY_FULL" || item.kind === "EMPTY" ? `${path}/roster` : path;
  if (rest.some((s) => s.termId !== first.termId)) return "/admin/sections";
  const term = encodeURIComponent(first.termId);
  return REPORT_FLAGS.has(item.kind) ? `/admin/reports?term=${term}&flag=${item.kind}` : `/admin/sections?term=${term}`;
}
