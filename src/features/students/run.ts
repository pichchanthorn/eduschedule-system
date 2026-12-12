import "server-only";
import type { RegistrationErrorCode } from "@/features/registration/errors";
import { RegistrationError, type ScheduleConflictInfo } from "@/features/registration/errors";
import { getCurrentUser } from "@/server/session";
import { StudentError, type StudentErrorCode } from "./errors";

// The wrapper every student-management server action runs through. A server action can be called by a direct POST, so
// each one checks the session itself; the data functions then re-check the role in the database. The reply is always the
// same shape: the result, or a typed error code the screen translates (never a message, never a stack).

/** Every code a student-management action can answer with: this feature's and the registration engine's. */
export type ActionErrorCode = StudentErrorCode | RegistrationErrorCode;

export type ActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: ActionErrorCode; fieldErrors?: Record<string, string>; conflict?: ScheduleConflictInfo } };

function failure(code: ActionErrorCode, fieldErrors?: Record<string, string>, conflict?: ScheduleConflictInfo): ActionResult<never> {
  return { ok: false, error: { code, ...(fieldErrors ? { fieldErrors } : {}), ...(conflict ? { conflict } : {}) } };
}

function translate(label: string, error: unknown): ActionResult<never> {
  if (error instanceof RegistrationError) return failure(error.code, error.fieldErrors, error.conflict);
  if (error instanceof StudentError) return failure(error.code, error.fieldErrors);
  // Log only the error type: messages can contain submitted values.
  console.error(`${label} failed`, error instanceof Error ? error.name : "unknown");
  return failure("UNKNOWN");
}

/** An id sent by the client is untrusted: anything that is not a plain non-empty string cannot name anything. */
export function entityId(value: unknown): string {
  if (typeof value !== "string" || value === "" || value.length > 100) throw new StudentError("NOT_FOUND");
  return value;
}

/** For administrator actions. The admin must be signed in and have replaced any temporary password. */
export async function runAsAdmin<T>(label: string, work: (actorId: string) => Promise<T>): Promise<ActionResult<T>> {
  const user = await getCurrentUser();
  if (!user) return failure("UNAUTHENTICATED");
  if (user.role !== "ADMIN" || user.mustChangePassword) return failure("FORBIDDEN");
  try {
    return { ok: true, data: await work(user.id) };
  } catch (error) {
    return translate(label, error);
  }
}

/**
 * For actions on one's OWN account (a student or an administrator who has replaced any temporary password). The work receives
 * the signed-in user's id and nothing else: there is no way to name another account.
 */
export async function runAsSelf<T>(label: string, work: (userId: string) => Promise<T>): Promise<ActionResult<T>> {
  const user = await getCurrentUser();
  if (!user) return failure("UNAUTHENTICATED");
  if (user.mustChangePassword) return failure("FORBIDDEN");
  try {
    return { ok: true, data: await work(user.id) };
  } catch (error) {
    return translate(label, error);
  }
}

/** For student actions: a signed-in student who has replaced any temporary password. */
export async function runAsStudent<T>(label: string, work: (studentId: string) => Promise<T>): Promise<ActionResult<T>> {
  const user = await getCurrentUser();
  if (!user) return failure("UNAUTHENTICATED");
  if (user.role !== "STUDENT" || user.mustChangePassword) return failure("FORBIDDEN");
  try {
    return { ok: true, data: await work(user.id) };
  } catch (error) {
    return translate(label, error);
  }
}
