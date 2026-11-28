import { CSV_BOM, csvRow } from "@/features/students/activity-query";
import type { CourseRowDto, SectionReportRow, TrendReportDto } from "./reports";

// The reports' CSV files. AGGREGATE ONLY: counts, course and section names, term codes. There is no student name, email, student
// ID, phone, address or department-by-person anywhere in them, and no builder here is ever given such a field. Every cell goes
// through the shared escaping, which also defuses a spreadsheet formula ("=", "+", "-", "@" at the start of a cell).
// Headers are fixed English so a spreadsheet keeps working whatever language the administrator uses.

export const REPORT_EXPORTS = ["sections", "courses", "trend"] as const;
export type ReportExportName = (typeof REPORT_EXPORTS)[number];

/** The header of each file, in column order. Exported so a test can prove no personal column is ever added. */
export const REPORT_CSV_HEADERS: Record<ReportExportName, readonly string[]> = {
  sections: ["Term", "Course code", "Course title", "Section", "Seats", "Registered", "Registered (selected students)", "Seats left", "Seats used (%)", "Status", "Has weekly schedule"],
  courses: ["Course code", "Course title", "Sections", "Seats", "Registered", "Seats used (%)", "Cancelled", "BBU", "External"],
  trend: ["Period start", "Period", "New registrations", "Cancellations", "Active in total"],
};

const percent = (value: number | null) => (value === null ? "" : value);

export function sectionsCsv(rows: readonly SectionReportRow[]): string {
  return (
    CSV_BOM +
    csvRow(REPORT_CSV_HEADERS.sections) +
    rows
      .map((r) => csvRow([r.termCode, r.courseCode, r.courseTitleEn, r.sectionCode, r.capacity, r.active, r.activeInGroup, r.seatsLeft, percent(r.utilizationPercent), r.status, r.scheduled ? "yes" : "no"]))
      .join("")
  );
}

export function coursesCsv(rows: readonly CourseRowDto[]): string {
  return (
    CSV_BOM +
    csvRow(REPORT_CSV_HEADERS.courses) +
    rows.map((r) => csvRow([r.code, r.titleEn, r.sections, r.capacity, r.active, percent(r.utilizationPercent), r.cancelled, r.activeBbu, r.activeExternal])).join("")
  );
}

export function trendCsv(trend: Pick<TrendReportDto, "granularity" | "points">): string {
  const period = trend.granularity === "WEEK" ? "week" : "day";
  return CSV_BOM + csvRow(REPORT_CSV_HEADERS.trend) + trend.points.map((p) => csvRow([p.key, period, p.registrations, p.cancellations, p.running])).join("");
}
