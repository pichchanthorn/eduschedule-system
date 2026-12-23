"use server";

import { getCurrentUser } from "@/server/session";
import { adminCancelRegistration, adminRegisterStudent, findStudents, type AdminRegistrationDto, type StudentSummaryDto } from "./admin";
import { RegistrationError, type RegistrationActionResult } from "./errors";
import { cancelMyRegistration, checkRegistration, registerForSection, type RegistrationDto } from "./registrations";

/**
 * Shared wrapper for every registration action. A server action is a public POST endpoint, so each one
 * checks the session itself; the data functions then re-check the account against the database (a STUDENT
 * for the student actions, an ADMIN for the admin actions), so the role is never taken from the client.
 *
 * What the wrapper guarantees:
 *  - Signed out: UNAUTHENTICATED, whatever the input, so an anonymous caller learns nothing else.
 *  - A user who still has a temporary password: FORBIDDEN.
 *  - The data function receives exactly (the signed-in user's id, the client's input). Nothing else is
 *    forwarded: not a clock, not a lock or transaction timeout, not an actor, role, source or registrar.
 *  - A RegistrationError becomes { code, fieldErrors? }, where every value is a translation key.
 *  - Any other failure is logged by its error TYPE only (messages can contain submitted values, SQL or
 *    connection details) and the caller sees UNKNOWN.
 *
 * (Not exported: a "use server" file may only export server actions.)
 */
async function run<T>(
  label: string,
  work: (actorId: string) => Promise<T>,
): Promise<RegistrationActionResult<T>> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: { code: "UNAUTHENTICATED" } };
  if (user.mustChangePassword) return { ok: false, error: { code: "FORBIDDEN" } };

  try {
    return { ok: true, data: await work(user.id) };
  } catch (error) {
    if (error instanceof RegistrationError) {
      return {
        ok: false,
        error: { code: error.code, ...(error.fieldErrors ? { fieldErrors: error.fieldErrors } : {}), ...(error.conflict ? { conflict: error.conflict } : {}) },
      };
    }
    console.error(`${label} failed`, error instanceof Error ? error.name : "unknown");
    return { ok: false, error: { code: "UNKNOWN" } };
  }
}

// --- Student actions -------------------------------------------------------------------------------------

/**
 * Student: register the signed-in student for a section. The client sends only the section id, as
 * `{ sectionId }`. Who registers always comes from the session.
 */
export async function registerForSectionAction(input: unknown): Promise<RegistrationActionResult<RegistrationDto>> {
  return run("registerForSectionAction", (actorId) => registerForSection(actorId, input));
}

/**
 * Student: would registering for this section work right now? Writes nothing. It takes the same input as registerForSectionAction and
 * refuses with the same codes, so the student sees a clash before confirming; registering checks everything again.
 */
export async function checkRegistrationAction(input: unknown): Promise<RegistrationActionResult<{ sectionId: string }>> {
  return run("checkRegistrationAction", (actorId) => checkRegistration(actorId, input));
}

/** Student: cancel one of the signed-in student's own registrations, until the registration window closes. */
export async function cancelMyRegistrationAction(registrationId: unknown): Promise<RegistrationActionResult<RegistrationDto>> {
  return run("cancelMyRegistrationAction", (actorId) => cancelMyRegistration(actorId, registrationId));
}

// --- Administrator actions -------------------------------------------------------------------------------

/**
 * Admin: register a student into a section, as `{ studentId, sectionId }`. The window is not checked, but
 * capacity, the section status and both duplicate rules are. The administrator is recorded as the registrar.
 */
export async function adminRegisterStudentAction(input: unknown): Promise<RegistrationActionResult<AdminRegistrationDto>> {
  return run("adminRegisterStudentAction", (actorId) => adminRegisterStudent(actorId, input));
}

/** Admin: cancel a registration at any time. The registration is kept as history. */
export async function adminCancelRegistrationAction(registrationId: unknown): Promise<RegistrationActionResult<AdminRegistrationDto>> {
  return run("adminCancelRegistrationAction", (actorId) => adminCancelRegistration(actorId, registrationId));
}

/**
 * Admin: find students to register, by exact email (any letter case) or exact BBU student ID. No partial
 * matching; at most 5 students.
 */
export async function findStudentsAction(query: unknown): Promise<RegistrationActionResult<StudentSummaryDto[]>> {
  return run("findStudentsAction", (actorId) => findStudents(actorId, query));
}
