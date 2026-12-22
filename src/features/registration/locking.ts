import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/server/db";
import { classifyPersistenceError, RegistrationError, toRegistrationErrorCode } from "./errors";

/** How long one lock wait may last before it fails with BUSY (PostgreSQL lock_timeout). */
export const DEFAULT_LOCK_TIMEOUT_MS = 5_000;
/** How long to wait for a free pooled connection to start the transaction (Prisma maxWait). */
export const DEFAULT_TX_MAX_WAIT_MS = 10_000;
/** How long the whole transaction may run (Prisma timeout). */
export const DEFAULT_TX_TIMEOUT_MS = 10_000;

export interface LockOptions {
  lockTimeoutMs?: number;
  transactionMaxWaitMs?: number;
  transactionTimeoutMs?: number;
}

function integerInRange(value: number, min: number, max: number, name: string): number {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new RangeError(`${name} must be a whole number from ${min} to ${max}`);
  }
  return value;
}

/**
 * Runs `work` in ONE interactive transaction (READ COMMITTED) that holds a lock on the section row.
 *
 * Every registration change (register, cancel, and later the admin paths, the section cancellation
 * and the capacity change) goes through here, so they are serialized per section and always take the
 * same single lock: there is no lock ordering to get wrong, so no deadlock between them.
 *
 *  1. set_config('lock_timeout', ..., true) bounds every lock wait in this transaction; it reverts when
 *     the transaction ends, so a pooled connection is never left with a changed timeout.
 *  2. SELECT ... FOR UPDATE takes the section row lock. It also makes any registration INSERT wait: the
 *     foreign key takes FOR KEY SHARE on the section row, which conflicts with FOR UPDATE.
 *  3. `work` runs with the lock held. At READ COMMITTED each statement sees a fresh snapshot, so after
 *     the lock is granted it sees everything the previous lock holder committed.
 *
 * Two separate Prisma queries, each its own prepared statement with its own $1. Values are always bind
 * parameters (tagged templates), never built into the SQL text.
 *
 * `work` must use ONLY the `tx` it is given. Using the global client inside would need a second
 * connection, and with the default pool of 10 enough waiting transactions would starve each other.
 *
 * Failures: a RegistrationError thrown by `work` rolls the transaction back and passes through
 * unchanged. A lock timeout, a transaction start timeout, a deadlock, or a unique violation on one of
 * the two partial unique indexes becomes the matching RegistrationError (BUSY, ALREADY_REGISTERED,
 * SAME_COURSE_REGISTERED). Anything else is rethrown for the caller to log and report as UNKNOWN.
 */
export async function withSectionLock<T>(
  sectionId: string,
  options: LockOptions,
  work: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  return withSectionsLock([sectionId], options, work);
}

/**
 * Like {@link withSectionLock}, for a change that involves more than one section (moving a student from one section
 * to another). The section rows are locked ONE AT A TIME in a fixed order (sorted by id), so two moves in opposite
 * directions (A to B and B to A) take the locks in the same order and cannot deadlock. Every other path locks a
 * single section, so it can never be part of a cycle with this one. Duplicate ids are locked once.
 */
export async function withSectionsLock<T>(
  sectionIds: readonly string[],
  options: LockOptions,
  work: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  const ordered = [...new Set(sectionIds)].sort();
  if (ordered.length === 0) throw new RangeError("at least one section is required");
  return withBoundedLocks(options, async (tx) => {
    for (const sectionId of ordered) {
      const locked = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "section" WHERE "id" = ${sectionId} FOR UPDATE`;
      if (locked.length === 0) throw new RegistrationError("NOT_FOUND");
    }
    return await work(tx);
  });
}

/**
 * Runs `work` in one interactive transaction whose lock waits are bounded (step 1 above), without locking anything itself. For a
 * change that takes other locks than a section's: a lock timeout still becomes BUSY instead of waiting for ever.
 */
export async function withBoundedLocks<T>(options: LockOptions, work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  const lockMs = integerInRange(options.lockTimeoutMs ?? DEFAULT_LOCK_TIMEOUT_MS, 1, 60_000, "lockTimeoutMs");
  const maxWait = integerInRange(options.transactionMaxWaitMs ?? DEFAULT_TX_MAX_WAIT_MS, 1, 120_000, "transactionMaxWaitMs");
  const timeout = integerInRange(options.transactionTimeoutMs ?? DEFAULT_TX_TIMEOUT_MS, 1, 120_000, "transactionTimeoutMs");

  try {
    return await prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT set_config('lock_timeout', ${`${lockMs}ms`}, true)`;
        return await work(tx);
      },
      { maxWait, timeout },
    );
  } catch (error) {
    if (error instanceof RegistrationError) throw error;
    const failure = classifyPersistenceError(error);
    // A deadlock is not expected by design (there is only one lock), so make it visible. Type only.
    if (failure === "DEADLOCK") console.error("registration transaction conflict", error instanceof Error ? error.name : "unknown");
    const code = toRegistrationErrorCode(failure);
    if (code) throw new RegistrationError(code);
    throw error;
  }
}
