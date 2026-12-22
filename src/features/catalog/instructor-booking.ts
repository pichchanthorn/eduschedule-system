import "server-only";
import { findInstructorConflict, type InstructorUse, type MeetingTime } from "@/domain/schedule";
import type { Prisma } from "@/generated/prisma/client";
import { bookedMeetings, lockTermDates, type TermDates } from "./booking";
import { CatalogError } from "./errors";
import { sectionMeetingSelect, toSectionMeeting } from "./meetings";

// One instructor, one class at a time. The rule, who must check it and the order of the locks are described in booking.ts.

interface LockedInstructor {
  id: string;
  isActive: boolean;
}

async function lockInstructor(tx: Prisma.TransactionClient, id: string): Promise<LockedInstructor | null> {
  const rows = await tx.$queryRaw<LockedInstructor[]>`SELECT "id", "is_active" AS "isActive" FROM "instructor" WHERE "id" = ${id} FOR NO KEY UPDATE`;
  return rows[0] ?? null;
}

/** Refuses when an instructor of `meetings` teaches one of the `others` at that time during these dates. */
async function assertFree(tx: Prisma.TransactionClient, meetings: readonly InstructorUse[], dates: TermDates, others: Prisma.SectionWhereInput): Promise<void> {
  const instructorIds = [...new Set(meetings.flatMap((m) => m.instructorId ?? []))];
  const clash = findInstructorConflict(meetings, await bookedMeetings(tx, { section: { AND: [others, { instructorId: { in: instructorIds } }] } }, dates));
  if (!clash) return;
  const { instructorName, heldBy } = clash.other;
  throw new CatalogError("INSTRUCTOR_CONFLICT", { instructorClash: { instructorName: instructorName ?? "", ...heldBy } });
}

/**
 * Call when saving a section, in the same transaction and after reserveClassrooms (the lock order). Locks the instructor and refuses the
 * save when there is no such instructor or they are inactive (VALIDATION on "instructorId"), or when they teach another class at one of
 * these times (INSTRUCTOR_CONFLICT). `sectionId` is null for a new section. `keptInstructorId` is the one the section had before: an
 * inactive instructor is still accepted there, so the section's other fields can be saved.
 */
export async function reserveInstructor(
  tx: Prisma.TransactionClient,
  args: { sectionId: string | null; termId: string; instructorId: string | null; keptInstructorId: string | null; meetings: readonly MeetingTime[] },
): Promise<void> {
  const { instructorId } = args;
  if (instructorId === null) return;

  const dates = await lockTermDates(tx, args.termId);
  const instructor = await lockInstructor(tx, instructorId);
  if (!instructor) throw new CatalogError("VALIDATION", { fieldErrors: { instructorId: "invalidChoice" } });
  if (!instructor.isActive && instructorId !== args.keptInstructorId) throw new CatalogError("VALIDATION", { fieldErrors: { instructorId: "instructorInactive" } });

  await assertFree(tx, args.meetings.map((meeting) => ({ ...meeting, instructorId })), dates, args.sectionId ? { id: { not: args.sectionId } } : {});
}

/**
 * Call after a term's dates were changed, in the same transaction and after assertTermClassroomsFree (the lock order). Refuses the change
 * when an instructor of this term would now have a class of another term at the same time (INSTRUCTOR_CONFLICT).
 */
export async function assertTermInstructorsFree(tx: Prisma.TransactionClient, termId: string): Promise<void> {
  const taught = { termId, instructorId: { not: null }, status: { not: "CANCELLED" as const } };
  const used = await tx.section.findMany({ where: taught, select: { instructorId: true }, distinct: ["instructorId"] });
  if (used.length === 0) return;
  for (const id of used.flatMap((row) => row.instructorId ?? []).sort()) await lockInstructor(tx, id);

  // Read only now, with the locks held.
  const dates = await tx.term.findUniqueOrThrow({ where: { id: termId }, select: { startDate: true, endDate: true } });
  const meetings = await tx.sectionMeeting.findMany({ where: { section: taught }, select: { ...sectionMeetingSelect, section: { select: { instructorId: true } } } });
  await assertFree(tx, meetings.map((row) => ({ ...toSectionMeeting(row), instructorId: row.section.instructorId })), dates, { termId: { not: termId } });
}
