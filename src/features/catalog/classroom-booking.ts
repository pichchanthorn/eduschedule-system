import "server-only";
import { dateRangesOverlap, findClassroomConflict } from "@/domain/schedule";
import { formatDateOnly } from "@/domain/timezone";
import type { Prisma } from "@/generated/prisma/client";
import { CatalogError, type ClassroomClash } from "./errors";
import { sectionMeetingSelect, toSectionMeeting, type SectionMeetingDto } from "./meetings";

// One classroom, one class at a time.
//
// The rule: two sections that are not cancelled never use the same classroom at overlapping times on the same weekday while both of
// their terms are running. A DRAFT holds its classroom too, so publishing never fails because of a room, and two administrators who
// plan at the same time find out at once. Cancelling a section frees its classrooms. Terms may overlap, so the rule looks at the
// DATES of the terms, not only at sections of the same term.
//
// Three writes can break it, and each one calls this module in the same transaction: creating a section, updating a section, and
// moving a term's dates.
//
// Locks, always taken in this order (a section's own row lock, where there is one, comes first):
//  1. the term row. Saving a section takes FOR SHARE, so the term's dates cannot move until it is done; changing a term holds the
//     row's update lock.
//  2. the classroom rows, one at a time, sorted by id, FOR NO KEY UPDATE: two writes that want the same classroom run one after the
//     other, and the second sees what the first committed. (Not FOR UPDATE: that would also wait for the foreign-key lock of a
//     meeting that is being inserted, for no gain.)

interface LockedClassroom {
  id: string;
  isActive: boolean;
}

async function lockClassrooms(tx: Prisma.TransactionClient, ids: readonly string[]): Promise<Map<string, LockedClassroom>> {
  const locked = new Map<string, LockedClassroom>();
  for (const id of [...new Set(ids)].sort()) {
    const rows = await tx.$queryRaw<LockedClassroom[]>`SELECT "id", "is_active" AS "isActive" FROM "classroom" WHERE "id" = ${id} FOR NO KEY UPDATE`;
    if (rows[0]) locked.set(id, rows[0]);
  }
  return locked;
}

const bookingSelect = {
  ...sectionMeetingSelect,
  section: {
    select: {
      sectionCode: true,
      course: { select: { code: true, titleEn: true, titleKm: true } },
      term: { select: { code: true, startDate: true, endDate: true } },
    },
  },
} as const;

/** The first of `meetings` whose classroom another class already has at that time during these dates, described for a message. */
async function firstClash(
  tx: Prisma.TransactionClient,
  meetings: readonly SectionMeetingDto[],
  dates: { startDate: Date; endDate: Date },
  others: Prisma.SectionWhereInput,
): Promise<ClassroomClash | null> {
  const classroomIds = [...new Set(meetings.flatMap((m) => m.classroomId ?? []))];
  const range = { startDate: formatDateOnly(dates.startDate), endDate: formatDateOnly(dates.endDate) };
  const rows = await tx.sectionMeeting.findMany({
    where: { classroomId: { in: classroomIds }, section: { AND: [others, { status: { not: "CANCELLED" } }] } },
    select: bookingSelect,
    orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }, { id: "asc" }],
  });
  const existing = rows
    .filter(({ section: { term } }) => dateRangesOverlap(range, { startDate: formatDateOnly(term.startDate), endDate: formatDateOnly(term.endDate) }))
    .map((row) => ({ ...toSectionMeeting(row), section: row.section }));

  const clash = findClassroomConflict(meetings, existing);
  if (!clash) return null;
  const { other } = clash;
  return {
    classroomName: other.room ?? "",
    classroomBuilding: other.building,
    courseCode: other.section.course.code,
    courseTitleEn: other.section.course.titleEn,
    courseTitleKm: other.section.course.titleKm,
    sectionCode: other.section.sectionCode,
    termCode: other.section.term.code,
    day: other.day,
    startTime: other.startTime,
    endTime: other.endTime,
  };
}

/**
 * Call before writing a section's meetings, in the same transaction. Locks the classrooms they name and refuses the save when one
 * does not exist or is inactive (VALIDATION on "meetings"), or is taken (CLASSROOM_CONFLICT). `sectionId` is null for a new section.
 * An inactive classroom is still accepted for a section that already uses it, so its other fields can be saved.
 */
export async function reserveClassrooms(
  tx: Prisma.TransactionClient,
  args: { sectionId: string | null; termId: string; meetings: readonly SectionMeetingDto[] },
): Promise<void> {
  const wanted = args.meetings.flatMap((m) => m.classroomId ?? []);
  if (wanted.length === 0) return;

  const terms = await tx.$queryRaw<{ startDate: Date; endDate: Date }[]>`
    SELECT "start_date" AS "startDate", "end_date" AS "endDate" FROM "term" WHERE "id" = ${args.termId} FOR SHARE`;
  const term = terms[0];
  if (!term) throw new CatalogError("VALIDATION", { fieldErrors: { termId: "invalidChoice" } });

  const classrooms = await lockClassrooms(tx, wanted);
  if (wanted.some((id) => !classrooms.has(id))) throw new CatalogError("VALIDATION", { fieldErrors: { meetings: "invalidChoice" } });

  const inactive = wanted.filter((id) => !classrooms.get(id)!.isActive);
  if (inactive.length > 0) {
    const kept = args.sectionId
      ? await tx.sectionMeeting.findMany({ where: { sectionId: args.sectionId, classroomId: { in: inactive } }, select: { classroomId: true } })
      : [];
    const keptIds = new Set(kept.map((row) => row.classroomId));
    if (inactive.some((id) => !keptIds.has(id))) throw new CatalogError("VALIDATION", { fieldErrors: { meetings: "classroomInactive" } });
  }

  const classroomClash = await firstClash(tx, args.meetings, term, args.sectionId ? { id: { not: args.sectionId } } : {});
  if (classroomClash) throw new CatalogError("CLASSROOM_CONFLICT", { classroomClash });
}

/**
 * Call after a term's dates were changed, in the same transaction (which then holds the term's row lock). Refuses the change when a
 * class of this term would now share a classroom with a class of another term (CLASSROOM_CONFLICT).
 */
export async function assertTermClassroomsFree(tx: Prisma.TransactionClient, termId: string): Promise<void> {
  const booked = { classroomId: { not: null }, section: { termId, status: { not: "CANCELLED" as const } } };
  const used = await tx.sectionMeeting.findMany({ where: booked, select: { classroomId: true }, distinct: ["classroomId"] });
  if (used.length === 0) return;
  await lockClassrooms(tx, used.flatMap((row) => row.classroomId ?? []));

  // Read only now, with the locks held.
  const term = await tx.term.findUniqueOrThrow({ where: { id: termId }, select: { startDate: true, endDate: true } });
  const meetings = await tx.sectionMeeting.findMany({ where: booked, select: sectionMeetingSelect });
  const classroomClash = await firstClash(tx, meetings.map(toSectionMeeting), term, { termId: { not: termId } });
  if (classroomClash) throw new CatalogError("CLASSROOM_CONFLICT", { classroomClash });
}
