import { z } from "zod";
import { parseDateOnly } from "@/domain/timezone";

// Validation for student management. Error messages are i18n KEYS under the "validation" namespace.

export const STUDENT_TYPES = ["BBU", "EXTERNAL"] as const;
export const GENDERS = ["MALE", "FEMALE", "OTHER"] as const;
export const ACCOUNT_STATUSES = ["ACTIVE", "SUSPENDED"] as const;

export const SUSPEND_REASONS = ["STUDENT_REQUEST", "POLICY_VIOLATION", "DISCIPLINARY_ACTION", "ADMINISTRATIVE_ISSUE", "OTHER"] as const;
export const REACTIVATE_REASONS = ["ISSUE_RESOLVED", "DISCIPLINARY_PERIOD_COMPLETED", "STUDENT_REQUEST_APPROVED", "ADMINISTRATIVE_CORRECTION", "OTHER"] as const;
export const SECTION_CHANGE_REASONS = ["STUDENT_REQUEST", "SCHEDULE_CONFLICT", "ADMINISTRATIVE_CORRECTION", "OTHER"] as const;

export const NAME_MAX = 100;
export const PHONE_MAX = 30;
export const ADDRESS_MAX = 500;
export const NOTE_MAX = 500;
export const REASON_TEXT_MAX = 200;
export const BBU_STUDENT_ID_MAX = 64;
// Below the 4.5 MB that Vercel accepts by default for a request, so that a file that is too large always gets our own message.
export const PHOTO_MAX_BYTES = 4 * 1024 * 1024;

const email = z
  .string({ error: "required" })
  .trim()
  .toLowerCase()
  .min(1, "required")
  .max(254, "tooLong")
  .pipe(z.email("invalidEmail"));

const name = z.string({ error: "required" }).trim().min(1, "required").max(NAME_MAX, "tooLong");

/** Optional text: blank or missing becomes null, so "empty" has exactly one representation. */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, "tooLong")
    .nullish()
    .transform((v) => (v ? v : null));

const phone = z
  .string()
  .trim()
  .max(PHONE_MAX, "tooLong")
  .regex(/^[0-9+()\-.\s]*$/, "invalidPhone")
  .nullish()
  .transform((v) => (v ? v : null));

const gender = z
  .union([z.enum(GENDERS), z.literal(""), z.null()], { error: "invalidChoice" })
  .optional()
  .transform((v) => (v ? v : null));

/** A date of birth as "YYYY-MM-DD", in the past, not before 1900. Blank is none. */
const dateOfBirth = z
  .string()
  .trim()
  .nullish()
  .transform((v) => (v ? v : null))
  .refine((v) => {
    if (v === null) return true;
    const d = parseDateOnly(v);
    return d !== null && d.getUTCFullYear() >= 1900 && d.getTime() < Date.now();
  }, "invalidDate");

const departmentId = z
  .union([z.uuid({ error: "invalidChoice" }), z.literal(""), z.null()], { error: "invalidChoice" })
  .optional()
  .transform((v) => (v ? v : null));

/** The official university ID of a BBU student: optional (empty means none). */
const universityStudentId = z
  .string()
  .trim()
  .max(BBU_STUDENT_ID_MAX, "tooLong")
  .regex(/^[^\p{C}]*$/u, "invalidStudentId")
  .nullish()
  .transform((v) => (v ? v : null));

const profileFields = { name, email, phone, gender, dateOfBirth, address: optionalText(ADDRESS_MAX), departmentId, universityStudentId };

/** Create a student. BBU needs a department (the official university ID is optional). The EduSchedule ID is never an input: the database assigns it. */
export const createStudentSchema = z
  .object({ type: z.enum(STUDENT_TYPES, { error: "invalidChoice" }), ...profileFields })
  .superRefine((value, ctx) => {
    if (value.type === "BBU") {
      if (!value.departmentId) ctx.addIssue({ code: "custom", path: ["departmentId"], message: "required" });
    }
  });
export type CreateStudentInput = z.output<typeof createStudentSchema>;
export type CreateStudentFormInput = z.input<typeof createStudentSchema>;

/** Edit a student. The type never changes. A department change may carry a reason. */
/** The only profile fields a student changes themself. */
export const ownContactSchema = z.object({ phone, address: optionalText(ADDRESS_MAX) });

export const updateStudentSchema = z.object({ ...profileFields, departmentReason: optionalText(REASON_TEXT_MAX) });
export type UpdateStudentInput = z.output<typeof updateStudentSchema>;
export type UpdateStudentFormInput = z.input<typeof updateStudentSchema>;

export const departmentSchema = z.object({ name: z.string({ error: "required" }).trim().min(1, "required").max(NAME_MAX, "tooLong") });
export type DepartmentInput = z.output<typeof departmentSchema>;

const reasonNote = optionalText(NOTE_MAX);

export const suspendSchema = z.object({ reason: z.enum(SUSPEND_REASONS, { error: "required" }), note: reasonNote });
export const reactivateSchema = z.object({ reason: z.enum(REACTIVATE_REASONS, { error: "required" }), note: reasonNote });
export const sectionChangeSchema = z.object({
  newSectionId: z.string({ error: "required" }).trim().min(1, "required").max(100, "invalidChoice"),
  reason: z.enum(SECTION_CHANGE_REASONS, { error: "required" }),
  note: reasonNote,
});

export const PAGE_SIZES = [10, 25, 50] as const;
export const SORT_KEYS = ["name", "studentId", "created"] as const;

export interface StudentListQuery {
  q: string;
  type: (typeof STUDENT_TYPES)[number] | null;
  status: (typeof ACCOUNT_STATUSES)[number] | null;
  /** A department id, or "none" for students without a department. */
  department: string | null;
  sort: (typeof SORT_KEYS)[number];
  dir: "asc" | "desc";
  page: number;
  pageSize: (typeof PAGE_SIZES)[number];
}

type Raw = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** Reads the directory's address-bar values. Anything unknown falls back to the default, so a bad URL never breaks the page. */
export function parseStudentListQuery(raw: Raw): StudentListQuery {
  const pick = <T extends string>(value: string | undefined, allowed: readonly T[]): T | null => (allowed.includes(value as T) ? (value as T) : null);
  const department = first(raw.department)?.trim();
  const pageSize = Number(first(raw.pageSize));
  const page = Number(first(raw.page));
  return {
    q: (first(raw.q) ?? "").trim().slice(0, 100),
    type: pick(first(raw.type), STUDENT_TYPES),
    status: pick(first(raw.status), ACCOUNT_STATUSES),
    department: department === "none" || (department && z.uuid().safeParse(department).success) ? department! : null,
    sort: pick(first(raw.sort), SORT_KEYS) ?? "name",
    dir: first(raw.dir) === "desc" ? "desc" : "asc",
    page: Number.isInteger(page) && page >= 1 && page <= 100_000 ? page : 1,
    pageSize: (PAGE_SIZES as readonly number[]).includes(pageSize) ? (pageSize as (typeof PAGE_SIZES)[number]) : 10,
  };
}
