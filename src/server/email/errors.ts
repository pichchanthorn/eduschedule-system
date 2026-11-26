// The only things that may ever be stored or shown about why an email failed. Pure (no database, no framework).
//
// A provider's answer can contain anything: the address, the API key, a stack trace, an HTML error page. None of it is kept.
// An attempt's failure is ONE of these codes, nothing else. The same check is applied when a code is saved AND when one is
// read back, so even a damaged or hand-edited record can never put free text on a screen.

/** The codes this system itself produces. A failed HTTP request is reported separately, as HTTP_<status>. */
export const EMAIL_ERROR_CODES = [
  "EMAIL_NOT_CONFIGURED", // email is switched off
  "INVALID_PAYLOAD", // the stored description of the email cannot be read
  "INVALID_RECIPIENT", // the address is not one plain address
  "INTERRUPTED", // the attempt was cut short (a restart, a crash): its outcome is unknown
  "TIMEOUT", // the service did not answer in time: its outcome is unknown
  "NETWORK", // the connection failed: its outcome may be unknown
  "ERROR", // anything else
] as const;

const ALLOWED = new Set<string>(EMAIL_ERROR_CODES);
const HTTP_STATUS = /^HTTP_[1-5][0-9]{2}$/;

export function isSafeErrorCode(value: unknown): value is string {
  return typeof value === "string" && (ALLOWED.has(value) || HTTP_STATUS.test(value));
}

/** The code if it is one of the allowed ones; otherwise a plain "ERROR". The original text is dropped, never logged. */
export function safeErrorCode(value: unknown): string {
  return isSafeErrorCode(value) ? value : "ERROR";
}

/** Like safeErrorCode, for a value that may be absent (a delivery that has not failed has no error). */
export function safeErrorCodeOrNull(value: string | null | undefined): string | null {
  return value === null || value === undefined ? null : safeErrorCode(value);
}
