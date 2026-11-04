import { z } from "zod";

// Single source of truth for the password policy. Imported by src/server/auth.ts too,
// so the form, the server action and Better Auth can never disagree.
export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 128;
export const BBU_STUDENT_ID_MAX_LENGTH = 64;

// Error messages are i18n KEYS under the "validation" namespace, translated in the UI.
const email = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, "required")
  .max(254, "tooLong")
  .pipe(z.email("invalidEmail"));

const name = z.string().trim().min(1, "required").max(100, "tooLong");

const password = z
  .string()
  .min(MIN_PASSWORD_LENGTH, "passwordTooShort")
  .max(MAX_PASSWORD_LENGTH, "passwordTooLong");

export const signInSchema = z.object({
  email,
  password: z.string().min(1, "required").max(MAX_PASSWORD_LENGTH, "passwordTooLong"),
});
export type SignInInput = z.infer<typeof signInSchema>;

export const externalSignUpSchema = z
  .object({ name, email, password, confirmPassword: z.string().min(1, "required") })
  .refine((v) => v.password === v.confirmPassword, {
    path: ["confirmPassword"],
    message: "passwordsDoNotMatch",
  });
export type ExternalSignUpInput = z.infer<typeof externalSignUpSchema>;

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "required").max(MAX_PASSWORD_LENGTH, "passwordTooLong"),
    newPassword: password,
    confirmPassword: z.string().min(1, "required"),
  })
  .refine((v) => v.newPassword === v.confirmPassword, {
    path: ["confirmPassword"],
    message: "passwordsDoNotMatch",
  })
  .refine((v) => v.newPassword !== v.currentPassword, {
    path: ["newPassword"],
    message: "passwordMustDiffer",
  });
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export const provisionBbuStudentSchema = z.object({
  name,
  email,
  bbuStudentId: z
    .string()
    .trim()
    .min(1, "required")
    .max(BBU_STUDENT_ID_MAX_LENGTH, "tooLong")
    // Generic hygiene only: no control or invisible characters. The REAL BBU ID format is not
    // assumed anywhere. An owner-supplied format can be enforced via BBU_STUDENT_ID_PATTERN.
    .regex(/^[^\p{C}]+$/u, "invalidStudentId"),
});
export type ProvisionBbuStudentInput = z.infer<typeof provisionBbuStudentSchema>;
