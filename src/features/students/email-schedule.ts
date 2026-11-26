// When an email (the suspension notice or the password-reset notice) is tried again. Pure, so the timing rules are tested without a database or a clock.

/** The automatic attempts: the first is made at once, then one after 1 minute, then one after 5 minutes. */
export const AUTOMATIC_ATTEMPTS = 3;
/** The wait after a failed automatic attempt, by the number of that attempt (1 and 2). */
export const RETRY_DELAYS_MS: Record<number, number> = { 1: 60_000, 2: 5 * 60_000 };
/** After the automatic attempts are used up, an administrator may retry; two manual tries must be this far apart. */
export const MANUAL_COOLDOWN_MS = 60_000;
/** An attempt that has been "sending" this long is taken to have been interrupted (for example by a restart). */
export const STALE_SENDING_MS = 10 * 60_000;

export type EmailStatusName = "PENDING" | "SENDING" | "RETRYING" | "SENT" | "FAILED";

/**
 * Failures whose outcome is UNKNOWN: the provider may well have accepted the message, and only our record of it was lost
 * (the attempt was cut short, the service did not answer in time, the connection dropped). Sending again with the SAME
 * idempotency key is safe for these, because a provider that already has the message answers with its first result instead
 * of sending a second email. A failure with a definite answer (HTTP_422, HTTP_500...) is not in this list.
 */
export const UNKNOWN_OUTCOME_ERRORS: ReadonlySet<string> = new Set(["INTERRUPTED", "TIMEOUT", "NETWORK"]);

/**
 * The idempotency key of an attempt. Normally one key per attempt (`<delivery>-<attempt>`). When the attempts just before
 * this one ended with an unknown outcome, this attempt reuses the key of the FIRST of them, so the provider can recognise a
 * message it already accepted. The key always starts with the delivery's own id, so two deliveries never share one.
 */
export function idempotencyKeyFor(deliveryId: string, attemptNo: number, earlier: readonly { attemptNo: number; error: string | null }[]): string {
  const errorOf = new Map(earlier.map((a) => [a.attemptNo, a.error]));
  let keyNo = attemptNo;
  while (keyNo > 1) {
    const previous = errorOf.get(keyNo - 1);
    if (previous && UNKNOWN_OUTCOME_ERRORS.has(previous)) keyNo -= 1;
    else break;
  }
  return `${deliveryId}-${keyNo}`;
}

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
