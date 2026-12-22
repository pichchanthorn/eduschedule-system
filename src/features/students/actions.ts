"use server";

import { after } from "next/server";
import { adminCancelRegistration, adminChangeSection, adminRegisterStudent } from "@/features/registration/admin";
import { reactivateStudent, resetStudentPassword, suspendStudent, type PasswordResetResult } from "./account";
import { createDepartment, renameDepartment, setDepartmentActive, type DepartmentDto } from "./departments";
import { attemptDelivery, retryEmailDelivery, type AttemptOutcome } from "./email-delivery";
import { removeOwnPhoto, removeStudentPhoto } from "./photos";
import { entityId, runAsAdmin, runAsSelf, runAsStudent, type ActionResult } from "./run";
import { createStudent, updateOwnContact, updateStudent, type CreatedStudent, type StudentProfileDto } from "./students";

// The server actions of student management. Each one is a thin shell: the session check and the typed reply come from
// runAsAdmin, and everything that matters (authorization in the database, validation, the rules) is in the data functions.

/** The first attempt at a queued email, made after the reply has been sent. Logs only the error's type, never a message. */
function sendFirstAttemptAfterReply(deliveryId: string, failureLabel: string): void {
  after(async () => {
    try {
      await attemptDelivery(deliveryId);
    } catch (error) {
      console.error(failureLabel, error instanceof Error ? error.name : "unknown");
    }
  });
}

/** Creates a student. The temporary password in the reply is shown once and is not kept anywhere on the server. */
export async function createStudentAction(input: unknown): Promise<ActionResult<CreatedStudent>> {
  return runAsAdmin("createStudentAction", (actorId) => createStudent(actorId, input));
}

export async function updateStudentAction(studentId: unknown, input: unknown): Promise<ActionResult<StudentProfileDto>> {
  return runAsAdmin("updateStudentAction", (actorId) => updateStudent(actorId, entityId(studentId), input));
}

/**
 * Resets a student's password. The notice email is queued with the reset and sent AFTER the reply (the first attempt), like the
 * suspension email: a slow or failing email service can never delay or undo the reset. Only the temporary password and the
 * session count go back to the browser; the email's id stays on the server, and the email holds no password.
 */
export async function resetPasswordAction(studentId: unknown): Promise<ActionResult<PasswordResetResult>> {
  const result = await runAsAdmin("resetPasswordAction", (actorId) => resetStudentPassword(actorId, entityId(studentId)));
  if (!result.ok) return result;
  const { emailDeliveryId, temporaryPassword, sessionsRevoked } = result.data;
  sendFirstAttemptAfterReply(emailDeliveryId, "first password-reset email attempt failed");
  return { ok: true, data: { temporaryPassword, sessionsRevoked } };
}

/**
 * Suspends a student. The email is queued with the suspension and sent AFTER the reply (the first attempt), so a slow or
 * failing email service can never delay or undo the suspension. Retries are made by the scheduler.
 */
export async function suspendStudentAction(studentId: unknown, input: unknown): Promise<ActionResult<{ suspendedAt: string }>> {
  const result = await runAsAdmin("suspendStudentAction", (actorId) => suspendStudent(actorId, entityId(studentId), input));
  if (!result.ok) return result;
  const { emailDeliveryId, suspendedAt } = result.data;
  sendFirstAttemptAfterReply(emailDeliveryId, "first suspension email attempt failed");
  return { ok: true, data: { suspendedAt } };
}

export async function reactivateStudentAction(studentId: unknown, input: unknown): Promise<ActionResult<{ reactivatedAt: string }>> {
  return runAsAdmin("reactivateStudentAction", (actorId) => reactivateStudent(actorId, entityId(studentId), input));
}

export async function retryEmailAction(deliveryId: unknown): Promise<ActionResult<{ outcome: AttemptOutcome }>> {
  return runAsAdmin("retryEmailAction", async (actorId) => ({ outcome: await retryEmailDelivery(actorId, entityId(deliveryId)) }));
}

export async function removePhotoAction(studentId: unknown): Promise<ActionResult<{ removed: true }>> {
  return runAsAdmin("removePhotoAction", async (actorId) => {
    await removeStudentPhoto(actorId, entityId(studentId));
    return { removed: true as const };
  });
}

/** A signed-in student or administrator removes their own photo. The account is the session's; no id is accepted. */
export async function removeOwnPhotoAction(): Promise<ActionResult<{ removed: true }>> {
  return runAsSelf("removeOwnPhotoAction", async (userId) => {
    await removeOwnPhoto(userId);
    return { removed: true as const };
  });
}

// --- Departments ----------------------------------------------------------------------------------------------

export async function createDepartmentAction(input: unknown): Promise<ActionResult<DepartmentDto>> {
  return runAsAdmin("createDepartmentAction", (actorId) => createDepartment(actorId, input));
}

export async function renameDepartmentAction(id: unknown, input: unknown): Promise<ActionResult<DepartmentDto>> {
  return runAsAdmin("renameDepartmentAction", (actorId) => renameDepartment(actorId, entityId(id), input));
}

export async function setDepartmentActiveAction(id: unknown, active: unknown): Promise<ActionResult<DepartmentDto>> {
  return runAsAdmin("setDepartmentActiveAction", (actorId) => setDepartmentActive(actorId, entityId(id), active === true));
}

// --- A student's registrations --------------------------------------------------------------------------------

export async function addRegistrationAction(studentId: unknown, sectionId: unknown): Promise<ActionResult<{ id: string }>> {
  return runAsAdmin("addRegistrationAction", async (actorId) => {
    const created = await adminRegisterStudent(actorId, { studentId, sectionId });
    return { id: created.id };
  });
}

export async function cancelRegistrationAction(registrationId: unknown): Promise<ActionResult<{ id: string }>> {
  return runAsAdmin("cancelRegistrationAction", async (actorId) => {
    const cancelled = await adminCancelRegistration(actorId, registrationId);
    return { id: cancelled.id };
  });
}

export async function changeSectionAction(registrationId: unknown, input: unknown): Promise<ActionResult<{ id: string }>> {
  return runAsAdmin("changeSectionAction", async (actorId) => {
    const moved = await adminChangeSection(actorId, registrationId, input);
    return { id: moved.id };
  });
}

/** A signed-in student saves their own phone number and address. */
export async function updateOwnContactAction(input: unknown): Promise<ActionResult<{ phone: string | null; address: string | null }>> {
  return runAsStudent("updateOwnContactAction", (studentId) => updateOwnContact(studentId, input));
}
