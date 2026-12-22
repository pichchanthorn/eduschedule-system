import "server-only";
import { systemClock, type Clock } from "@/domain/registration";
import { defaultTerm } from "@/domain/schedule";
import { cambodiaToday, formatDateOnly } from "@/domain/timezone";
import { instructorNameSelect, shownInstructorName } from "@/features/catalog/instructor-name";
import { meetingOrder, meetingSelect, toMeeting } from "@/features/catalog/meetings";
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

interface TimetableSection {
  registrationId: string;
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

export interface MyTimetable {
  /** The terms in which the student has something registered, newest first. */
  terms: TimetableTerm[];
  /** The term shown: the one asked for if it is one of `terms`, otherwise the running, next or latest one. Null with no registrations. */
  term: TimetableTerm | null;
  /** Every weekly meeting of the shown term, Monday first. */
  entries: TimetableEntry[];
  /** Registered sections of the shown term that have no meetings yet. */
  unscheduled: TimetableSection[];
}

export async function getMyTimetable(actorId: string, query: { termId?: string | undefined } = {}, options: { clock?: Clock } = {}): Promise<MyTimetable> {
  await assertStudent(actorId);
  const now = (options.clock ?? systemClock)();

  const rows = await prisma.registration.findMany({
    where: { studentId: actorId, status: "ACTIVE", section: { status: "PUBLISHED" } },
    select: {
      id: true,
      section: {
        select: {
          id: true,
          sectionCode: true,
          ...instructorNameSelect,
          course: { select: { code: true, titleEn: true, titleKm: true } },
          term: { select: { id: true, code: true, nameEn: true, nameKm: true, startDate: true, endDate: true } },
          meetings: { select: meetingSelect, orderBy: meetingOrder },
        },
      },
    },
    orderBy: [{ section: { course: { code: "asc" } } }, { id: "asc" }],
  });

  const termById = new Map<string, TimetableTerm>();
  for (const row of rows) {
    const t = row.section.term;
    if (!termById.has(t.id)) termById.set(t.id, { id: t.id, code: t.code, nameEn: t.nameEn, nameKm: t.nameKm, startDate: formatDateOnly(t.startDate), endDate: formatDateOnly(t.endDate) });
  }
  const terms = [...termById.values()].sort((a, b) => b.startDate.localeCompare(a.startDate));
  const chosen = (query.termId ? termById.get(query.termId) : undefined) ?? defaultTerm(terms, cambodiaToday(now));

  const entries: TimetableEntry[] = [];
  const unscheduled: TimetableSection[] = [];
  for (const row of rows) {
    if (!chosen || row.section.term.id !== chosen.id) continue;
    const base: TimetableSection = {
      registrationId: row.id,
      sectionId: row.section.id,
      sectionCode: row.section.sectionCode,
      instructorName: shownInstructorName(row.section),
      course: row.section.course,
    };
    if (row.section.meetings.length === 0) unscheduled.push(base);
    else for (const meeting of row.section.meetings.map(toMeeting)) entries.push({ ...base, ...meeting });
  }
  entries.sort((a, b) => a.day - b.day || a.startTime.localeCompare(b.startTime) || a.course.code.localeCompare(b.course.code));
  return { terms, term: chosen ?? null, entries, unscheduled };
}
