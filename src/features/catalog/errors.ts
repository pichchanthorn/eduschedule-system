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
  | "NOT_FOUND"
  | "UNKNOWN";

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
