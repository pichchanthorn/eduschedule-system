import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/server/db";

// Helpers for tests that need two or more database transactions to overlap, without sleeps and without
// guessing at timing. The pattern: a HOLDER transaction takes a lock and stays open; the test starts
// the competing calls, waits (with a deadline) until PostgreSQL itself reports them blocked, and only
// then lets the holder finish. Whatever the interleaving of the commits afterwards, the assertions are
// about outcomes that every legal order must produce.
//
// Pool budget: the Prisma client uses a pool of 10 connections and a transaction that waits for a lock
// HOLDS its connection. A test therefore keeps its blocked callers at 6 or fewer (holder 1 + waiters 6
// + the polling query 1 = 8, leaving 2 spare). Callers beyond the pool wait inside Prisma, not in
// PostgreSQL, and would never show up as blocked sessions.

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Fails with a readable message instead of hanging the test until its global timeout. */
export async function withDeadline<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Deadline of ${ms} ms exceeded: ${label}`)), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Patterns that identify a session waiting for the section row lock (the SELECT ... FOR UPDATE). */
export const SECTION_LOCK_WAITERS = { like1: '%FROM "section"%', like2: "%FOR UPDATE%" } as const;
/** Patterns that identify a session waiting inside the INSERT into registration (for example on a unique index). */
export const REGISTRATION_INSERT_WAITERS = { like1: "%INSERT INTO%", like2: '%"registration"%' } as const;

/** How many other sessions on this database are waiting for a lock and are running a matching statement. */
export async function countBlocked(patterns: { like1: string; like2: string }): Promise<number> {
  const rows = await prisma.$queryRaw<{ n: number }[]>`
    SELECT count(*)::int AS n FROM pg_stat_activity
     WHERE datname = current_database() AND pid <> pg_backend_pid()
       AND wait_event_type = 'Lock'
       AND query LIKE ${patterns.like1} AND query LIKE ${patterns.like2}`;
  return rows[0]?.n ?? 0;
}

/**
 * Polls until exactly `expected` sessions are blocked, or fails at the deadline. Seeing MORE than
 * expected also fails at once: it means a session from an earlier step is still stuck.
 */
export async function waitUntilBlocked(
  expected: number,
  patterns: { like1: string; like2: string },
  ms = 10_000,
): Promise<void> {
  const deadline = Date.now() + ms;
  for (;;) {
    const seen = await countBlocked(patterns);
    if (seen === expected) return;
    if (seen > expected) throw new Error(`Expected ${expected} blocked sessions but saw ${seen}: a session is stuck.`);
    if (Date.now() > deadline) throw new Error(`Timed out after ${ms} ms waiting for ${expected} blocked sessions; saw ${seen}.`);
    await sleep(25);
  }
}

export interface HolderControls {
  /** Ends the holder transaction. Safe to call more than once; only the first call counts. */
  release(mode?: "commit" | "rollback"): void;
}

class RollbackRequested extends Error {
  constructor() {
    super("holder rollback requested");
    this.name = "RollbackRequested";
  }
}

/**
 * Opens a transaction, runs `setup` in it, and keeps it open until the body releases it. The body runs
 * once the setup is done. Whatever happens, the holder is released and awaited in the end, and a failure
 * of the holder itself is reported (unless the body already failed, in which case the body's error wins).
 */
export async function withOpenTransaction<T>(
  setup: (tx: Prisma.TransactionClient) => Promise<void>,
  body: (controls: HolderControls) => Promise<T>,
): Promise<T> {
  let settle!: (mode: "commit" | "rollback") => void;
  const gate = new Promise<"commit" | "rollback">((resolve) => {
    settle = resolve;
  });
  let ready!: () => void;
  const readyPromise = new Promise<void>((resolve) => {
    ready = resolve;
  });

  const done = prisma
    .$transaction(
      async (tx) => {
        await setup(tx);
        ready();
        const mode = await gate;
        if (mode === "rollback") throw new RollbackRequested();
      },
      { timeout: 30_000, maxWait: 10_000 },
    )
    .catch((error: unknown) => {
      if (error instanceof RollbackRequested || (error instanceof Error && error.name === "RollbackRequested")) return;
      throw error;
    });

  let released = false;
  const controls: HolderControls = {
    release(mode = "commit") {
      if (released) return;
      released = true;
      settle(mode);
    },
  };

  let outcome: { ok: true; value: T } | { ok: false; error: unknown };
  try {
    // If the holder fails before it is ready, `done` rejects and ends the wait at once.
    await withDeadline(
      Promise.race([readyPromise, done.then(() => Promise.reject(new Error("holder ended before it was ready")))]),
      10_000,
      "holder transaction becomes ready",
    );
    outcome = { ok: true, value: await body(controls) };
  } catch (error) {
    outcome = { ok: false, error };
  }

  controls.release("commit"); // a no-op if the body already released it
  const holderError = await done.then(
    () => null,
    (error: unknown) => error,
  );
  if (!outcome.ok) throw outcome.error;
  if (holderError) throw holderError;
  return outcome.value;
}

/** A holder that takes the section row lock (as every registration change does) and then runs `inside`. */
export function withLockHolder<T>(
  sectionId: string,
  inside: (tx: Prisma.TransactionClient) => Promise<void>,
  body: (controls: HolderControls) => Promise<T>,
): Promise<T> {
  return withOpenTransaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "section" WHERE "id" = ${sectionId} FOR UPDATE`;
    await inside(tx);
  }, body);
}
