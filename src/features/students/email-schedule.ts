// When the suspension email is tried again. Pure, so the timing rules are tested without a database or a clock.

/** The automatic attempts: the first is made at once, then one after 1 minute, then one after 5 minutes. */
export const AUTOMATIC_ATTEMPTS = 3;
/** The wait after a failed automatic attempt, by the number of that attempt (1 and 2). */
export const RETRY_DELAYS_MS: Record<number, number> = { 1: 60_000, 2: 5 * 60_000 };
/** After the automatic attempts are used up, an administrator may retry; two manual tries must be this far apart. */
export const MANUAL_COOLDOWN_MS = 60_000;
/** An attempt that has been "sending" this long is taken to have been interrupted (for example by a restart). */
export const STALE_SENDING_MS = 10 * 60_000;

export type EmailStatusName = "PENDING" | "SENDING" | "RETRYING" | "SENT" | "FAILED";

/** What happens after a FAILED attempt: when the next automatic try is due, or none (the status becomes FAILED). */
export function nextAfterFailure(attemptNo: number, manual: boolean, at: Date): { status: "RETRYING" | "FAILED"; nextAttemptAt: Date | null } {
  if (manual) return { status: "FAILED", nextAttemptAt: null };
  const delay = RETRY_DELAYS_MS[attemptNo];
  if (attemptNo < AUTOMATIC_ATTEMPTS && delay !== undefined) return { status: "RETRYING", nextAttemptAt: new Date(at.getTime() + delay) };
  return { status: "FAILED", nextAttemptAt: null };
}

/** When an administrator may retry a FAILED email: right away if it was never tried, otherwise after the cooldown. */
export function manualRetryAvailableAt(lastAttemptAt: Date | null): Date | null {
  return lastAttemptAt ? new Date(lastAttemptAt.getTime() + MANUAL_COOLDOWN_MS) : null;
}
