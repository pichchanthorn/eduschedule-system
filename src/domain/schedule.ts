// When a section meets, and the rules about it. Pure: no database, no framework, no clock of its own, so every rule is tested
// on its own. Times are Cambodia wall-clock times of day ("09:30"), with no date and no time zone: a section meets at 09:30
// local time every week, on its days. Days are ISO weekdays: 1 = Monday ... 7 = Sunday.

export type Weekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;
export const WEEKDAYS: readonly Weekday[] = [1, 2, 3, 4, 5, 6, 7];

/** One weekly meeting of a section. */
export interface MeetingTime {
  day: number;
  /** "HH:MM", 24-hour. */
  startTime: string;
  endTime: string;
}

export interface MeetingPlace {
  room: string | null;
  building: string | null;
}

export type Meeting = MeetingTime & MeetingPlace;

/** The most weekly meetings one section may have (a week has seven days; this leaves room for two sessions a day). */
export const MAX_MEETINGS_PER_SECTION = 14;
export const MEETING_TEXT_MAX = 100;
export const INSTRUCTOR_NAME_MAX = 100;

/** "00:00" to "23:59". */
export const TIME_PATTERN = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

export function isTimeOfDay(value: string): boolean {
  return TIME_PATTERN.test(value);
}

export function isWeekday(value: number): value is Weekday {
  return Number.isInteger(value) && value >= 1 && value <= 7;
}

/** Minutes after midnight. Only for text that passed {@link isTimeOfDay}. */
export function minutesOf(time: string): number {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
}

// --- Overlap -------------------------------------------------------------------------------------------------------

/**
 * Whether two meetings overlap: the same day, and each starts before the other ends. Meetings that only touch (one ends at
 * 10:00, the next starts at 10:00) do NOT overlap.
 */
export function meetingsOverlap(a: MeetingTime, b: MeetingTime): boolean {
  if (a.day !== b.day) return false;
  return minutesOf(a.startTime) < minutesOf(b.endTime) && minutesOf(b.startTime) < minutesOf(a.endTime);
}

/** The first meeting in `existing` that overlaps any meeting in `target`, with the target meeting it overlaps. Null when none. */
export function findFirstConflict<T extends MeetingTime>(target: readonly MeetingTime[], existing: readonly T[]): { target: MeetingTime; other: T } | null {
  const ordered = [...existing].sort(compareMeetings);
  for (const other of ordered) {
    const clash = target.find((meeting) => meetingsOverlap(meeting, other));
    if (clash) return { target: clash, other };
  }
  return null;
}

/** Whether two date ranges ("YYYY-MM-DD", both ends included) share at least one day. */
export function dateRangesOverlap(a: { startDate: string; endDate: string }, b: { startDate: string; endDate: string }): boolean {
  return a.startDate <= b.endDate && b.startDate <= a.endDate;
}

/** A meeting that may take place in a classroom from the list. Null means none, or a place typed by hand. */
export interface ClassroomUse extends MeetingTime {
  classroomId: string | null;
}

/**
 * The first meeting in `existing` that needs the same classroom at the same time as a meeting in `target`. Null when none. The caller
 * passes only meetings whose terms share days: a room is free again once a term is over.
 */
export function findClassroomConflict<A extends ClassroomUse, B extends ClassroomUse>(target: readonly A[], existing: readonly B[]): { target: A; other: B } | null {
  return firstSharedUse(target, existing, (meeting) => meeting.classroomId);
}

/** A meeting that may be taught by an instructor from the list. Null means none, or a name typed by hand. */
export interface InstructorUse extends MeetingTime {
  instructorId: string | null;
}

/** The same question for a person: the first meeting in `existing` that the instructor of a meeting in `target` teaches at that time. */
export function findInstructorConflict<A extends InstructorUse, B extends InstructorUse>(target: readonly A[], existing: readonly B[]): { target: A; other: B } | null {
  return firstSharedUse(target, existing, (meeting) => meeting.instructorId);
}

function firstSharedUse<A extends MeetingTime, B extends MeetingTime>(target: readonly A[], existing: readonly B[], idOf: (meeting: A | B) => string | null): { target: A; other: B } | null {
  for (const other of [...existing].sort(compareMeetings)) {
    const id = idOf(other);
    if (id === null) continue;
    const clash = target.find((meeting) => idOf(meeting) === id && meetingsOverlap(meeting, other));
    if (clash) return { target: clash, other };
  }
  return null;
}

/** Monday first, then by start time, then by end time. */
export function compareMeetings(a: MeetingTime, b: MeetingTime): number {
  return a.day - b.day || minutesOf(a.startTime) - minutesOf(b.startTime) || minutesOf(a.endTime) - minutesOf(b.endTime);
}

/** A weekly meeting that only takes place between two dates ("YYYY-MM-DD", both included): those of its term. */
export interface DatedMeeting extends MeetingTime {
  startDate: string;
  endDate: string;
}

/**
 * Which of these meetings is on now, or else comes first after now, and on which date. `today` and `time` ("HH:MM") are the
 * Cambodia wall clock. A meeting counts until it ends; one whose term has no such day left is skipped. Null when none is left.
 */
export function findNextMeeting<T extends DatedMeeting>(meetings: readonly T[], today: string, time: string): { meeting: T; date: string; inProgress: boolean } | null {
  const nowMinutes = minutesOf(time);
  let best: { meeting: T; date: string } | null = null;
  for (const meeting of meetings) {
    const from = meeting.startDate > today ? meeting.startDate : today;
    let date = addDays(from, (meeting.day - weekdayOf(from) + 7) % 7);
    if (date === today && minutesOf(meeting.endTime) <= nowMinutes) date = addDays(date, 7);
    if (date > meeting.endDate) continue;
    if (!best || date < best.date || (date === best.date && minutesOf(meeting.startTime) < minutesOf(best.meeting.startTime))) best = { meeting, date };
  }
  return best ? { ...best, inProgress: best.date === today && minutesOf(best.meeting.startTime) <= nowMinutes } : null;
}

// --- Validating a section's own list of meetings -----------------------------------------------------------------

export type MeetingIssueMessage = "invalidDay" | "invalidTime" | "endTimeAfterStart" | "meetingOverlap" | "tooManyMeetings";

export interface MeetingIssue {
  /** Which row of the list the problem is in (-1 for the list as a whole). */
  index: number;
  field: "day" | "startTime" | "endTime" | "meetings";
  message: MeetingIssueMessage;
}

/**
 * Everything wrong with one section's meetings: a day that is not 1 to 7, a time that is not a time of day, an end that is not
 * after the start, two meetings of the section that overlap (or are the same), or too many meetings. An empty list is fine
 * (a section with no fixed time).
 */
export function validateMeetings(meetings: readonly MeetingTime[]): MeetingIssue[] {
  const issues: MeetingIssue[] = [];
  if (meetings.length > MAX_MEETINGS_PER_SECTION) issues.push({ index: -1, field: "meetings", message: "tooManyMeetings" });

  const usable: { index: number; meeting: MeetingTime }[] = [];
  meetings.forEach((meeting, index) => {
    let ok = true;
    if (!isWeekday(meeting.day)) {
      issues.push({ index, field: "day", message: "invalidDay" });
      ok = false;
    }
    if (!isTimeOfDay(meeting.startTime)) {
      issues.push({ index, field: "startTime", message: "invalidTime" });
      ok = false;
    }
    if (!isTimeOfDay(meeting.endTime)) {
      issues.push({ index, field: "endTime", message: "invalidTime" });
      ok = false;
    }
    if (ok && minutesOf(meeting.endTime) <= minutesOf(meeting.startTime)) {
      issues.push({ index, field: "endTime", message: "endTimeAfterStart" });
      ok = false;
    }
    if (ok) usable.push({ index, meeting });
  });

  // Each later meeting that overlaps an earlier one is reported on its own row.
  usable.forEach((current, position) => {
    if (usable.slice(0, position).some((earlier) => meetingsOverlap(earlier.meeting, current.meeting))) {
      issues.push({ index: current.index, field: "startTime", message: "meetingOverlap" });
    }
  });
  return issues;
}

/** Whether two lists name the same weekly times (days, starts and ends), whatever their order and whatever rooms they name. */
export function sameSchedule(a: readonly MeetingTime[], b: readonly MeetingTime[]): boolean {
  const key = (m: MeetingTime) => `${m.day}|${m.startTime}|${m.endTime}`;
  if (a.length !== b.length) return false;
  const left = a.map(key).sort();
  const right = b.map(key).sort();
  return left.every((value, index) => value === right[index]);
}

// --- Showing meetings --------------------------------------------------------------------------------------------

export interface MeetingGroup {
  days: Weekday[];
  startTime: string;
  endTime: string;
  room: string | null;
  building: string | null;
}

/**
 * Meetings that share the same times and place, put together ("Mon, Wed 09:00-10:30, Room 101"), ordered by their first day.
 * For summaries; the timetable itself shows every meeting on its own day.
 */
export function groupMeetings(meetings: readonly Meeting[]): MeetingGroup[] {
  const groups = new Map<string, MeetingGroup>();
  for (const meeting of [...meetings].sort(compareMeetings)) {
    if (!isWeekday(meeting.day)) continue;
    const key = [meeting.startTime, meeting.endTime, meeting.room ?? "", meeting.building ?? ""].join("|");
    const group = groups.get(key);
    if (group) group.days.push(meeting.day);
    else groups.set(key, { days: [meeting.day], startTime: meeting.startTime, endTime: meeting.endTime, room: meeting.room, building: meeting.building });
  }
  return [...groups.values()].sort((a, b) => a.days[0]! - b.days[0]! || minutesOf(a.startTime) - minutesOf(b.startTime));
}

// --- Weeks ---------------------------------------------------------------------------------------------------------
// Dates here are date-only text ("YYYY-MM-DD"), worked out in UTC so no time zone can shift a day.

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

function toUtcMs(date: string): number | null {
  const match = DATE_ONLY.exec(date);
  if (!match) return null;
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const ms = Date.UTC(y, m - 1, d);
  const check = new Date(ms);
  return check.getUTCFullYear() === y && check.getUTCMonth() === m - 1 && check.getUTCDate() === d ? ms : null;
}

function fromUtcMs(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getUTCFullYear()).padStart(4, "0")}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

export function isDateOnly(value: string): boolean {
  return toUtcMs(value) !== null;
}

export function addDays(date: string, days: number): string {
  const ms = toUtcMs(date);
  if (ms === null) throw new RangeError("not a date");
  return fromUtcMs(ms + days * 86_400_000);
}

/** The ISO weekday (1 = Monday ... 7 = Sunday) of a date. */
export function weekdayOf(date: string): Weekday {
  const ms = toUtcMs(date);
  if (ms === null) throw new RangeError("not a date");
  const js = new Date(ms).getUTCDay(); // 0 = Sunday
  return (js === 0 ? 7 : js) as Weekday;
}

/** The Monday of the week that holds this date. */
export function mondayOf(date: string): string {
  return addDays(date, 1 - weekdayOf(date));
}

/** The seven dates of the week that starts on this Monday, Monday first. */
export function weekDates(monday: string): string[] {
  return WEEKDAYS.map((_, index) => addDays(monday, index));
}

/** The weeks (Monday first) that hold the days of this date's month. Days of the months around it fill the first and last week. */
export function monthWeeks(date: string): string[][] {
  const month = date.slice(0, 7);
  const weeks: string[][] = [];
  for (let monday = mondayOf(`${month}-01`); monday.slice(0, 7) <= month; monday = addDays(monday, 7)) weeks.push(weekDates(monday));
  return weeks;
}

/** The Mondays of the first and the last week of a term (the weeks that hold its start date and its end date). */
export function termWeekBounds(termStart: string, termEnd: string): { first: string; last: string } {
  const first = mondayOf(termStart);
  const last = mondayOf(termEnd);
  return last < first ? { first, last: first } : { first, last };
}

/** A requested Monday, moved into the term's weeks (a week before the term shows its first week; one after shows its last). */
export function clampWeek(monday: string, termStart: string, termEnd: string): string {
  const { first, last } = termWeekBounds(termStart, termEnd);
  if (monday < first) return first;
  if (monday > last) return last;
  return monday;
}

/**
 * The week to show first: the week of `today` when it falls in the term; otherwise the term's first week when it has not
 * started yet, or its last week when it is over.
 */
export function defaultWeek(today: string, termStart: string, termEnd: string): string {
  return clampWeek(mondayOf(today), termStart, termEnd);
}

export interface TermDates {
  id: string;
  startDate: string;
  endDate: string;
}

/**
 * Which term to show when the student did not choose one: the term that is running today, else the next one to start, else the
 * one that ended most recently. Null when there is no term.
 */
export function defaultTerm<T extends TermDates>(terms: readonly T[], today: string): T | null {
  if (terms.length === 0) return null;
  const running = terms.filter((t) => t.startDate <= today && today <= t.endDate).sort((a, b) => b.startDate.localeCompare(a.startDate));
  if (running[0]) return running[0];
  const upcoming = terms.filter((t) => t.startDate > today).sort((a, b) => a.startDate.localeCompare(b.startDate));
  if (upcoming[0]) return upcoming[0];
  return [...terms].sort((a, b) => b.endDate.localeCompare(a.endDate))[0] ?? null;
}
