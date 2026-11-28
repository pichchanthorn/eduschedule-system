import { parseIdFilter } from "@/domain/catalog";

// The reports' filters live in the address bar, so a report can be bookmarked, shared and exported with exactly what is on screen.
// Everything here is untrusted text: anything unknown falls back to "no filter" or to a default, so a bad address never breaks the
// page. An id is only ever used as a bound query value, never echoed, so an unknown id simply matches nothing.

export const REPORT_STUDENT_TYPES = ["BBU", "EXTERNAL"] as const;
export type ReportStudentType = (typeof REPORT_STUDENT_TYPES)[number];

/** The section table's own filter on how full a section is, plus "no weekly schedule yet". */
export const SECTION_FLAGS = ["FULL", "NEARLY_FULL", "AVAILABLE", "EMPTY", "UNSCHEDULED"] as const;
export type SectionFlag = (typeof SECTION_FLAGS)[number];

export const SECTION_SORT_KEYS = ["course", "term", "utilization", "seatsLeft", "active"] as const;
export type SectionSortKey = (typeof SECTION_SORT_KEYS)[number];

export const REPORT_PAGE_SIZES = [10, 25, 50] as const;

/** Who and what the numbers are about. `term` is not resolved yet: "all", a term id, or undefined (use the default term). */
export interface ReportQuery {
  term: string | undefined;
  type: ReportStudentType | null;
  /** A department id (the student's CURRENT department), or "none" for students without one. */
  department: string | null;
  course: string | null;
  table: SectionTableQuery;
}

export interface SectionTableQuery {
  flag: SectionFlag | null;
  sort: SectionSortKey;
  dir: "asc" | "desc";
  page: number;
  pageSize: (typeof REPORT_PAGE_SIZES)[number];
}

/** The filters as the queries use them: the term is resolved (null means all terms). */
export interface ReportScope {
  termId: string | null;
  type: ReportStudentType | null;
  department: string | null;
  course: string | null;
}

type Raw = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const pick = <T extends string>(value: string | undefined, allowed: readonly T[]): T | null => (allowed.includes(value as T) ? (value as T) : null);

export function parseReportQuery(raw: Raw): ReportQuery {
  const department = parseIdFilter(first(raw.department));
  const pageSize = Number(first(raw.pageSize));
  const page = Number(first(raw.page));
  return {
    term: parseIdFilter(first(raw.term)),
    type: pick(first(raw.type), REPORT_STUDENT_TYPES),
    department: department ?? null,
    course: parseIdFilter(first(raw.course)) ?? null,
    table: {
      flag: pick(first(raw.flag), SECTION_FLAGS),
      sort: pick(first(raw.sort), SECTION_SORT_KEYS) ?? "course",
      dir: first(raw.dir) === "desc" ? "desc" : "asc",
      page: Number.isInteger(page) && page >= 1 && page <= 100_000 ? page : 1,
      pageSize: (REPORT_PAGE_SIZES as readonly number[]).includes(pageSize) ? (pageSize as (typeof REPORT_PAGE_SIZES)[number]) : 10,
    },
  };
}

/** The scope for the queries: the resolved term plus the student and course filters. */
export function scopeOf(query: ReportQuery, termId: string | null): ReportScope {
  return { termId, type: query.type, department: query.department, course: query.course };
}

/** Single table values a link can change without touching the rest of the query. */
export type ReportSearchOverride = Partial<Record<"page" | "sort" | "dir" | "flag" | "pageSize", string | number | null>>;

/**
 * The address-bar text for a query ("term=...&type=BBU"), leaving out everything that is the default, so links stay short.
 * `termOverride` is what the page resolved, so a link keeps the term that is on screen even when the address had none.
 * `override` changes single values (for example the page number) without touching the rest.
 */
export function reportSearch(
  query: ReportQuery,
  options: { term?: string | null; override?: ReportSearchOverride; includeTable?: boolean } = {},
): string {
  const params = new URLSearchParams();
  const term = options.term !== undefined ? options.term : (query.term ?? null);
  if (term) params.set("term", term);
  if (query.type) params.set("type", query.type);
  if (query.department) params.set("department", query.department);
  if (query.course) params.set("course", query.course);
  if (options.includeTable !== false) {
    const table = { ...query.table, ...Object.fromEntries(Object.entries(options.override ?? {}).filter(([, v]) => v !== undefined)) } as Record<string, string | number | null>;
    if (table.flag) params.set("flag", String(table.flag));
    if (table.sort && table.sort !== "course") params.set("sort", String(table.sort));
    if (table.dir === "desc") params.set("dir", "desc");
    if (table.pageSize && Number(table.pageSize) !== 10) params.set("pageSize", String(table.pageSize));
    if (table.page && Number(table.page) !== 1) params.set("page", String(table.page));
  }
  return params.toString();
}
