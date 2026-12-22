"use server";

import { getCurrentUser } from "@/server/session";
import { createClassroom, updateClassroom, type ClassroomDto } from "./classrooms";
import { createCourse, updateCourse, type CourseDto } from "./courses";
import { CatalogError, type CatalogActionResult } from "./errors";
import { createInstructorAccount, resetInstructorPassword, setInstructorSignIn, type TemporaryPasswordDto } from "./instructor-accounts";
import { createInstructor, updateInstructor, type InstructorDto } from "./instructors";
import { deletePosterUpload } from "./poster-upload/posters";
import { cancelSection, createSection, publishSection, updateSection, type SectionDto } from "./sections";
import { createTerm, updateTerm, type TermDto } from "./terms";

/**
 * Shared wrapper for admin actions. Server actions can be called by a direct POST, so each one
 * checks the session itself; the data functions then re-check the ADMIN role in the database.
 * (Not exported: a "use server" file may only export server actions.)
 */
async function runAsAdmin<T>(
  label: string,
  work: (actorId: string) => Promise<T>,
): Promise<CatalogActionResult<T>> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: { code: "UNAUTHENTICATED" } };
  if (user.mustChangePassword) return { ok: false, error: { code: "FORBIDDEN" } };

  try {
    return { ok: true, data: await work(user.id) };
  } catch (error) {
    if (error instanceof CatalogError) {
      return {
        ok: false,
        error: {
          code: error.code,
          ...(error.fieldErrors ? { fieldErrors: error.fieldErrors } : {}),
          ...(error.clash ? { clash: error.clash } : {}),
          ...(error.classroomClash ? { classroomClash: error.classroomClash } : {}),
          ...(error.instructorClash ? { instructorClash: error.instructorClash } : {}),
        },
      };
    }
    // Log only the error type: messages can contain submitted values.
    console.error(`${label} failed`, error instanceof Error ? error.name : "unknown");
    return { ok: false, error: { code: "UNKNOWN" } };
  }
}

/** Admin-only: create a course. */
export async function createCourseAction(input: unknown): Promise<CatalogActionResult<CourseDto>> {
  return runAsAdmin("createCourseAction", (actorId) => createCourse(actorId, input));
}

/** Admin-only: update a course. */
export async function updateCourseAction(id: unknown, input: unknown): Promise<CatalogActionResult<CourseDto>> {
  return runAsAdmin("updateCourseAction", (actorId) => {
    // Checked after sign-in, so an anonymous caller always learns "UNAUTHENTICATED" and nothing else.
    if (typeof id !== "string" || id === "") throw new CatalogError("NOT_FOUND");
    return updateCourse(actorId, id, input);
  });
}

/**
 * Admin-only: discard an upload made in a course form that was never saved ("Cancel new image"). The owner is always
 * the signed-in admin, never something the client sends. The reply says only whether a row was deleted: anything
 * that is not the admin's own unused upload (unknown, already gone, someone else's, saved to a course) is simply
 * { deleted: false }, so a repeated call is harmless and nothing about other uploads is revealed.
 */
export async function discardPosterUploadAction(uploadId: unknown): Promise<CatalogActionResult<{ deleted: boolean }>> {
  return runAsAdmin("discardPosterUploadAction", (actorId) => deletePosterUpload(actorId, typeof uploadId === "string" ? uploadId : ""));
}

/** Admin-only: create a term. */
export async function createTermAction(input: unknown): Promise<CatalogActionResult<TermDto>> {
  return runAsAdmin("createTermAction", (actorId) => createTerm(actorId, input));
}

/** Admin-only: update a term. */
export async function updateTermAction(id: unknown, input: unknown): Promise<CatalogActionResult<TermDto>> {
  return runAsAdmin("updateTermAction", (actorId) => {
    // Checked after sign-in, so an anonymous caller always learns "UNAUTHENTICATED" and nothing else.
    if (typeof id !== "string" || id === "") throw new CatalogError("NOT_FOUND");
    return updateTerm(actorId, id, input);
  });
}

/** Admin-only: add a classroom. */
export async function createClassroomAction(input: unknown): Promise<CatalogActionResult<ClassroomDto>> {
  return runAsAdmin("createClassroomAction", (actorId) => createClassroom(actorId, input));
}

/** Admin-only: update a classroom, or make it active or inactive. */
export async function updateClassroomAction(id: unknown, input: unknown): Promise<CatalogActionResult<ClassroomDto>> {
  return runAsAdmin("updateClassroomAction", (actorId) => {
    // Checked after sign-in, so an anonymous caller always learns "UNAUTHENTICATED" and nothing else.
    if (typeof id !== "string" || id === "") throw new CatalogError("NOT_FOUND");
    return updateClassroom(actorId, id, input);
  });
}

/** Admin-only: add an instructor to the list. */
export async function createInstructorAction(input: unknown): Promise<CatalogActionResult<InstructorDto>> {
  return runAsAdmin("createInstructorAction", (actorId) => createInstructor(actorId, input));
}

/** Admin-only: update an instructor, or make them active or inactive. */
export async function updateInstructorAction(id: unknown, input: unknown): Promise<CatalogActionResult<InstructorDto>> {
  return runAsAdmin("updateInstructorAction", (actorId) => updateInstructor(actorId, instructorId(id), input));
}

/** An instructor id from the client is untrusted. Checked after sign-in, so an anonymous caller learns "UNAUTHENTICATED" and nothing else. */
function instructorId(id: unknown): string {
  if (typeof id !== "string" || id === "") throw new CatalogError("NOT_FOUND");
  return id;
}

/** Admin-only: give an instructor an account. The reply holds the temporary password, this once. */
export async function createInstructorAccountAction(id: unknown): Promise<CatalogActionResult<TemporaryPasswordDto>> {
  return runAsAdmin("createInstructorAccountAction", (actorId) => createInstructorAccount(actorId, instructorId(id)));
}

/** Admin-only: replace an instructor's password with a temporary one. The reply holds it, this once. */
export async function resetInstructorPasswordAction(id: unknown): Promise<CatalogActionResult<TemporaryPasswordDto>> {
  return runAsAdmin("resetInstructorPasswordAction", (actorId) => resetInstructorPassword(actorId, instructorId(id)));
}

/** Admin-only: turn an instructor's sign-in on (true) or off. */
export async function setInstructorSignInAction(id: unknown, allowed: unknown): Promise<CatalogActionResult<null>> {
  return runAsAdmin("setInstructorSignInAction", async (actorId) => {
    await setInstructorSignIn(actorId, instructorId(id), allowed === true);
    return null;
  });
}

/** A section id from the client is untrusted: anything that is not a non-empty string cannot name a section. */
function sectionId(id: unknown): string {
  if (typeof id !== "string" || id === "") throw new CatalogError("NOT_FOUND");
  return id;
}

/** Admin-only: create a section (always as a draft). */
export async function createSectionAction(input: unknown): Promise<CatalogActionResult<SectionDto>> {
  return runAsAdmin("createSectionAction", (actorId) => createSection(actorId, input));
}

/** Admin-only: update a section. What may change depends on its status (see updateSection). */
export async function updateSectionAction(id: unknown, input: unknown): Promise<CatalogActionResult<SectionDto>> {
  return runAsAdmin("updateSectionAction", (actorId) => updateSection(actorId, sectionId(id), input));
}

/** Admin-only: publish a draft section. */
export async function publishSectionAction(id: unknown): Promise<CatalogActionResult<SectionDto>> {
  return runAsAdmin("publishSectionAction", (actorId) => publishSection(actorId, sectionId(id)));
}

/** Admin-only: cancel a draft or published section. Final. */
export async function cancelSectionAction(id: unknown): Promise<CatalogActionResult<SectionDto>> {
  return runAsAdmin("cancelSectionAction", (actorId) => cancelSection(actorId, sectionId(id)));
}
