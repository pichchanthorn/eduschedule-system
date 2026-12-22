import "server-only";
import { systemClock, type Clock } from "@/domain/registration";
import { defaultTerm } from "@/domain/schedule";
import { cambodiaToday, formatDateOnly } from "@/domain/timezone";
import { instructorNameSelect, shownInstructorName } from "@/features/catalog/instructor-name";
import { meetingOrder, meetingSelect, toMeeting } from "@/features/catalog/meetings";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/server/db";
import { assertStudent } from "./authorization";

// The student's timetable: where their ACTIVE registrations in PUBLISHED sections meet each week. Only the signed-in student's own
// registrations are ever read (the id comes from the session, never from the request). A registration cancelled with its section,
// or by the student or an administrator, is not here. Sections with no meetings are listed apart, as "no fixed time".

export interface TimetableTerm {
  id: string;
  code: string;
  nameEn: string;
  nameKm: string | null;
  /** Date-only text ("YYYY-MM-DD"). */
  startDate: string;
  endDate: string;
}

export interface TimetableSection {
  sectionId: string;
  sectionCode: string;
  instructorName: string | null;
  course: { code: string; titleEn: string; titleKm: string | null };
}

export interface TimetableEntry extends TimetableSection {
  day: number;
  startTime: string;
  endTime: string;
  room: string | null;
  building: string | null;
}

export interface Timetable {
  /** The terms in which there is a section to show, newest first. */
  terms: TimetableTerm[];
  /** The term shown: the one asked for if it is one of `terms`, otherwise the running, next or latest one. Null with no sections. */
  term: TimetableTerm | null;
  /** Every weekly meeting of the shown term, Monday first. */
  entries: TimetableEntry[];
  /** Sections of the shown term that have no meetings yet. */
  unscheduled: TimetableSection[];
}

/** What {@link buildTimetable} needs to know about a section. */
export const timetableSectionSelect = {
  id: true,
  sectionCode: true,
  ...instructorNameSelect,
  course: { select: { code: true, titleEn: true, titleKm: true } },
  term: { select: { id: true, code: true, nameEn: true, nameKm: true, startDate: true, endDate: true } },
  meetings: { select: meetingSelect, orderBy: meetingOrder },
} as const;

type TimetableRow = Prisma.SectionGetPayload<{ select: typeof timetableSectionSelect }>;

export interface TimetableQuery {
  termId?: string | undefined;
}

export async function getMyTimetable(actorId: string, query: TimetableQuery = {}, options: { clock?: Clock } = {}): Promise<Timetable> {
  await assertStudent(actorId);
  const rows = await prisma.registration.findMany({
    where: { studentId: actorId, status: "ACTIVE", section: { status: "PUBLISHED" } },
    select: { section: { select: timetableSectionSelect } },
    orderBy: [{ section: { course: { code: "asc" } } }, { id: "asc" }],
  });
  return buildTimetable(rows.map((row) => row.section), query, (options.clock ?? systemClock)());
}

/** The weekly timetable of these sections, for one of their terms. It checks nothing: the caller decides whose sections they are. */
export function buildTimetable(sections: readonly TimetableRow[], query: TimetableQuery, now: Date): Timetable {
  const termById = new Map<string, TimetableTerm>();
  for (const { term: t } of sections) {
    if (!termById.has(t.id)) termById.set(t.id, { id: t.id, code: t.code, nameEn: t.nameEn, nameKm: t.nameKm, startDate: formatDateOnly(t.startDate), endDate: formatDateOnly(t.endDate) });
  }
  const terms = [...termById.values()].sort((a, b) => b.startDate.localeCompare(a.startDate));
  const chosen = (query.termId ? termById.get(query.termId) : undefined) ?? defaultTerm(terms, cambodiaToday(now));

  const entries: TimetableEntry[] = [];
  const unscheduled: TimetableSection[] = [];
  for (const section of sections) {
    if (!chosen || section.term.id !== chosen.id) continue;
    const base: TimetableSection = {
      sectionId: section.id,
      sectionCode: section.sectionCode,
      instructorName: shownInstructorName(section),
      course: section.course,
    };
    if (section.meetings.length === 0) unscheduled.push(base);
    else for (const meeting of section.meetings.map(toMeeting)) entries.push({ ...base, ...meeting });
  }
  entries.sort((a, b) => a.day - b.day || a.startTime.localeCompare(b.startTime) || a.course.code.localeCompare(b.course.code));
  return { terms, term: chosen ?? null, entries, unscheduled };
}
