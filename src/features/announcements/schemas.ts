import { z } from "zod";

// What an administrator may send when writing an announcement. Pure (no database, no framework), so it is tested alone.
// Error messages are i18n KEYS under the "validation" namespace.

export const TITLE_MAX = 150;
export const CONTENT_MAX = 5000;
export const PRIORITIES = ["HIGH", "MEDIUM", "LOW"] as const;
export const AUDIENCE_KINDS = ["ALL", "BBU", "EXTERNAL", "DEPARTMENT"] as const;
export const ANNOUNCEMENT_STATUSES = ["DRAFT", "SCHEDULED", "PUBLISHED", "ARCHIVED"] as const;
export const MAX_AUDIENCES = 50;

const CAMBODIA_OFFSET = "+07:00";

/**
 * A date and time typed as Cambodia local time ("2027-01-05T10:00", from a datetime-local field) or a full ISO instant
 * with a zone ("2027-01-05T03:00:00Z"). Anything else is not a time. Returns the instant, or null.
 */
export function parseDateTime(text: string): Date | null {
  const value = text.trim();
  let iso: string;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(value)) iso = `${value.length === 16 ? `${value}:00` : value}${CAMBODIA_OFFSET}`;
  else if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/.test(value)) iso = value;
  else return null;
  // JavaScript quietly turns 30 February into 2 March; a day that does not exist is refused instead.
  const [year, month, day] = iso.slice(0, 10).split("-").map(Number) as [number, number, number];
  const calendar = new Date(Date.UTC(year, month - 1, day));
  if (calendar.getUTCFullYear() !== year || calendar.getUTCMonth() !== month - 1 || calendar.getUTCDate() !== day) return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Blank or missing is "no time"; a value that is not a time is an error. */
const optionalDateTime = z
  .string()
  .trim()
  .nullish()
  .transform((v, ctx): Date | null => {
    if (!v) return null;
    const date = parseDateTime(v);
    if (!date) {
      ctx.addIssue({ code: "custom", message: "invalidDate" });
      return z.NEVER;
    }
    return date;
  });

const audience = z
  .object({ kind: z.enum(AUDIENCE_KINDS, { error: "invalidChoice" }), departmentId: z.string().trim().max(100).nullish() })
  .transform((a) => ({ kind: a.kind, departmentId: a.kind === "DEPARTMENT" ? (a.departmentId ?? null) : null }))
  .refine((a) => a.kind !== "DEPARTMENT" || a.departmentId, { message: "required", path: ["departmentId"] });

export const announcementSchema = z.object({
  title: z.string({ error: "required" }).trim().min(1, "required").max(TITLE_MAX, "tooLong"),
  content: z.string({ error: "required" }).trim().min(1, "required").max(CONTENT_MAX, "tooLong"),
  priority: z.enum(PRIORITIES, { error: "invalidChoice" }).default("LOW"),
  audiences: z.array(audience).max(MAX_AUDIENCES, "tooLong").default([]),
  expiresAt: optionalDateTime,
});
export type AnnouncementInput = z.output<typeof announcementSchema>;
export type AnnouncementFormInput = z.input<typeof announcementSchema>;

export const scheduleSchema = z.object({
  publishAt: z
    .string({ error: "required" })
    .trim()
    .min(1, "required")
    .transform((v, ctx): Date => {
      const date = parseDateTime(v);
      if (!date) {
        ctx.addIssue({ code: "custom", message: "invalidDate" });
        return z.NEVER;
      }
      return date;
    }),
});

/** The same audience listed twice (or a department twice) counts once. */
export function uniqueAudiences<T extends { kind: string; departmentId: string | null }>(items: readonly T[]): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = `${item.kind}:${item.departmentId ?? ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export interface AudienceChoice {
  kind: (typeof AUDIENCE_KINDS)[number];
  departmentId: string | null;
}

/** Who a set of audiences covers, as a database filter on students. ALL covers everyone, so nothing else narrows it. */
export function audienceFilter(audiences: readonly AudienceChoice[]): { all: true } | { all: false; bbu: boolean; external: boolean; departmentIds: string[] } {
  if (audiences.some((a) => a.kind === "ALL")) return { all: true };
  return {
    all: false,
    bbu: audiences.some((a) => a.kind === "BBU"),
    external: audiences.some((a) => a.kind === "EXTERNAL"),
    departmentIds: [...new Set(audiences.filter((a) => a.kind === "DEPARTMENT" && a.departmentId).map((a) => a.departmentId as string))],
  };
}
