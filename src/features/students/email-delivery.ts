import "server-only";
import { systemClock, type Clock } from "@/domain/registration";
import { prisma } from "@/server/db";
import { safeErrorCode, safeErrorCodeOrNull } from "@/server/email/errors";
import { emailKindOf } from "@/server/email/payloads";
import type { EmailProvider } from "@/server/email/provider";
import { sendEmail } from "@/server/email/service";
import { requireAdmin } from "./authorization";
import { StudentError } from "./errors";
import { idempotencyKeyFor, MANUAL_COOLDOWN_MS, manualRetryAvailableAt, nextAfterFailure, STALE_SENDING_MS, type EmailStatusName } from "./email-schedule";

// Sending the security emails (the suspension notice and the password-reset notice), and being honest about it.
//
//  - The email is queued inside the suspension transaction (PENDING). Sending is a separate step, so a failure to send
//    can never undo or block a suspension.
//  - Three automatic attempts: now, 1 minute after the first failure, 5 minutes after the second. Then FAILED.
//  - After that any administrator may retry, as often as needed, but two tries must be at least a minute apart.
//  - Every attempt is claimed with ONE atomic UPDATE (status -> SENDING), so two workers, two administrators or a
//    double click can never send the same attempt twice.
//  - Every attempt is recorded (when, how it ended, who started a manual one). A delivery is SENT only when the
//    provider said so. With no provider configured every attempt fails with EMAIL_NOT_CONFIGURED, and says so.

export interface DeliveryOptions {
  clock?: Clock;
  /** Tests pass a fake; production uses the one chosen by the environment. */
  provider?: EmailProvider;
}

type Claimed = { attemptNo: number; toEmail: string; payload: unknown };

/** Atomically takes the right to make ONE attempt. Null when someone else already has it, or it is not due. */
async function claim(deliveryId: string, mode: "AUTOMATIC" | "MANUAL", now: Date): Promise<Claimed | null> {
  const cooldownEnd = new Date(now.getTime() - MANUAL_COOLDOWN_MS);
  const rows =
    mode === "AUTOMATIC"
      ? await prisma.$queryRaw<{ attempts: number; to_email: string; payload: unknown }[]>`
          UPDATE "email_delivery"
          SET "status" = 'SENDING', "attempts" = "attempts" + 1, "last_attempt_at" = ${now}, "updated_at" = ${now}
          WHERE "id" = ${deliveryId} AND "status" IN ('PENDING', 'RETRYING') AND ("next_attempt_at" IS NULL OR "next_attempt_at" <= ${now})
          RETURNING "attempts", "to_email", "payload"`
      : await prisma.$queryRaw<{ attempts: number; to_email: string; payload: unknown }[]>`
          UPDATE "email_delivery"
          SET "status" = 'SENDING', "attempts" = "attempts" + 1, "last_attempt_at" = ${now}, "updated_at" = ${now}
          WHERE "id" = ${deliveryId} AND "status" = 'FAILED' AND ("last_attempt_at" IS NULL OR "last_attempt_at" <= ${cooldownEnd})
          RETURNING "attempts", "to_email", "payload"`;
  const row = rows[0];
  return row ? { attemptNo: row.attempts, toEmail: row.to_email, payload: row.payload } : null;
}

/** Records how the attempt ended and moves the delivery to its next state, in one transaction. */
async function finish(input: {
  deliveryId: string;
  attemptNo: number;
  startedAt: Date;
  finishedAt: Date;
  manual: boolean;
  actorId: string | null;
  error: string | null;
}): Promise<EmailStatusName> {
  const { deliveryId, attemptNo, manual, actorId, error } = input;
  const failure = error === null ? null : nextAfterFailure(attemptNo, manual, input.finishedAt);
  const status: EmailStatusName = failure ? failure.status : "SENT";
  await prisma.$transaction(async (tx) => {
    await tx.emailAttempt.create({ data: { deliveryId, attemptNo, at: input.startedAt, success: error === null, error, manual, actorId } });
    await tx.emailDelivery.update({
      where: { id: deliveryId },
      data: { status, nextAttemptAt: failure ? failure.nextAttemptAt : null, lastError: error, updatedAt: input.finishedAt },
    });
  });
  return status;
}

export type AttemptOutcome = EmailStatusName | "SKIPPED";

async function makeAttempt(
  deliveryId: string,
  mode: "AUTOMATIC" | "MANUAL",
  actorId: string | null,
  options: DeliveryOptions,
): Promise<AttemptOutcome> {
  const clock = options.clock ?? systemClock;
  const startedAt = clock();
  const claimed = await claim(deliveryId, mode, startedAt);
  if (!claimed) return "SKIPPED";

  let error: string | null;
  try {
    // An attempt that follows one with an unknown outcome reuses its idempotency key (see idempotencyKeyFor), so a message the
    // provider already accepted is never sent twice.
    const earlier = await prisma.emailAttempt.findMany({ where: { deliveryId, attemptNo: { lt: claimed.attemptNo } }, select: { attemptNo: true, error: true } });
    // The central email service checks the recipient and the payload (by its kind), writes the message, sends it, and answers
    // with a safe code.
    const result = await sendEmail({
      to: claimed.toEmail,
      payload: claimed.payload,
      idempotencyKey: idempotencyKeyFor(deliveryId, claimed.attemptNo, earlier),
      ...(options.provider ? { provider: options.provider } : {}),
    });
    // Whatever was returned, only an allowed code is ever stored.
    error = result.ok ? null : safeErrorCode(result.error);
  } catch {
    // Never leave a delivery stuck as SENDING, and never keep the details of what went wrong.
    error = "ERROR";
  }
  return finish({ deliveryId, attemptNo: claimed.attemptNo, startedAt, finishedAt: clock(), manual: mode === "MANUAL", actorId, error });
}

/** One automatic attempt, if it is due. Safe to call from anywhere, any number of times: an attempt is made at most once. */
export function attemptDelivery(deliveryId: string, options: DeliveryOptions = {}): Promise<AttemptOutcome> {
  return makeAttempt(deliveryId, "AUTOMATIC", null, options);
}

/**
 * An administrator retries an email whose automatic attempts are used up. Only a FAILED email can be retried, and two
 * tries must be at least a minute apart. Any administrator may do it, as often as needed.
 */
export async function retryEmailDelivery(actorId: string, deliveryId: string, options: DeliveryOptions = {}): Promise<AttemptOutcome> {
  await requireAdmin(actorId);
  const now = (options.clock ?? systemClock)();
  const delivery = await prisma.emailDelivery.findUnique({ where: { id: deliveryId }, select: { status: true, lastAttemptAt: true } });
  if (!delivery) throw new StudentError("NOT_FOUND");
  if (delivery.status !== "FAILED") throw new StudentError("EMAIL_NOT_RETRYABLE");
  const availableAt = manualRetryAvailableAt(delivery.lastAttemptAt);
  if (availableAt && availableAt.getTime() > now.getTime()) throw new StudentError("EMAIL_COOLDOWN");

  const outcome = await makeAttempt(deliveryId, "MANUAL", actorId, options);
  // Skipped means another administrator claimed this very attempt a moment ago: no duplicate was sent.
  if (outcome === "SKIPPED") throw new StudentError("EMAIL_COOLDOWN");
  return outcome;
}

/**
 * Makes every automatic attempt that is due (the scheduler calls this about once a minute), after first settling any
 * attempt that was interrupted. Returns how many attempts were made.
 */
export async function processDueEmails(options: DeliveryOptions & { limit?: number } = {}): Promise<{ attempted: number; sent: number }> {
  const clock = options.clock ?? systemClock;
  await recoverStaleSending(clock());
  const due = await prisma.emailDelivery.findMany({
    where: { status: { in: ["PENDING", "RETRYING"] }, OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: clock() } }] },
    select: { id: true },
    orderBy: { nextAttemptAt: "asc" },
    take: options.limit ?? 25,
  });
  let attempted = 0;
  let sent = 0;
  for (const { id } of due) {
    const outcome = await attemptDelivery(id, options);
    if (outcome === "SKIPPED") continue;
    attempted += 1;
    if (outcome === "SENT") sent += 1;
  }
  return { attempted, sent };
}

/** An attempt stuck as SENDING for too long was interrupted (a restart, a crash). It is recorded as a failed attempt. */
export async function recoverStaleSending(now: Date): Promise<number> {
  const cutoff = new Date(now.getTime() - STALE_SENDING_MS);
  const stale = await prisma.emailDelivery.findMany({ where: { status: "SENDING", lastAttemptAt: { lt: cutoff } }, select: { id: true, attempts: true, lastAttemptAt: true } });
  for (const row of stale) {
    await prisma.$transaction(async (tx) => {
      // Guarded: if it finished in the meantime, nothing changes.
      const next = nextAfterFailure(row.attempts, false, now);
      const moved = await tx.emailDelivery.updateMany({
        where: { id: row.id, status: "SENDING", lastAttemptAt: { lt: cutoff } },
        data: { status: next.status, nextAttemptAt: next.nextAttemptAt ?? null, lastError: "INTERRUPTED", updatedAt: now },
      });
      if (moved.count === 1) {
        await tx.emailAttempt.create({ data: { deliveryId: row.id, attemptNo: row.attempts, at: row.lastAttemptAt ?? now, success: false, error: "INTERRUPTED", manual: false } });
      }
    });
  }
  return stale.length;
}

// --- Reading --------------------------------------------------------------------------------------------------

export interface EmailAttemptDto {
  attemptNo: number;
  at: string;
  success: boolean;
  error: string | null;
  manual: boolean;
  actorName: string | null;
}

export interface EmailDeliveryDto {
  id: string;
  activityId: string;
  kind: string;
  status: EmailStatusName;
  attempts: number;
  toEmail: string;
  lastError: string | null;
  createdAt: string;
  lastAttemptAt: string | null;
  nextAttemptAt: string | null;
  /** True when an administrator may retry it (FAILED); the earliest moment is `retryAvailableAt`. */
  canRetry: boolean;
  retryAvailableAt: string | null;
  attemptsLog: EmailAttemptDto[];
}

/** The emails sent to (or queued for) a student, newest first, with every attempt. */
export async function listEmailDeliveries(actorId: string, studentId: string): Promise<EmailDeliveryDto[]> {
  await requireAdmin(actorId);
  const rows = await prisma.emailDelivery.findMany({
    where: { studentId },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      activityId: true,
      payload: true,
      status: true,
      attempts: true,
      toEmail: true,
      lastError: true,
      createdAt: true,
      lastAttemptAt: true,
      nextAttemptAt: true,
      attemptsLog: { orderBy: { attemptNo: "asc" }, select: { attemptNo: true, at: true, success: true, error: true, manual: true, actor: { select: { name: true } } } },
    },
  });
  return rows.map((row) => {
    const available = row.status === "FAILED" ? manualRetryAvailableAt(row.lastAttemptAt) : null;
    return {
      id: row.id,
      activityId: row.activityId,
      kind: emailKindOf(row.payload),
      status: row.status,
      attempts: row.attempts,
      toEmail: row.toEmail,
      // Whatever is in the database, only an allowed code reaches a screen.
      lastError: safeErrorCodeOrNull(row.lastError),
      createdAt: row.createdAt.toISOString(),
      lastAttemptAt: row.lastAttemptAt ? row.lastAttemptAt.toISOString() : null,
      nextAttemptAt: row.nextAttemptAt ? row.nextAttemptAt.toISOString() : null,
      canRetry: row.status === "FAILED",
      retryAvailableAt: available ? available.toISOString() : null,
      attemptsLog: row.attemptsLog.map((a) => ({
        attemptNo: a.attemptNo,
        at: a.at.toISOString(),
        success: a.success,
        error: safeErrorCodeOrNull(a.error),
        manual: a.manual,
        actorName: a.actor?.name ?? null,
      })),
    };
  });
}
