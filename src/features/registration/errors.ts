/**
 * Typed, translatable error codes for course registration, and the classifier that turns a low-level
 * database or transaction failure into one of them. Kept separate from the catalog and sign-in error
 * codes so no feature can accidentally return another feature's codes.
 *
 * This module is pure (no database, no framework) so it can be unit-tested without a database.
 */

export type RegistrationErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "VALIDATION"
  | "NOT_FOUND"
  // The refusals of the registration rules (src/domain/registration.ts).
  | "SECTION_NOT_OPEN"
  | "REGISTRATION_NOT_OPEN_YET"
  | "REGISTRATION_CLOSED"
  | "ALREADY_REGISTERED"
  | "SAME_COURSE_REGISTERED"
  | "SECTION_FULL"
  | "REGISTRATION_NOT_ACTIVE"
  | "CANCELLATION_CLOSED"
  /** The student's account is suspended: no new registration, no section change. */
  | "STUDENT_SUSPENDED"
  /** A section change to the very section the student is already in. */
  | "SAME_SECTION"
  /** The section meets at a time that overlaps another section the student is registered for in the same term. */
  | "SCHEDULE_CONFLICT"
  /** Retryable contention: a lock wait or a transaction start timed out. Nothing was written. */
  | "BUSY"
  | "UNKNOWN";

/**
 * What a SCHEDULE_CONFLICT says: the section the student ALREADY holds that the new one overlaps, and when it meets. Plain
 * facts only (a course, a section code, a weekday and a time range), so it is safe to show to the student or an administrator.
 */
export interface ScheduleConflictInfo {
  courseCode: string;
  courseTitleEn: string;
  courseTitleKm: string | null;
  sectionCode: string;
  /** 1 = Monday ... 7 = Sunday. */
  day: number;
  /** "HH:MM". */
  startTime: string;
  endTime: string;
}

export class RegistrationError extends Error {
  public readonly fieldErrors: Record<string, string> | undefined;
  public readonly conflict: ScheduleConflictInfo | undefined;

  constructor(
    public readonly code: RegistrationErrorCode,
    options: { fieldErrors?: Record<string, string>; conflict?: ScheduleConflictInfo } = {},
  ) {
    super(code);
    this.name = "RegistrationError";
    this.fieldErrors = options.fieldErrors;
    this.conflict = options.conflict;
  }
}

export type RegistrationActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: RegistrationErrorCode; fieldErrors?: Record<string, string>; conflict?: ScheduleConflictInfo } };

// --- Classifying persistence failures ---------------------------------------------------------------

/** The two hand-written partial unique indexes from the course_registration migration. */
export const ACTIVE_SECTION_INDEX = "registration_active_student_section_key";
export const ACTIVE_COURSE_TERM_INDEX = "registration_active_student_course_term_key";

export type PersistenceFailure =
  /** PostgreSQL 55P03: a lock wait exceeded lock_timeout. Retryable, nothing was written. */
  | "LOCK_TIMEOUT"
  /** Prisma P2028: no pooled connection became free within maxWait. The transaction never started. */
  | "TX_ACQUISITION_TIMEOUT"
  /** Prisma P2028: the transaction ran longer than its timeout and was rolled back. */
  | "TX_EXPIRED"
  /** Any other Prisma P2028: closed or unknown transaction. A lifecycle bug, not contention. */
  | "TX_CLOSED"
  /** PostgreSQL 40P01 / 40001 (Prisma P2034): deadlock or serialization failure. Not expected by design. */
  | "DEADLOCK"
  /** Unique violation on registration_active_student_section_key. */
  | "UNIQUE_SECTION"
  /** Unique violation on registration_active_student_course_term_key. */
  | "UNIQUE_COURSE_TERM"
  | "OTHER";

type Bag = Record<string, unknown>;

function asBag(value: unknown): Bag | null {
  return typeof value === "object" && value !== null ? (value as Bag) : null;
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

/** The pieces of a Prisma error that this module reads. Everything is optional: the input is `unknown`. */
function read(error: unknown) {
  const bag = asBag(error);
  const meta = asBag(bag?.meta);
  // meta.driverAdapterError is the adapter's DriverAdapterError; its `cause` holds the mapped details.
  const cause = asBag(asBag(meta?.driverAdapterError)?.cause);
  const constraint = asBag(cause?.constraint);
  const target = meta?.target;
  return {
    code: asString(bag?.code),
    message: asString(bag?.message) ?? "",
    originalCode: asString(cause?.originalCode) ?? asString(cause?.code),
    originalMessage: asString(cause?.originalMessage) ?? "",
    constraintIndex: asString(constraint?.index),
    constraintFields: Array.isArray(constraint?.fields) ? (constraint.fields as unknown[]).map(String) : [],
    target: Array.isArray(target) ? target.map(String) : asString(target) !== undefined ? [String(target)] : [],
  };
}

const sameFields = (found: string[], wanted: string[]) =>
  found.length === wanted.length && wanted.every((field) => found.includes(field));

/**
 * Decides what kind of failure a thrown value is. Structural on purpose (it reads `code`, `message` and
 * `meta`, not a class name), so it works however Prisma wrapped the error. The shapes it expects:
 *  - lock timeout: code P2010 (raw statement) or P2039 (ORM statement), with
 *    meta.driverAdapterError.cause.originalCode === "55P03" and "Code: `55P03`" in the message;
 *  - transaction start timeout: P2028, "Unable to start a transaction in the given time";
 *  - transaction execution timeout: P2028, "... cannot be executed on an expired transaction ...";
 *  - deadlock: P2034, or originalCode 40P01 / 40001;
 *  - unique violation: P2002 (ORM) with the index name in meta.driverAdapterError.cause.constraint.index,
 *    or P2010 (raw) with the index name in the message.
 */
export function classifyPersistenceError(error: unknown): PersistenceFailure {
  const e = read(error);
  const text = `${e.message}\n${e.originalMessage}`;

  if (e.code === "P2028") {
    if (text.includes("Unable to start a transaction in the given time")) return "TX_ACQUISITION_TIMEOUT";
    if (text.includes("expired transaction")) return "TX_EXPIRED";
    return "TX_CLOSED";
  }

  if (e.code === "P2034" || e.originalCode === "40P01" || e.originalCode === "40001") return "DEADLOCK";

  if (e.originalCode === "55P03" || text.includes("Code: `55P03`") || text.includes("canceling statement due to lock timeout")) {
    return "LOCK_TIMEOUT";
  }

  const isUnique =
    e.code === "P2002" ||
    e.originalCode === "23505" ||
    text.includes("duplicate key value violates unique constraint") ||
    text.includes("Unique constraint failed");
  if (isUnique) {
    const haystack = [e.constraintIndex ?? "", ...e.target, text].join("\n");
    if (haystack.includes(ACTIVE_COURSE_TERM_INDEX)) return "UNIQUE_COURSE_TERM";
    if (haystack.includes(ACTIVE_SECTION_INDEX)) return "UNIQUE_SECTION";
    // Without an index name, fall back to the columns the violation reports.
    const fields = e.constraintFields.length > 0 ? e.constraintFields : e.target;
    if (sameFields(fields, ["student_id", "course_id", "term_id"])) return "UNIQUE_COURSE_TERM";
    if (sameFields(fields, ["student_id", "section_id"])) return "UNIQUE_SECTION";
  }

  return "OTHER";
}

/**
 * The domain error to show for a failure, or null when the failure is not one the user should be told
 * about (it is rethrown, logged by type only, and shown as UNKNOWN).
 *
 * An execution timeout (TX_EXPIRED) is deliberately NOT BUSY: the work itself ran too long, which points
 * to overload or a bug rather than ordinary contention, and "try again" would hide that.
 */
export function toRegistrationErrorCode(failure: PersistenceFailure): RegistrationErrorCode | null {
  switch (failure) {
    case "LOCK_TIMEOUT":
    case "TX_ACQUISITION_TIMEOUT":
    case "DEADLOCK":
      return "BUSY";
    case "UNIQUE_SECTION":
      return "ALREADY_REGISTERED";
    case "UNIQUE_COURSE_TERM":
      return "SAME_COURSE_REGISTERED";
    case "TX_EXPIRED":
    case "TX_CLOSED":
    case "OTHER":
      return null;
  }
}
