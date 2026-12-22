import "server-only";
import { createHmac, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import {
  BBU_CODE_LENGTH,
  BBU_CODE_MAX_ATTEMPTS,
  BBU_CODE_MINUTES,
  BBU_CODES_PER_HOUR,
  BBU_EMAIL_MAX,
  BBU_RESEND_SECONDS,
  isSchoolEmail,
  readCode,
} from "@/domain/bbu-email";
import { StudentError } from "@/features/students/errors";
import { requireAdmin } from "@/features/students/authorization";
import { Prisma } from "@/generated/prisma/client";
import { getEnv } from "@/lib/env";
import { prisma } from "@/server/db";
import { isDeliverableRecipient } from "@/server/email/config";
import type { EmailProvider } from "@/server/email/provider";
import { sendSchoolEmailCode } from "@/server/email/service";
import { bucketKey } from "@/server/rate-limit/keys";
import { getRateLimitRuntime } from "@/server/rate-limit/runtime";
import { schoolEmailFeature } from "./settings";

// How a learner proves a school address: ask for a code, then type it in. Every function names the account by the id it is given, which
// the actions take from the session and never from the browser.

export interface VerificationOptions {
  now?: Date;
  /** Tests pass a fake. Production leaves this out. */
  provider?: EmailProvider;
}

export interface SchoolEmailState {
  /** The address a code is waiting for, if that code can still be used. */
  pendingEmail: string | null;
  verified: { email: string; at: Date } | null;
}

/** A code is six digits, so a plain hash of it could be reversed by trying them all. The server's secret is part of this one. */
export function hashSchoolEmailCode(secret: string, userId: string, email: string, code: string): string {
  return createHmac("sha256", secret).update(`bbu-email\u0000${userId}\u0000${email}\u0000${code}`).digest("hex");
}

const sameHash = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** The state to show, or null when there is nothing to show: the feature is off, or the account was verified by an administrator. */
export async function getSchoolEmailState(user: { id: string; role: string; studentType: string | null }, now = new Date()): Promise<SchoolEmailState | null> {
  if (!schoolEmailFeature().on || user.role !== "STUDENT" || user.studentType !== "EXTERNAL") return null;
  const row = await prisma.bbuEmailVerification.findUnique({ where: { userId: user.id } });
  const usable = row?.codeExpiresAt && row.codeExpiresAt > now && row.codeAttempts < BBU_CODE_MAX_ATTEMPTS;
  return {
    pendingEmail: usable ? row.pendingEmail : null,
    verified: row?.verifiedEmail && row.verifiedAt ? { email: row.verifiedEmail, at: row.verifiedAt } : null,
  };
}

/** For an administrator looking at a student. */
export async function getVerifiedSchoolEmail(actorId: string, studentId: string): Promise<{ email: string; at: Date } | null> {
  if (!schoolEmailFeature().on) return null;
  await requireAdmin(actorId);
  const row = await prisma.bbuEmailVerification.findUnique({ where: { userId: studentId }, select: { verifiedEmail: true, verifiedAt: true } });
  return row?.verifiedEmail && row.verifiedAt ? { email: row.verifiedEmail, at: row.verifiedAt } : null;
}

/** An active external learner. BBU students were already verified by the administrator who added them. */
async function requireLearner(userId: string): Promise<void> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true, studentType: true, accountStatus: true, mustChangePassword: true } });
  if (user?.role !== "STUDENT" || user.studentType !== "EXTERNAL" || user.accountStatus !== "ACTIVE" || user.mustChangePassword) throw new StudentError("FORBIDDEN");
}

/** Sends a new code to a school address. An earlier code stops working. */
export async function requestSchoolEmailCode(userId: string, rawEmail: unknown, options: VerificationOptions = {}): Promise<{ email: string }> {
  const feature = schoolEmailFeature();
  if (!feature.on) throw new StudentError("BBU_EMAIL_OFF");
  await requireLearner(userId);

  const email = typeof rawEmail === "string" ? rawEmail.trim().toLowerCase() : "";
  if (email === "") throw new StudentError("VALIDATION", { fieldErrors: { email: "required" } });
  if (email.length > BBU_EMAIL_MAX || !isDeliverableRecipient(email)) throw new StudentError("VALIDATION", { fieldErrors: { email: "invalidEmail" } });
  if (!isSchoolEmail(email, feature.domains)) throw new StudentError("BBU_EMAIL_NOT_SCHOOL");

  const current = await prisma.bbuEmailVerification.findUnique({ where: { userId }, select: { verifiedAt: true } });
  if (current?.verifiedAt) throw new StudentError("BBU_EMAIL_ALREADY_VERIFIED");

  // The limits are shared counters, so parallel requests cannot slip past them. The one on the address protects its owner from being
  // sent codes by many accounts.
  const { store, secret } = getRateLimitRuntime();
  if ((await store.hit(bucketKey(secret, "bbu-wait", userId), BBU_RESEND_SECONDS)).count > 1) throw new StudentError("BBU_EMAIL_WAIT");
  const hourly = [bucketKey(secret, "bbu-user", userId), bucketKey(secret, "bbu-address", email)];
  const hits = await Promise.all(hourly.map((key) => store.hit(key, 60 * 60)));
  if (hits.some((hit) => hit.count > BBU_CODES_PER_HOUR)) throw new StudentError("BBU_EMAIL_LIMIT");

  const now = options.now ?? new Date();
  const code = String(randomInt(10 ** BBU_CODE_LENGTH)).padStart(BBU_CODE_LENGTH, "0");
  const codeHash = hashSchoolEmailCode(getEnv().BETTER_AUTH_SECRET, userId, email, code);
  await prisma.bbuEmailVerification.createMany({ data: [{ userId }], skipDuplicates: true });
  const saved = await prisma.bbuEmailVerification.updateMany({
    where: { userId, verifiedAt: null },
    data: { pendingEmail: email, codeHash, codeExpiresAt: new Date(now.getTime() + BBU_CODE_MINUTES * 60_000), codeAttempts: 0 },
  });
  if (saved.count === 0) throw new StudentError("BBU_EMAIL_ALREADY_VERIFIED");

  const sent = await sendSchoolEmailCode({ to: email, code, minutes: BBU_CODE_MINUTES, idempotencyKey: randomUUID(), provider: options.provider });
  if (!sent.ok) {
    // Only the short code of the failure: never the address or the code.
    console.error("school email code not sent", sent.error);
    await prisma.bbuEmailVerification.updateMany({ where: { userId, codeHash }, data: { pendingEmail: null, codeHash: null, codeExpiresAt: null } });
    // Not the person's fault, so it does not use up their hour. The one-minute wait stays.
    await Promise.all(hourly.map((key) => store.refund(key)));
    throw new StudentError("BBU_EMAIL_NOT_SENT");
  }
  return { email };
}

/** Checks a typed code. The right one verifies the address for this account, for good. */
export async function confirmSchoolEmailCode(userId: string, rawCode: unknown, options: VerificationOptions = {}): Promise<{ email: string }> {
  if (!schoolEmailFeature().on) throw new StudentError("BBU_EMAIL_OFF");
  await requireLearner(userId);
  const code = readCode(rawCode);
  if (!code) throw new StudentError("VALIDATION", { fieldErrors: { code: "invalidVerificationCode" } });
  const now = options.now ?? new Date();

  // The try is counted before the code is compared, in one statement, so parallel guesses cannot get more than their five.
  const counted = await prisma.bbuEmailVerification.updateMany({
    where: { userId, verifiedAt: null, codeExpiresAt: { gt: now }, codeAttempts: { lt: BBU_CODE_MAX_ATTEMPTS } },
    data: { codeAttempts: { increment: 1 } },
  });
  const row = await prisma.bbuEmailVerification.findUnique({ where: { userId } });
  if (row?.verifiedAt) throw new StudentError("BBU_EMAIL_ALREADY_VERIFIED");
  if (counted.count === 0 || !row?.pendingEmail || !row.codeHash) throw new StudentError("BBU_CODE_EXPIRED");
  if (!sameHash(row.codeHash, hashSchoolEmailCode(getEnv().BETTER_AUTH_SECRET, userId, row.pendingEmail, code))) throw new StudentError("BBU_CODE_WRONG");

  try {
    const verified = await prisma.bbuEmailVerification.updateMany({
      where: { userId, codeHash: row.codeHash, verifiedAt: null },
      data: { verifiedEmail: row.pendingEmail, verifiedAt: now, pendingEmail: null, codeHash: null, codeExpiresAt: null, codeAttempts: 0 },
    });
    if (verified.count === 0) throw new StudentError("BBU_CODE_EXPIRED");
  } catch (error) {
    // Said only now, to somebody who has shown that the mailbox is theirs.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new StudentError("BBU_EMAIL_USED");
    throw error;
  }
  return { email: row.pendingEmail };
}
