import { z } from "zod";
import { ATTENDANCE_CODES, SCORE_COMPONENTS } from "@/domain/gradebook";
import { idSchema } from "@/features/registration/schemas";
import { GradebookError } from "./errors";

// Input from the browser is untrusted. These schemas only check its shape; what the ids may point at is checked against the database.

/** More than any class needs in one save: a sheet of 60 students and 30 sessions, all of it changed. */
export const MAX_CHANGES = 2000;

export const marksSchema = z.object({
  sectionId: idSchema,
  /** A null code empties the cell. */
  changes: z.array(z.object({ sessionId: idSchema, studentId: idSchema, code: z.enum(ATTENDANCE_CODES).nullable() })).min(1).max(MAX_CHANGES),
});

export const scoresSchema = z.object({
  sectionId: idSchema,
  /** Null points empty the field. At most two decimals. */
  changes: z
    .array(
      z.object({
        studentId: idSchema,
        component: z.enum(SCORE_COMPONENTS),
        points: z.number().min(0).max(100).refine((value) => Number(value.toFixed(2)) === value).nullable(),
      }),
    )
    .min(1)
    .max(MAX_CHANGES),
});

export const sessionSchema = z.object({ sectionId: idSchema, date: z.string().max(10) });
export const removeSessionSchema = z.object({ sectionId: idSchema, sessionId: idSchema });

const weight = z.number().int().min(0).max(100);
const limit = z.number().int().min(1).max(100);
export const rulesSchema = z.object({
  sectionId: idSchema,
  rules: z.object({
    weights: z.object({ ATTENDANCE: weight, PARTICIPATION: weight, QUIZ: weight, LAB: weight, MINI_PROJECT: weight, MIDTERM: weight, FINAL: weight }),
    plannedSessions: limit,
    absenceWarning: limit,
    lateLimit: limit,
    disciplinePoints: weight,
  }),
});

export function parseInput<T>(schema: z.ZodType<T>, raw: unknown): T {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw new GradebookError("VALIDATION");
  return parsed.data;
}
