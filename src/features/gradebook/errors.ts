import type { RegistrationErrorCode } from "@/features/registration/errors";

/** The codes of the attendance and score pages. The general ones are the application's own, so their messages exist already. */
export type GradebookErrorCode =
  | Extract<RegistrationErrorCode, "UNAUTHENTICATED" | "FORBIDDEN" | "VALIDATION" | "NOT_FOUND" | "BUSY" | "UNKNOWN">
  /** This site's database has no tables for attendance and scores yet: the migration has not been run. Only the reading functions say so. */
  | "NOT_READY"
  /** The date of a new class session is outside the term, or in the future. */
  | "SESSION_DATE"
  /** The day already has as many class sessions as one day may have. */
  | "SESSION_DAY_FULL"
  /** A student in the request is not registered in this section (any more). */
  | "STUDENT_NOT_IN_SECTION"
  /** A score is above the weight of its part, or the section does not use that part. */
  | "SCORE_TOO_HIGH"
  /** The weights do not add up to 100. */
  | "WEIGHTS_SUM"
  /** A weight is below a score that is saved already. */
  | "WEIGHT_BELOW_SCORE";

export class GradebookError extends Error {
  constructor(public readonly code: GradebookErrorCode) {
    super(code);
    this.name = "GradebookError";
  }
}

export type GradebookActionResult<T> = { ok: true; data: T } | { ok: false; error: { code: GradebookErrorCode } };
