/**
 * Typed, translatable error codes for student management. Every code has a message under the "errors" namespace
 * in messages/{km,en}.json. Kept separate from the catalog, registration and sign-in codes so no feature can
 * accidentally return another feature's codes.
 */
export type StudentErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "VALIDATION"
  | "NOT_FOUND"
  | "EMAIL_TAKEN"
  | "STUDENT_ID_TAKEN"
  | "INVALID_STUDENT_ID"
  | "DEPARTMENT_REQUIRED"
  | "DEPARTMENT_INACTIVE"
  | "DEPARTMENT_NAME_TAKEN"
  | "ALREADY_SUSPENDED"
  | "NOT_SUSPENDED"
  | "ACCOUNT_SUSPENDED"
  | "EMAIL_NOT_RETRYABLE"
  | "EMAIL_COOLDOWN"
  | "ANNOUNCEMENT_LOCKED"
  | "ANNOUNCEMENT_NOT_READY"
  | "BBU_EMAIL_OFF"
  | "BBU_EMAIL_NOT_SCHOOL"
  | "BBU_EMAIL_ALREADY_VERIFIED"
  | "BBU_EMAIL_USED"
  | "BBU_EMAIL_WAIT"
  | "BBU_EMAIL_LIMIT"
  | "BBU_EMAIL_NOT_SENT"
  | "BBU_CODE_WRONG"
  | "BBU_CODE_EXPIRED"
  | "BUSY"
  | "UNKNOWN";

export class StudentError extends Error {
  public readonly fieldErrors: Record<string, string> | undefined;

  constructor(
    public readonly code: StudentErrorCode,
    options: { fieldErrors?: Record<string, string> } = {},
  ) {
    super(code);
    this.name = "StudentError";
    this.fieldErrors = options.fieldErrors;
  }
}

export type StudentActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: StudentErrorCode; fieldErrors?: Record<string, string> } };
