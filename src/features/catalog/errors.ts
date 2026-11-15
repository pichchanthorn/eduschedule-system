import type { RegistrationErrorCode } from "@/features/registration/errors";

/**
 * Typed, translatable error codes for catalog management. Every code has a message under the
 * "errors" namespace in messages/{km,en}.json. Kept separate from the sign-in error codes so
 * neither feature can accidentally return the other's codes.
 */
export type CatalogErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "VALIDATION"
  | "COURSE_CODE_TAKEN"
  | "TERM_CODE_TAKEN"
  | "SECTION_CODE_TAKEN"
  | "INVALID_TRANSITION"
  | "PUBLISHED_LOCKED"
  | "SECTION_CANCELLED"
  /** Lowering a published section's capacity below the number of its ACTIVE registrations. */
  | "CAPACITY_BELOW_ENROLLMENT"
  /** Retryable contention: waiting for the section lock timed out. Nothing was written. */
  | "BUSY"
  | "NOT_FOUND"
  /**
   * An uploaded poster cannot be attached: it does not exist, belongs to another admin, is already used by another
   * course, or has expired (unclaimed for more than 24 hours). One code for every reason, so nothing is revealed.
   */
  | "POSTER_UPLOAD_NOT_FOUND"
  | "UNKNOWN";

/**
 * The catalog code for an error raised by the section lock (which speaks in registration codes).
 * Only a missing section and a lock timeout can come out of the lock itself; anything else is not
 * something a catalog screen can explain, so it is UNKNOWN.
 */
export function catalogCodeFor(code: RegistrationErrorCode): CatalogErrorCode {
  switch (code) {
    case "NOT_FOUND":
      return "NOT_FOUND";
    case "BUSY":
      return "BUSY";
    default:
      return "UNKNOWN";
  }
}

export class CatalogError extends Error {
  public readonly fieldErrors: Record<string, string> | undefined;

  constructor(
    public readonly code: CatalogErrorCode,
    options: { fieldErrors?: Record<string, string> } = {},
  ) {
    super(code);
    this.name = "CatalogError";
    this.fieldErrors = options.fieldErrors;
  }
}

export type CatalogActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: CatalogErrorCode; fieldErrors?: Record<string, string> } };
