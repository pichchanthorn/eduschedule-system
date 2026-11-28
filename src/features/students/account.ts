import "server-only";
import { randomUUID } from "node:crypto";
import { systemClock, type Clock } from "@/domain/registration";
import type { Prisma } from "@/generated/prisma/client";
import { generateTemporaryPassword } from "@/features/auth/password";
import { createNotifications } from "@/features/notifications/create";
import { accountReactivatedNotice, accountSuspendedNotice, passwordResetNotice } from "@/features/notifications/templates";
import { fieldErrorsOf } from "@/lib/action-errors";
import { buildPasswordResetPayload, buildSuspensionPayload } from "@/server/email/payloads";
import { auth } from "@/server/auth";
import { prisma } from "@/server/db";
import { recordActivity } from "./activity";
import { requireAdmin } from "./authorization";
import { StudentError } from "./errors";
import { reactivateSchema, suspendSchema } from "./schemas";

// Resetting a password, suspending and reactivating a student. ADMIN only; each function re-checks the actor in the
// database first. Every change, its activity records and its notification are saved in ONE transaction. No password
// is ever stored in plaintext, logged, or put in an activity record.

export interface AccountOptions {
  clock?: Clock;
}

interface LockedStudent {
  id: string;
  name: string;
  email: string;
  status: "ACTIVE" | "SUSPENDED";
  systemStudentId: string | null;
}

/** Locks the student's user row for the rest of the transaction. Anything that is not a student reads as NOT_FOUND. */
async function lockStudent(tx: Prisma.TransactionClient, studentId: string): Promise<LockedStudent> {
  const rows = await tx.$queryRaw<{ id: string; name: string; email: string; status: "ACTIVE" | "SUSPENDED"; code: string | null }[]>`
    SELECT "id", "name", "email", "account_status"::text AS status, "system_student_id" AS code
    FROM "user" WHERE "id" = ${studentId} AND "role" = 'STUDENT' FOR UPDATE`;
  const row = rows[0];
  if (!row) throw new StudentError("NOT_FOUND");
  return { id: row.id, name: row.name, email: row.email, status: row.status, systemStudentId: row.code };
}

/** Removes every session the student has, so none of their devices stays signed in. Returns how many there were. */
async function revokeSessions(tx: Prisma.TransactionClient, studentId: string): Promise<number> {
  const result = await tx.session.deleteMany({ where: { userId: studentId } });
  return result.count;
}

// --- Password reset -------------------------------------------------------------------------------------------

export interface PasswordResetResult {
  /** Shown to the administrator exactly once. Not stored in plaintext, not logged, not in any activity record. */
  temporaryPassword: string;
  sessionsRevoked: number;
}

/** What the server keeps for itself: the reply to the administrator, plus the notice email that was queued with the reset. */
export interface PasswordResetOutcome extends PasswordResetResult {
  /** The email that tells the student. It is only queued here; sending it never affects the reset. It holds no password. */
  emailDeliveryId: string;
}

/**
 * Gives the student a new secure temporary password: it is hashed with Better Auth's hasher, the student must replace
 * it at the next sign-in, and every session they have is revoked. The old password stops working at once. A notice email
 * (no password in it) is queued in the same transaction; it is sent afterwards, and a failure to send never undoes the reset.
 */
export async function resetStudentPassword(actorId: string, studentId: string, options: AccountOptions = {}): Promise<PasswordResetOutcome> {
  await requireAdmin(actorId);
  const now = (options.clock ?? systemClock)();
  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await (await auth.$context).password.hash(temporaryPassword);

  const { sessionsRevoked, emailDeliveryId } = await prisma.$transaction(async (tx) => {
    const student = await lockStudent(tx, studentId);
    const updated = await tx.account.updateMany({ where: { userId: studentId, providerId: "credential" }, data: { password: passwordHash, updatedAt: now } });
    if (updated.count === 0) {
      await tx.account.create({ data: { id: randomUUID(), accountId: studentId, providerId: "credential", userId: studentId, password: passwordHash } });
    }
    await tx.user.update({ where: { id: studentId }, data: { mustChangePassword: true, updatedAt: now } });
    const revoked = await revokeSessions(tx, studentId);

    const activity = await recordActivity(tx, { studentId, actorId, type: "PASSWORD_RESET", createdAt: now });
    await recordActivity(tx, { studentId, actorId, type: "SESSION_REVOKED", reason: "PASSWORD_RESET", details: { sessionsRevoked: revoked }, createdAt: now });
    await createNotifications(tx, [{ studentId, content: passwordResetNotice(), dedupeKey: `password-reset:${randomUUID()}`, createdAt: now }]);

    // The notice email: who and when, never the password (the payload has no field for one, and the password is not in scope here
    // beyond the hash above). One email per reset: it belongs to this reset's own activity record.
    const delivery = await tx.emailDelivery.create({
      data: {
        studentId,
        activityId: activity.id,
        toEmail: student.email,
        payload: buildPasswordResetPayload({ name: student.name, systemStudentId: student.systemStudentId, resetAt: now }),
        status: "PENDING",
        nextAttemptAt: now,
        createdAt: now,
        updatedAt: now,
      },
      select: { id: true },
    });
    return { sessionsRevoked: revoked, emailDeliveryId: delivery.id };
  });
  return { temporaryPassword, sessionsRevoked, emailDeliveryId };
}

// --- Suspending and reactivating -------------------------------------------------------------------------------

export interface SuspendResult {
  suspendedAt: string;
  sessionsRevoked: number;
  /** The email that tells the student. It is only queued here; sending it never affects the suspension. */
  emailDeliveryId: string;
}

/**
 * Suspends a student. In one transaction: the account is marked suspended (so sign-in and every protected page and
 * action refuse it), every session is revoked, the reason is recorded, the student gets an in-app notice, and the
 * suspension email is queued. Registrations and seat counts are NOT touched. A suspended account cannot be
 * suspended again.
 */
export async function suspendStudent(actorId: string, studentId: string, rawInput: unknown, options: AccountOptions = {}): Promise<SuspendResult> {
  await requireAdmin(actorId);
  const parsed = suspendSchema.safeParse(rawInput);
  if (!parsed.success) throw new StudentError("VALIDATION", { fieldErrors: fieldErrorsOf(parsed.error.issues) });
  const { reason, note } = parsed.data;
  const now = (options.clock ?? systemClock)();

  return prisma.$transaction(async (tx) => {
    const student = await lockStudent(tx, studentId);
    if (student.status === "SUSPENDED") throw new StudentError("ALREADY_SUSPENDED");

    await tx.user.update({
      where: { id: studentId },
      data: { accountStatus: "SUSPENDED", suspendedAt: now, suspendedById: actorId, suspensionReason: reason, suspensionNote: note ?? null, updatedAt: now },
    });
    const revoked = await revokeSessions(tx, studentId);

    const activity = await recordActivity(tx, {
      studentId,
      actorId,
      type: "ACCOUNT_SUSPENDED",
      reason,
      details: { ...(note ? { note } : {}), sessionsRevoked: revoked },
      createdAt: now,
    });
    await recordActivity(tx, { studentId, actorId, type: "SESSION_REVOKED", reason: "ACCOUNT_SUSPENDED", details: { sessionsRevoked: revoked }, createdAt: now });
    await createNotifications(tx, [{ studentId, content: accountSuspendedNotice(), dedupeKey: `account-suspended:${activity.id}`, createdAt: now }]);

    // The email says who, what and why, never a secret. The administrator's free-text note stays internal.
    const delivery = await tx.emailDelivery.create({
      data: {
        studentId,
        activityId: activity.id,
        toEmail: student.email,
        payload: buildSuspensionPayload({ name: student.name, systemStudentId: student.systemStudentId, reason, suspendedAt: now }),
        status: "PENDING",
        nextAttemptAt: now,
        createdAt: now,
        updatedAt: now,
      },
      select: { id: true },
    });
    return { suspendedAt: now.toISOString(), sessionsRevoked: revoked, emailDeliveryId: delivery.id };
  });
}

/** Reactivates a suspended student: the account works again, the reason is recorded, and the student is told in-app. */
export async function reactivateStudent(actorId: string, studentId: string, rawInput: unknown, options: AccountOptions = {}): Promise<{ reactivatedAt: string }> {
  await requireAdmin(actorId);
  const parsed = reactivateSchema.safeParse(rawInput);
  if (!parsed.success) throw new StudentError("VALIDATION", { fieldErrors: fieldErrorsOf(parsed.error.issues) });
  const { reason, note } = parsed.data;
  const now = (options.clock ?? systemClock)();

  await prisma.$transaction(async (tx) => {
    const student = await lockStudent(tx, studentId);
    if (student.status !== "SUSPENDED") throw new StudentError("NOT_SUSPENDED");

    await tx.user.update({
      where: { id: studentId },
      data: { accountStatus: "ACTIVE", reactivatedAt: now, reactivatedById: actorId, updatedAt: now },
    });
    const activity = await recordActivity(tx, {
      studentId,
      actorId,
      type: "ACCOUNT_REACTIVATED",
      reason,
      details: note ? { note } : {},
      createdAt: now,
    });
    await createNotifications(tx, [{ studentId, content: accountReactivatedNotice(), dedupeKey: `account-reactivated:${activity.id}`, createdAt: now }]);
  });
  return { reactivatedAt: now.toISOString() };
}

// --- Reading ---------------------------------------------------------------------------------------------------

export interface StudentSecurityDto {
  /** Sessions that have not expired (devices where the student is signed in). */
  activeSessions: number;
  mustChangePassword: boolean;
}

/** What the Security tab shows besides the status: where the student is signed in, and whether a password change is due. */
export async function getStudentSecurity(actorId: string, studentId: string, options: AccountOptions = {}): Promise<StudentSecurityDto> {
  await requireAdmin(actorId);
  const now = (options.clock ?? systemClock)();
  const [user, activeSessions] = await Promise.all([
    prisma.user.findFirst({ where: { id: studentId, role: "STUDENT" }, select: { mustChangePassword: true } }),
    prisma.session.count({ where: { userId: studentId, expiresAt: { gt: now } } }),
  ]);
  if (!user) throw new StudentError("NOT_FOUND");
  return { activeSessions, mustChangePassword: user.mustChangePassword };
}
