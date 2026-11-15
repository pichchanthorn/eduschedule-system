import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { recordActivity } from "@/features/students/activity";
import { createNotifications } from "@/features/notifications/create";
import {
  registrationCancelledNotice,
  registrationSuccessNotice,
  sectionCancelledNotice,
  sectionChangedNotice,
  type SectionSnapshot,
} from "@/features/notifications/templates";

// What is written next to a registration change, in the same transaction: the student's activity record and the
// student's in-app notification. One place, so every path that changes a registration says the same thing.

/** What a registration (or its section) looked like, in the shape a notification keeps. */
export interface RegistrationFacts {
  registrationId: string;
  sectionId: string;
  courseCode: string;
  courseTitleEn: string;
  courseTitleKm: string | null;
  sectionCode: string;
  termCode: string;
}

export function snapshotOf(facts: RegistrationFacts): SectionSnapshot {
  return {
    courseCode: facts.courseCode,
    courseTitleEn: facts.courseTitleEn,
    courseTitleKm: facts.courseTitleKm,
    sectionCode: facts.sectionCode,
    termCode: facts.termCode,
    sectionId: facts.sectionId,
    registrationId: facts.registrationId,
  };
}

const detailsOf = (facts: RegistrationFacts) => ({
  registrationId: facts.registrationId,
  sectionId: facts.sectionId,
  courseCode: facts.courseCode,
  sectionCode: facts.sectionCode,
  termCode: facts.termCode,
});

const snapshotJson = (facts: RegistrationFacts): Prisma.InputJsonObject => ({ ...snapshotOf(facts) });

export async function recordRegistrationAdded(
  tx: Prisma.TransactionClient,
  input: { actorId: string; studentId: string; facts: RegistrationFacts; by: "STUDENT" | "ADMIN"; at: Date },
): Promise<void> {
  await recordActivity(tx, {
    studentId: input.studentId,
    actorId: input.actorId,
    type: "REGISTRATION_ADDED",
    details: { ...detailsOf(input.facts), source: input.by },
    createdAt: input.at,
  });
  await createNotifications(tx, [
    {
      studentId: input.studentId,
      content: registrationSuccessNotice(snapshotOf(input.facts)),
      relatedKind: "registration",
      relatedId: input.facts.registrationId,
      snapshot: snapshotJson(input.facts),
      dedupeKey: `registration-success:${input.facts.registrationId}`,
      createdAt: input.at,
    },
  ]);
}

export async function recordRegistrationCancelled(
  tx: Prisma.TransactionClient,
  input: { actorId: string; studentId: string; facts: RegistrationFacts; by: "STUDENT" | "ADMIN"; at: Date },
): Promise<void> {
  await recordActivity(tx, {
    studentId: input.studentId,
    actorId: input.actorId,
    type: "REGISTRATION_CANCELLED",
    reason: input.by === "ADMIN" ? "ADMIN" : "STUDENT",
    details: { ...detailsOf(input.facts), cancelledBy: input.by },
    createdAt: input.at,
  });
  await createNotifications(tx, [
    {
      studentId: input.studentId,
      content: registrationCancelledNotice(snapshotOf(input.facts), input.by),
      relatedKind: "registration",
      relatedId: input.facts.registrationId,
      snapshot: snapshotJson(input.facts),
      dedupeKey: `registration-cancelled:${input.facts.registrationId}`,
      createdAt: input.at,
    },
  ]);
}

/** A section was cancelled: every student who was in it gets the record and the notice (one transaction). */
export async function recordSectionCancelled(
  tx: Prisma.TransactionClient,
  input: { actorId: string; entries: readonly { studentId: string; facts: RegistrationFacts }[]; at: Date },
): Promise<void> {
  if (input.entries.length === 0) return;
  for (const entry of input.entries) {
    await recordActivity(tx, {
      studentId: entry.studentId,
      actorId: input.actorId,
      type: "REGISTRATION_CANCELLED",
      reason: "SECTION_CANCELLED",
      details: { ...detailsOf(entry.facts), cancelledBy: "ADMIN" },
      createdAt: input.at,
    });
  }
  await createNotifications(
    tx,
    input.entries.map((entry) => ({
      studentId: entry.studentId,
      content: sectionCancelledNotice(snapshotOf(entry.facts)),
      relatedKind: "registration",
      relatedId: entry.facts.registrationId,
      snapshot: snapshotJson(entry.facts),
      dedupeKey: `section-cancelled:${entry.facts.registrationId}`,
      createdAt: input.at,
    })),
  );
}

export async function recordSectionChanged(
  tx: Prisma.TransactionClient,
  input: {
    actorId: string;
    studentId: string;
    from: RegistrationFacts;
    to: RegistrationFacts;
    reason: string;
    note: string | null;
    at: Date;
  },
): Promise<void> {
  await recordActivity(tx, {
    studentId: input.studentId,
    actorId: input.actorId,
    type: "SECTION_CHANGED",
    reason: input.reason,
    details: {
      ...(input.note ? { note: input.note } : {}),
      before: detailsOf(input.from),
      after: detailsOf(input.to),
    },
    createdAt: input.at,
  });
  await createNotifications(tx, [
    {
      studentId: input.studentId,
      content: sectionChangedNotice(snapshotOf(input.from), snapshotOf(input.to)),
      relatedKind: "registration",
      relatedId: input.to.registrationId,
      snapshot: { from: snapshotJson(input.from), to: snapshotJson(input.to) },
      dedupeKey: `section-changed:${input.to.registrationId}`,
      createdAt: input.at,
    },
  ]);
}
