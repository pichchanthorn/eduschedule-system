import {
  evaluateRegistration,
  registrationWindowState,
  type RegistrationRefusal,
  type RegistrationWindow,
  type RegistrationWindowState,
} from "@/domain/registration";
import { parseIdFilter } from "@/domain/catalog";
import { WEEKDAYS, type Weekday } from "@/domain/schedule";
// Type-only: this module must stay free of the database so it can be unit-tested and used in any component.
import type { BrowsableSectionDto } from "./registrations";

/**
 * Pure helpers for the student browse page: what a student can do with each section right now, how
 * sections group by term, and which term the page shows. No database, no session, no clock of its own:
 * every function that depends on time takes `now`, and the caller supplies it (the page passes
 * `systemClock()` once per request). The registration rules themselves stay in `@/domain/registration`;
 * nothing here restates them.
 */

type Section = BrowsableSectionDto;
type SectionTerm = BrowsableSectionDto["term"];

/** What a student can do with a section right now. The first reason that applies wins, in the domain's order. */
export type SectionAvailability =
  | "AVAILABLE"
  | "REGISTERED"
  | "SAME_COURSE_REGISTERED"
  | "NOT_OPEN_YET"
  | "CLOSED"
  | "FULL";

// Exhaustive on purpose: a new domain refusal is a compile error here until the page knows how to show it.
// SECTION_NOT_OPEN cannot occur (only PUBLISHED sections are listed); it reads as closed if it ever did.
const AVAILABILITY_BY_REFUSAL: Record<RegistrationRefusal, Exclude<SectionAvailability, "AVAILABLE">> = {
  SECTION_NOT_OPEN: "CLOSED",
  REGISTRATION_NOT_OPEN_YET: "NOT_OPEN_YET",
  REGISTRATION_CLOSED: "CLOSED",
  ALREADY_REGISTERED: "REGISTERED",
  SAME_COURSE_REGISTERED: "SAME_COURSE_REGISTERED",
  SECTION_FULL: "FULL",
};

function windowOf(section: Pick<Section, "registrationOpensAt" | "registrationClosesAt">): RegistrationWindow {
  return { opensAt: new Date(section.registrationOpensAt), closesAt: new Date(section.registrationClosesAt) };
}

/** Where `now` falls in the section's term registration window (an unreadable date reads as CLOSED). */
export function sectionWindowState(section: Section, now: Date): RegistrationWindowState {
  return registrationWindowState(windowOf(section), now);
}

/**
 * What the student can do with this section at `now`, decided by the domain's own `evaluateRegistration`
 * (same rules, same order the server applies when the student presses Register). This is guidance for the
 * page only; the server re-checks everything when the student registers.
 */
export function sectionAvailability(section: Section, now: Date): SectionAvailability {
  const decision = evaluateRegistration({
    by: "STUDENT",
    sectionStatus: "PUBLISHED",
    window: windowOf(section),
    now,
    capacity: section.capacity,
    // The DTO carries free seats; "active" is whatever fills the rest of the capacity.
    activeInSection: section.capacity - section.seatsRemaining,
    studentActiveInSection: section.myRegistrationId !== null,
    studentActiveInCourseTerm: section.myRegistrationId !== null || section.sameCourseRegisteredElsewhere,
  });
  return decision.allowed ? "AVAILABLE" : AVAILABILITY_BY_REFUSAL[decision.refusal];
}

// --- Grouping by term -------------------------------------------------------------------------------

export interface TermGroup {
  term: SectionTerm;
  /** The term's registration window (every section of a term carries the same one). */
  registrationOpensAt: string;
  registrationClosesAt: string;
  /** In the order they were given. */
  sections: Section[];
}

/**
 * Groups sections by term. Terms come out newest start date first (the order the data layer lists them);
 * the sort is stable, so terms that start on the same day keep the order they first appeared in. Sections
 * keep their given order within a term. Start dates are date-only "YYYY-MM-DD" text, which sorts correctly
 * as plain text.
 */
export function groupSectionsByTerm(sections: readonly Section[]): TermGroup[] {
  const byTerm = new Map<string, TermGroup>();
  for (const section of sections) {
    let group = byTerm.get(section.term.id);
    if (!group) {
      group = {
        term: section.term,
        registrationOpensAt: section.registrationOpensAt,
        registrationClosesAt: section.registrationClosesAt,
        sections: [],
      };
      byTerm.set(section.term.id, group);
    }
    group.sections.push(section);
  }
  return [...byTerm.values()].sort((a, b) => (a.term.startDate < b.term.startDate ? 1 : a.term.startDate > b.term.startDate ? -1 : 0));
}

/** Where `now` falls in the term's registration window. */
export function termWindowState(group: TermGroup, now: Date): RegistrationWindowState {
  return registrationWindowState(windowOf(group), now);
}

// --- Which term the page shows ------------------------------------------------------------------------

/** The `?term=` value that forces every term to be shown. */
export const ALL_TERMS = "all";

/**
 * The default term: the first term, in newest-start-first order, whose registration window is open at
 * `now`. Null when no term is open.
 */
export function defaultTermId(groups: readonly TermGroup[], now: Date): string | null {
  return groups.find((group) => termWindowState(group, now) === "OPEN")?.term.id ?? null;
}

export interface TermSelection {
  /** How the shown terms were chosen. */
  mode: "all" | "term";
  /** The single term shown, or null when every term is shown. */
  selectedTermId: string | null;
  /** The term groups to show, in order. */
  groups: TermGroup[];
}

/**
 * Chooses what the browse page shows from the raw `?term=` query value:
 *  - `all`                         -> every term.
 *  - the id of a listed term       -> that term only.
 *  - missing, blank, repeated, too long, or an id that matches no listed term
 *                                  -> the default: the first open term, or every term when none is open.
 * The query value is only compared with the listed terms, never trusted or echoed.
 */
export function selectTerms(
  groups: readonly TermGroup[],
  termParam: string | string[] | undefined,
  now: Date,
): TermSelection {
  const showAll: TermSelection = { mode: "all", selectedTermId: null, groups: [...groups] };
  const requested = parseIdFilter(termParam);

  if (requested === ALL_TERMS) return showAll;

  const wanted = requested !== undefined && groups.some((g) => g.term.id === requested) ? requested : defaultTermId(groups, now);
  if (wanted === null) return showAll;

  return { mode: "term", selectedTermId: wanted, groups: groups.filter((g) => g.term.id === wanted) };
}

// --- Search and filters --------------------------------------------------------------------------------

/** Parts of the day, by when a class starts. The end is not included, so every start time is in exactly one part. */
export const DAY_PARTS = { morning: { from: "00:00", to: "12:00" }, afternoon: { from: "12:00", to: "17:00" }, evening: { from: "17:00", to: "24:00" } } as const;
export type DayPart = keyof typeof DAY_PARTS;
export const DAY_PART_KEYS = Object.keys(DAY_PARTS) as DayPart[];

export const SEARCH_MAX = 100;

export interface SectionFilters {
  /** Words to look for in the course's code and titles and in the instructor's name. Empty means no search. */
  search: string;
  day: Weekday | null;
  part: DayPart | null;
  /** The instructor's name as the cards show it (a name typed by hand has no id). */
  instructor: string | null;
}

type Query = { [key: string]: string | string[] | undefined };

/** Every instructor named on these sections, once each, in alphabetical order: the choices of the instructor filter. */
export function instructorsOf(sections: readonly Section[]): string[] {
  return [...new Set(sections.flatMap((section) => (section.instructorName ? [section.instructorName] : [])))].sort((a, b) => a.localeCompare(b));
}

/**
 * Reads the filters from the page's address, which anybody can write: a repeated value, or a day, part of the day or instructor that
 * does not exist, just means "not filtered". Only the search text is free, and it is only ever compared and shown back as text.
 */
export function readSectionFilters(query: Query, instructors: readonly string[]): SectionFilters {
  const one = (key: string) => {
    const value = query[key];
    return typeof value === "string" ? value.trim() : "";
  };
  const day = WEEKDAYS.find((d) => String(d) === one("day")) ?? null;
  const part = DAY_PART_KEYS.find((key) => key === one("time")) ?? null;
  const instructor = one("instructor");
  return { search: one("q").slice(0, SEARCH_MAX), day, part, instructor: instructors.includes(instructor) ? instructor : null };
}

/** How many of the choices (not the search) are in use. */
export function countFilters(filters: SectionFilters): number {
  return [filters.day, filters.part, filters.instructor].filter((value) => value !== null).length;
}

const fold = (text: string) => text.normalize("NFC").toLowerCase();

/** Whether a section passes every filter. A class must meet on the day AND at the time in one and the same meeting. */
export function matchesFilters(section: Section, filters: SectionFilters): boolean {
  if (filters.instructor !== null && section.instructorName !== filters.instructor) return false;

  if (filters.day !== null || filters.part !== null) {
    const range = filters.part ? DAY_PARTS[filters.part] : null;
    // "HH:MM" on both sides, so comparing the text compares the times.
    const fits = section.meetings.some((m) => (filters.day === null || m.day === filters.day) && (!range || (m.startTime >= range.from && m.startTime < range.to)));
    if (!fits) return false;
  }

  const words = fold(filters.search).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const text = fold([section.course.code, section.course.titleEn, section.course.titleKm, section.instructorName].filter(Boolean).join("\n"));
  return words.every((word) => text.includes(word));
}

/** The same terms with only the sections that pass; a term with none left is dropped. */
export function filterGroups(groups: readonly TermGroup[], filters: SectionFilters): TermGroup[] {
  return groups.map((group) => ({ ...group, sections: group.sections.filter((section) => matchesFilters(section, filters)) })).filter((group) => group.sections.length > 0);
}
