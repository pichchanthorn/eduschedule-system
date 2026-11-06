/**
 * Course-registration rules. Pure TypeScript: no database, no framework, no clock of its own.
 *
 * Every rule here follows docs/registration-decisions.md (the Project Owner's approved decisions).
 * Time is never read from the system: each function that depends on "now" takes it as an argument, so
 * a test, or a caller that has already fixed one moment for a whole request, decides what "now" is.
 * Every function is total and fails closed: a value that cannot be understood (an invalid date, a
 * fractional count) means "not allowed" or "no seats", never "allowed".
 *
 * These functions decide; they do not write. The data layer applies them inside a locked transaction,
 * and the database constraints remain the backstop for duplicates.
 */
import type { Role, StudentType } from "./account";
import type { SectionStatus } from "./catalog";

// --- Clock ---------------------------------------------------------------------------------------

/** Where "now" comes from. Production passes {@link systemClock}; tests pass a fixed moment. */
export type Clock = () => Date;

export const systemClock: Clock = () => new Date();

// --- Registration window -------------------------------------------------------------------------

export type RegistrationWindowState = "NOT_OPEN_YET" | "OPEN" | "CLOSED";

/** A term's registration window, as instants. (Terms store these in UTC and show them in Cambodia time.) */
export interface RegistrationWindow {
  opensAt: Date;
  closesAt: Date;
}

function isValidInstant(value: Date): boolean {
  return value instanceof Date && !Number.isNaN(value.getTime());
}

/**
 * Where "now" falls relative to the window:
 *   now <  opensAt                  -> NOT_OPEN_YET
 *   opensAt <= now < closesAt       -> OPEN        (opens inclusive, closes exclusive)
 *   closesAt <= now                 -> CLOSED
 * Comparisons use exact instants (milliseconds), so a time zone cannot move a boundary. Any invalid
 * date makes the window CLOSED, so a bad value can never open registration.
 */
export function registrationWindowState(window: RegistrationWindow, now: Date): RegistrationWindowState {
  if (!isValidInstant(window.opensAt) || !isValidInstant(window.closesAt) || !isValidInstant(now)) return "CLOSED";
  if (now.getTime() < window.opensAt.getTime()) return "NOT_OPEN_YET";
  if (now.getTime() < window.closesAt.getTime()) return "OPEN";
  return "CLOSED";
}

export function isRegistrationOpen(window: RegistrationWindow, now: Date): boolean {
  return registrationWindowState(window, now) === "OPEN";
}

// --- Who may register ----------------------------------------------------------------------------

/** The facts about an account that registration rules look at. */
export interface RegistrantFacts {
  role: Role;
  /**
   * Accepted so a caller can pass a whole account, but never consulted: BBU and external students follow
   * the same rules, and an unverified email address does not matter for this demo (decision Q8).
   */
  studentType?: StudentType | null;
  /** True for an account that still has to replace its temporary password. */
  mustChangePassword: boolean;
}

export type EligibilityRefusal = "NOT_A_STUDENT" | "PASSWORD_CHANGE_REQUIRED";

export type Eligibility = { eligible: true } | { eligible: false; reason: EligibilityRefusal };

/**
 * Whether this account may register ITSELF. It must be a student, and must already have replaced any
 * temporary password (the same condition under which an admin may use admin tools).
 */
export function selfRegistrationEligibility(account: RegistrantFacts): Eligibility {
  if (account.role !== "STUDENT") return { eligible: false, reason: "NOT_A_STUDENT" };
  if (account.mustChangePassword) return { eligible: false, reason: "PASSWORD_CHANGE_REQUIRED" };
  return { eligible: true };
}

/**
 * Whether an administrator may register this account into a section. It must be a student. A pending
 * temporary password does not matter: admins provision BBU students with one, and registering a student
 * who has not signed in yet is the normal admin-assisted case.
 */
export function adminRegistrationTargetEligibility(account: Pick<RegistrantFacts, "role">): Eligibility {
  if (account.role !== "STUDENT") return { eligible: false, reason: "NOT_A_STUDENT" };
  return { eligible: true };
}

// --- Registering ------------------------------------------------------------------------------------

export type RegistrationActor = "STUDENT" | "ADMIN";

export type RegistrationRefusal =
  | "SECTION_NOT_OPEN"
  | "REGISTRATION_NOT_OPEN_YET"
  | "REGISTRATION_CLOSED"
  | "ALREADY_REGISTERED"
  | "SAME_COURSE_REGISTERED"
  | "SECTION_FULL";

export type RegistrationDecision = { allowed: true } | { allowed: false; refusal: RegistrationRefusal };

export interface RegistrationAttempt {
  /** Who is registering. An admin skips the window check and nothing else. */
  by: RegistrationActor;
  sectionStatus: SectionStatus;
  window: RegistrationWindow;
  now: Date;
  capacity: number;
  /** Number of ACTIVE registrations in the section now. */
  activeInSection: number;
  /** The student already has an ACTIVE registration in this very section. */
  studentActiveInSection: boolean;
  /** The student already has an ACTIVE registration for this course in this term (any section). */
  studentActiveInCourseTerm: boolean;
}

/**
 * Applies the registration rules in this order and reports the FIRST one that fails:
 *   1. the section is PUBLISHED                         -> SECTION_NOT_OPEN
 *   2. the window is open (students only)               -> REGISTRATION_NOT_OPEN_YET / REGISTRATION_CLOSED
 *   3. no active registration in this section           -> ALREADY_REGISTERED
 *   4. no active registration for this course and term  -> SAME_COURSE_REGISTERED
 *   5. a seat is free                                   -> SECTION_FULL
 * An administrator is exempt from rule 2 only: never from the section status, the duplicate rules or
 * capacity (decision Q7). A duplicate is reported before "full", so a student who is already in a full
 * section hears that they are registered.
 * Who the account is (student, password state) is decided separately, by the eligibility functions.
 */
export function evaluateRegistration(attempt: RegistrationAttempt): RegistrationDecision {
  if (attempt.sectionStatus !== "PUBLISHED") return { allowed: false, refusal: "SECTION_NOT_OPEN" };

  if (attempt.by === "STUDENT") {
    const state = registrationWindowState(attempt.window, attempt.now);
    if (state === "NOT_OPEN_YET") return { allowed: false, refusal: "REGISTRATION_NOT_OPEN_YET" };
    if (state === "CLOSED") return { allowed: false, refusal: "REGISTRATION_CLOSED" };
  }

  if (attempt.studentActiveInSection) return { allowed: false, refusal: "ALREADY_REGISTERED" };
  if (attempt.studentActiveInCourseTerm) return { allowed: false, refusal: "SAME_COURSE_REGISTERED" };
  if (seatsRemaining(attempt.capacity, attempt.activeInSection) < 1) return { allowed: false, refusal: "SECTION_FULL" };

  return { allowed: true };
}

// --- Cancelling ------------------------------------------------------------------------------------

export type RegistrationStatus = "ACTIVE" | "CANCELLED";

/** Why a registration was cancelled. SECTION_CANCELLED is set by cancelling the section, not by a person. */
export type CancelReason = "STUDENT" | "ADMIN" | "SECTION_CANCELLED";

export type CancellationRefusal = "REGISTRATION_NOT_ACTIVE" | "CANCELLATION_CLOSED";

export type CancellationDecision = { allowed: true } | { allowed: false; refusal: CancellationRefusal };

export interface CancellationAttempt {
  by: RegistrationActor;
  status: RegistrationStatus;
  /** When the term's registration window closes. */
  closesAt: Date;
  now: Date;
}

/**
 * Only an ACTIVE registration can be cancelled (a cancelled one stays as history and cannot be cancelled
 * twice). A student may cancel while now < closesAt, the same exclusive boundary as registering, and that
 * includes before the window opens (an admin may have registered them early). After that, only an
 * administrator can cancel, at any time (decisions Q4 and Q7).
 */
export function evaluateCancellation(attempt: CancellationAttempt): CancellationDecision {
  if (attempt.status !== "ACTIVE") return { allowed: false, refusal: "REGISTRATION_NOT_ACTIVE" };
  if (attempt.by === "ADMIN") return { allowed: true };

  const stillBeforeClose =
    isValidInstant(attempt.closesAt) && isValidInstant(attempt.now) && attempt.now.getTime() < attempt.closesAt.getTime();
  return stillBeforeClose ? { allowed: true } : { allowed: false, refusal: "CANCELLATION_CLOSED" };
}

/** The reason recorded when a person cancels. (SECTION_CANCELLED is recorded by the section cancellation.) */
export function cancelReasonFor(by: RegistrationActor): Exclude<CancelReason, "SECTION_CANCELLED"> {
  return by === "ADMIN" ? "ADMIN" : "STUDENT";
}

// --- Seats and capacity ---------------------------------------------------------------------------

function isCount(value: number): boolean {
  return Number.isInteger(value) && value >= 0;
}

/**
 * Free seats: capacity minus active registrations, never below zero. If either number is not a whole,
 * non-negative count the answer is 0, so bad data cannot create a seat.
 */
export function seatsRemaining(capacity: number, activeCount: number): number {
  if (!isCount(capacity) || !isCount(activeCount)) return 0;
  return Math.max(0, capacity - activeCount);
}

export function isSectionFull(capacity: number, activeCount: number): boolean {
  return seatsRemaining(capacity, activeCount) === 0;
}

/**
 * Whether a section's capacity may be set to `newCapacity` while `activeCount` registrations are active.
 * Lowering it below the number of active registrations is refused (decision Q5); lowering it to exactly
 * that number is fine. Capacity is at least 1, as in the database constraint.
 */
export function isCapacityChangeAllowed(newCapacity: number, activeCount: number): boolean {
  return Number.isInteger(newCapacity) && newCapacity >= 1 && isCount(activeCount) && newCapacity >= activeCount;
}
