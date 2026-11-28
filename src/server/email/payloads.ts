import { z } from "zod";

// What an email is made of. A payload is the SMALL, stored description of one email (who it is for and what happened);
// the words are written later by a template. Two rules keep it safe:
//  - A payload has fixed fields and nothing else. Reading one back keeps only those fields, so a stray extra field (say, a
//    password put there by mistake) can never reach a template, a log or a screen.
//  - No payload has a field for a password, a token, a hash or an administrator's private note.
// Pure (no database, no framework, no environment).

export const EMAIL_KINDS = ["ACCOUNT_SUSPENDED", "PASSWORD_RESET"] as const;
export type EmailKind = (typeof EMAIL_KINDS)[number];

const moment = z.string().refine((value) => !Number.isNaN(new Date(value).getTime()), "not a valid time");
const person = {
  studentName: z.string().trim().min(1).max(200),
  /** The EduSchedule student ID. */
  systemStudentId: z
    .string()
    .max(100)
    .nullish()
    .transform((value) => value ?? null),
  /** Only in emails queued before system IDs existed (the student's ID at that time). Never written any more. */
  studentCode: z
    .string()
    .max(100)
    .nullish()
    .transform((value) => value ?? null),
};

const suspensionSchema = z.object({
  kind: z.literal("ACCOUNT_SUSPENDED"),
  ...person,
  /** The suspension reason KEY (for example POLICY_VIOLATION); the template turns it into words. */
  reason: z.string().min(1).max(100),
  /** ISO text of the moment the account was suspended. */
  suspendedAt: moment,
});

const passwordResetSchema = z.object({
  kind: z.literal("PASSWORD_RESET"),
  ...person,
  /** ISO text of the moment an administrator reset the password. The new password is NOT part of this: it is never stored. */
  resetAt: moment,
});

export const emailPayloadSchema = z.discriminatedUnion("kind", [suspensionSchema, passwordResetSchema]);

export type EmailPayload = z.output<typeof emailPayloadSchema>;
export type SuspensionEmailPayload = Extract<EmailPayload, { kind: "ACCOUNT_SUSPENDED" }>;
export type PasswordResetEmailPayload = Extract<EmailPayload, { kind: "PASSWORD_RESET" }>;

/** Reads a stored payload back. Anything that is not exactly one of the known kinds is refused (with a message that holds no data). */
export function parseEmailPayload(value: unknown): EmailPayload {
  const parsed = emailPayloadSchema.safeParse(value);
  if (!parsed.success) throw new Error("not a valid email payload");
  return parsed.data;
}

/** The kind of a stored payload, for lists and screens that must not fail on a record they cannot read. */
export function emailKindOf(value: unknown): EmailKind | "UNKNOWN" {
  const kind = typeof value === "object" && value !== null ? (value as { kind?: unknown }).kind : undefined;
  return (EMAIL_KINDS as readonly unknown[]).includes(kind) ? (kind as EmailKind) : "UNKNOWN";
}

// Plain object types (not interfaces), so they can be saved as JSON as they are.
type SuspensionPayloadJson = { kind: "ACCOUNT_SUSPENDED"; studentName: string; systemStudentId: string | null; reason: string; suspendedAt: string };
type PasswordResetPayloadJson = { kind: "PASSWORD_RESET"; studentName: string; systemStudentId: string | null; resetAt: string };

export function buildSuspensionPayload(input: { name: string; systemStudentId: string | null; reason: string; suspendedAt: Date }): SuspensionPayloadJson {
  return { kind: "ACCOUNT_SUSPENDED", studentName: input.name, systemStudentId: input.systemStudentId, reason: input.reason, suspendedAt: input.suspendedAt.toISOString() };
}

export function buildPasswordResetPayload(input: { name: string; systemStudentId: string | null; resetAt: Date }): PasswordResetPayloadJson {
  return { kind: "PASSWORD_RESET", studentName: input.name, systemStudentId: input.systemStudentId, resetAt: input.resetAt.toISOString() };
}
