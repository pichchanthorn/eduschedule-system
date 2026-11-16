import "server-only";
import type { ActivityType, Prisma } from "@/generated/prisma/client";

/** Names that must never appear as a key in an activity record's details. */
const FORBIDDEN_KEY = /pass(word|phrase)?|secret|token|hash|credential|cookie|session[-_]?id|api[-_]?key/i;

/**
 * Activity records say what an administrator did, never what a secret was. This refuses details that contain a key
 * that looks like one (password, token, hash, ...), so a future caller cannot log a credential by mistake. It checks
 * every level of the details.
 */
export function assertNoSecrets(value: unknown, path = "details"): void {
  if (value === null || typeof value !== "object") return;
  if (Array.isArray(value)) {
    value.forEach((item, i) => assertNoSecrets(item, `${path}[${i}]`));
    return;
  }
  for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
    if (FORBIDDEN_KEY.test(key)) throw new Error(`activity ${path}.${key} looks like a secret and is not allowed`);
    assertNoSecrets(inner, `${path}.${key}`);
  }
}

export interface ActivityEntry {
  studentId: string;
  actorId: string;
  type: ActivityType;
  /** A reason key (such as POLICY_VIOLATION) or short text. */
  reason?: string | null | undefined;
  details?: Prisma.InputJsonObject | undefined;
  createdAt?: Date | undefined;
}

/**
 * Adds one record to the append-only activity history. Always called with the `tx` of the transaction that makes the
 * change, so the change and its record are saved together or not at all.
 */
export async function recordActivity(tx: Prisma.TransactionClient, entry: ActivityEntry) {
  if (entry.details) assertNoSecrets(entry.details);
  return tx.studentActivity.create({
    data: {
      studentId: entry.studentId,
      actorId: entry.actorId,
      type: entry.type,
      reason: entry.reason ?? null,
      ...(entry.details ? { details: entry.details } : {}),
      ...(entry.createdAt ? { createdAt: entry.createdAt } : {}),
    },
    select: { id: true },
  });
}
