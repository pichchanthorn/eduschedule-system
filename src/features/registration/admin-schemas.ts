import { z } from "zod";
import { fieldErrorsOf } from "@/lib/action-errors";
import { RegistrationError } from "./errors";
import { idSchema } from "./schemas";

// Input validation for the administrator functions. Pure: no database, so it can be unit-tested on its own.
// Error messages are i18n KEYS under the "validation" namespace, translated in the UI.

/**
 * What an administrator may send to register a student: which student and which section. Who is registering
 * (the administrator) comes from the session, and the source is always ADMIN, so neither can be supplied.
 */
export const adminRegisterInputSchema = z.object({ studentId: idSchema, sectionId: idSchema }, { error: "required" });

export type AdminRegisterInput = z.infer<typeof adminRegisterInputSchema>;

/** Validates untrusted input. Authorization has already passed, so field errors are safe to return. */
export function parseAdminRegisterInput(raw: unknown): AdminRegisterInput {
  const parsed = adminRegisterInputSchema.safeParse(raw);
  if (!parsed.success) {
    throw new RegistrationError("VALIDATION", { fieldErrors: fieldErrorsOf(parsed.error.issues) });
  }
  return parsed.data;
}

/**
 * A section or registration id from the client is untrusted: anything that is not a plain, non-empty,
 * reasonably short string cannot name anything, so it is simply "not found".
 */
export function parseEntityId(raw: unknown): string {
  const parsed = idSchema.safeParse(raw);
  if (!parsed.success) throw new RegistrationError("NOT_FOUND");
  return parsed.data;
}

/** The longest email address (RFC 5321). A longer search text cannot match anything. */
export const STUDENT_QUERY_MAX_LENGTH = 254;

const studentQuerySchema = z
  .string({ error: "required" })
  .trim()
  .min(1, "required")
  .max(STUDENT_QUERY_MAX_LENGTH, "tooLong");

/** The text to look a student up by: an email address or a BBU student ID, matched exactly. */
export function parseStudentQuery(raw: unknown): string {
  const parsed = studentQuerySchema.safeParse(raw);
  if (!parsed.success) {
    throw new RegistrationError("VALIDATION", { fieldErrors: { query: parsed.error.issues[0]?.message ?? "required" } });
  }
  return parsed.data;
}
