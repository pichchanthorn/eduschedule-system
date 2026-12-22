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
  /** Giving a published section its first schedule would put a registered student in two places at once. */
  | "STUDENT_SCHEDULE_CONFLICT"
  /** A classroom with this name already exists in this building. */
  | "CLASSROOM_TAKEN"
  /** The change would put two classes in one classroom at the same time. */
  | "CLASSROOM_CONFLICT"
  /** This instructor is already in the list: the same email address, or the same name and nothing to tell the two apart. */
  | "INSTRUCTOR_TAKEN"
  /** The change would give one instructor two classes at the same time. */
  | "INSTRUCTOR_CONFLICT"
  /** This instructor already has an account. */
  | "INSTRUCTOR_HAS_ACCOUNT"
  /** An account needs an email address to sign in with, and this instructor has none. */
  | "INSTRUCTOR_EMAIL_REQUIRED"
  /** Another account (a student, an administrator or another instructor) already signs in with this email address. */
  | "ACCOUNT_EMAIL_TAKEN"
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

/** What the administrator is told when a first schedule clashes: how many registered students it affects, and one example. */
export interface SectionScheduleClash {
  /** How many of the section's registered students would have two classes at once. */
  studentCount: number;
  /** One of them (the first by name), and the class they already have at that time. */
  studentName: string;
  courseCode: string;
  courseTitleEn: string;
  courseTitleKm: string | null;
  sectionCode: string;
  day: number;
  startTime: string;
  endTime: string;
}

/** The class that is already there at that time. */
export interface ClashingClass {
  courseCode: string;
  courseTitleEn: string;
  courseTitleKm: string | null;
  sectionCode: string;
  termCode: string;
  day: number;
  startTime: string;
  endTime: string;
}

/** What the administrator is told when a classroom is not free: which one, and the class that already has it. */
export interface ClassroomClash extends ClashingClass {
  classroomName: string;
  classroomBuilding: string | null;
}

/** What the administrator is told when an instructor is not free: who, and the class they already teach. */
export interface InstructorClash extends ClashingClass {
  instructorName: string;
}

/** What an error may say besides its code. All of it is safe to show to an administrator. */
export interface CatalogErrorDetails {
  fieldErrors?: Record<string, string>;
  clash?: SectionScheduleClash;
  classroomClash?: ClassroomClash;
  instructorClash?: InstructorClash;
}

export class CatalogError extends Error {
  public readonly fieldErrors: Record<string, string> | undefined;
  public readonly clash: SectionScheduleClash | undefined;
  public readonly classroomClash: ClassroomClash | undefined;
  public readonly instructorClash: InstructorClash | undefined;

  constructor(
    public readonly code: CatalogErrorCode,
    options: CatalogErrorDetails = {},
  ) {
    super(code);
    this.name = "CatalogError";
    this.fieldErrors = options.fieldErrors;
    this.clash = options.clash;
    this.classroomClash = options.classroomClash;
    this.instructorClash = options.instructorClash;
  }
}

export type CatalogActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: CatalogErrorCode } & CatalogErrorDetails };
