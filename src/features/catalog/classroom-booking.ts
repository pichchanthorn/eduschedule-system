import "server-only";
import { findClassroomConflict } from "@/domain/schedule";
import type { Prisma } from "@/generated/prisma/client";
import { bookedMeetings, lockTermDates, type TermDates } from "./booking";
import { CatalogError } from "./errors";
import { sectionMeetingSelect, toSectionMeeting, type SectionMeetingDto } from "./meetings";

// One classroom, one class at a time. The rule, who must check it and the order of the locks are described in booking.ts.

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

/** Refuses when a classroom of `meetings` is used by one of the `others` at that time during these dates. */
async function assertFree(tx: Prisma.TransactionClient, meetings: readonly SectionMeetingDto[], dates: TermDates, others: Prisma.SectionWhereInput): Promise<void> {
  const classroomIds = [...new Set(meetings.flatMap((m) => m.classroomId ?? []))];
  const clash = findClassroomConflict(meetings, await bookedMeetings(tx, { classroomId: { in: classroomIds }, section: others }, dates));
  if (!clash) return;
  const { room, building, heldBy } = clash.other;
  throw new CatalogError("CLASSROOM_CONFLICT", { classroomClash: { classroomName: room ?? "", classroomBuilding: building, ...heldBy } });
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

  const dates = await lockTermDates(tx, args.termId);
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

  await assertFree(tx, args.meetings, dates, args.sectionId ? { id: { not: args.sectionId } } : {});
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
  const dates = await tx.term.findUniqueOrThrow({ where: { id: termId }, select: { startDate: true, endDate: true } });
  const meetings = await tx.sectionMeeting.findMany({ where: booked, select: sectionMeetingSelect });
  await assertFree(tx, meetings.map(toSectionMeeting), dates, { termId: { not: termId } });
}
