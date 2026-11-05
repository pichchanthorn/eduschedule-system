/** Typed, translatable error codes. The UI maps each code to a Khmer/English message. */
export type AuthErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "VALIDATION"
  | "EMAIL_TAKEN"
  | "STUDENT_ID_TAKEN"
  | "INVALID_STUDENT_ID"
  | "WRONG_CURRENT_PASSWORD"
  | "TOO_MANY_REQUESTS"
  | "UNKNOWN";

export class AuthFlowError extends Error {
  constructor(
    public readonly code: AuthErrorCode,
    message?: string,
  ) {
    super(message ?? code);
    this.name = "AuthFlowError";
  }
}

export type ActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: AuthErrorCode; fieldErrors?: Record<string, string> } };
