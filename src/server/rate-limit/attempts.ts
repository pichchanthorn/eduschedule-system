import type { RateLimitStore } from "./store";

export type OnSuccess = "reset" | "refund" | "keep";
export type Outcome = "success" | "failure" | "neutral";

export interface Bucket {
  key: string;
  max: number;
  windowSeconds: number;
  /** What happens to this bucket when the attempt SUCCEEDS. */
  onSuccess: OnSuccess;
}

export type GuardedResult<T> = { blocked: false; value: T } | { blocked: true; retryAfterSeconds: number };

/**
 * Runs `run` under one or more attempt buckets.
 *
 *  1. Every bucket counts this attempt BEFORE it runs, atomically. N parallel guesses therefore cannot
 *     all pass a "check then act" gap: only `max` of them get through.
 *  2. If any bucket is over its limit, `run` is NOT executed and the other buckets get their count back.
 *  3. Afterwards the outcome decides the bookkeeping:
 *       success -> each bucket is reset / refunded / kept (per its onSuccess)
 *       failure -> the count stays (this is the guess being limited)
 *       neutral -> everything is refunded (a malformed request or a server error is not a guess)
 */
export async function guardedAttempt<T>(
  store: RateLimitStore,
  buckets: Bucket[],
  run: () => Promise<T>,
  classify: (result: { value: T } | { error: unknown }) => Outcome | Promise<Outcome>,
): Promise<GuardedResult<T>> {
  if (buckets.length === 0) return { blocked: false, value: await run() };

  const hits = await Promise.all(buckets.map((b) => store.hit(b.key, b.windowSeconds)));
  const exceeded = buckets.map((b, i) => (hits[i]!.count > b.max ? i : -1)).filter((i) => i >= 0);

  if (exceeded.length > 0) {
    const exceededSet = new Set(exceeded);
    await settle(
      buckets.filter((_, i) => !exceededSet.has(i)),
      (b) => store.refund(b.key),
    );
    return { blocked: true, retryAfterSeconds: Math.max(...exceeded.map((i) => hits[i]!.retryAfterSeconds)) };
  }

  let value: T;
  try {
    value = await run();
  } catch (error) {
    await bookkeep(store, buckets, await classify({ error }));
    throw error;
  }
  await bookkeep(store, buckets, await classify({ value }));
  return { blocked: false, value };
}

async function bookkeep(store: RateLimitStore, buckets: Bucket[], outcome: Outcome): Promise<void> {
  if (outcome === "failure") return;
  if (outcome === "neutral") return settle(buckets, (b) => store.refund(b.key));
  await settle(buckets, (b) => {
    if (b.onSuccess === "reset") return store.reset(b.key);
    if (b.onSuccess === "refund") return store.refund(b.key);
    return Promise.resolve();
  });
}

/**
 * Bookkeeping after the attempt must never turn a finished request into an error, and a failed refund
 * errs on the safe side (the count stays high), so errors are logged and swallowed.
 */
async function settle(buckets: Bucket[], op: (b: Bucket) => Promise<void>): Promise<void> {
  const results = await Promise.allSettled(buckets.map(op));
  for (const r of results) {
    if (r.status === "rejected") {
      console.error("rate-limit bookkeeping failed", r.reason instanceof Error ? r.reason.name : "unknown");
    }
  }
}
