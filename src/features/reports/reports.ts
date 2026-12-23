import "server-only";
import { registrationWindowState, systemClock, type Clock, type RegistrationWindowState } from "@/domain/registration";
import {
  buildTrend,
  percentOf,
  resolveTermSelection,
  seatsLeft as seatsLeftOf,
  seatStatus,
  type DayCount,
  type SeatStatus,
  type TermSelection,
  type Trend,
} from "@/domain/reports";
import { cambodiaToday, formatDateOnly, utcToCambodiaLocal } from "@/domain/timezone";
import { Prisma } from "@/generated/prisma/client";
import { assertAdmin } from "@/features/catalog/authorization";
import { prisma } from "@/server/db";
import { REPORT_STUDENT_TYPES, scopeOf, type ReportQuery, type ReportScope, type SectionSortKey, type SectionTableQuery } from "./filters";

// The admin reports: READ-ONLY counts, never a write. ADMIN only, re-checked in the database by every exported function.
//
// What the numbers mean (docs/reports.md has the same list):
//  - ENROLLED / ACTIVE: registrations with status ACTIVE. An active registration can only be in a PUBLISHED section (cancelling a
//    section cancels its registrations in the same transaction), so this is the same figure as the dashboard's.
//  - CANCELLED: registrations a student, an administrator or a section cancellation ended. The cancelled half of an administrator's
//    section change is NOT a cancellation: it is reported separately as "moved", and the registration that replaced it is not a
//    NEW registration. So, always: new registrations - cancelled = active.
//  - Seats: only PUBLISHED sections have seats. A section's fullness always counts every active registration in it; a student-type
//    or department filter narrows the registration counts and adds the group's own count, but never changes how full a section is.
//  - Department: the student's CURRENT department (history is not reconstructed).
//  - Days are Cambodia days. registration.registered_at / cancelled_at are UTC instants stored without a zone, so they are
//    converted explicitly: (x AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Phnom_Penh'.
//  - Suspended students keep their active registrations and are counted in them; the number of suspended students among the
//    registered students is shown separately, as a note.
//
// Every value reaches SQL as a bound parameter (Prisma tagged templates). The only fragments that are not parameters are fixed
// strings written in this file (column names), chosen from a closed list, never from request text.

// --- Types ----------------------------------------------------------------------------------------------------------

export interface ReportTermDto {
  id: string;
  code: string;
  nameEn: string;
  nameKm: string | null;
  /** Date-only text, "YYYY-MM-DD". */
  startDate: string;
  endDate: string;
  registrationOpensAt: string;
  registrationClosesAt: string;
  windowState: RegistrationWindowState;
}

export interface ReportFilterOptions {
  terms: ReportTermDto[];
  departments: { id: string; name: string; active: boolean }[];
  courses: { id: string; code: string; titleEn: string; titleKm: string | null }[];
}

export interface ReportSummaryDto {
  /** Student accounts that match the student-type and department filters (not narrowed by term or course). */
  students: number;
  /** Students with at least one ACTIVE registration in scope. */
  registeredStudents: number;
  participationPercent: number | null;
  activeRegistrations: number;
  /** Real cancellations (a section change is not one). */
  cancelledRegistrations: number;
  /** Registrations ever made in scope that were not created by a section change: active + cancelled. */
  newRegistrations: number;
  cancellationPercent: number | null;
  publishedSections: number;
  capacity: number;
  /** Every ACTIVE registration in the published sections in scope. */
  filledSeats: number;
  seatsLeft: number;
  utilizationPercent: number | null;
  /** With a student-type or department filter: that group's active registrations as a share of the capacity; otherwise null. */
  groupSeatsPercent: number | null;
  /** Suspended students among the registered students: they are counted above, and shown as a note. */
  suspendedRegistered: number;
}

export interface AttentionDto {
  full: number;
  nearlyFull: number;
  available: number;
  empty: number;
  /** Published sections with no weekly schedule yet. */
  unscheduled: number;
}

export interface TermRowDto {
  term: ReportTermDto;
  publishedSections: number;
  capacity: number;
  filledSeats: number;
  utilizationPercent: number | null;
  active: number;
  cancelled: number;
  registeredStudents: number;
  activeBbu: number;
  activeExternal: number;
}

export interface CourseRowDto {
  courseId: string;
  code: string;
  titleEn: string;
  titleKm: string | null;
  sections: number;
  capacity: number;
  filledSeats: number;
  utilizationPercent: number | null;
  active: number;
  cancelled: number;
  activeBbu: number;
  activeExternal: number;
}

export interface SectionReportRow {
  sectionId: string;
  courseCode: string;
  courseTitleEn: string;
  courseTitleKm: string | null;
  termCode: string;
  sectionCode: string;
  capacity: number;
  /** Every ACTIVE registration in the section. */
  active: number;
  /** The active registrations that match the student-type / department filter (equal to `active` without one). */
  activeInGroup: number;
  seatsLeft: number;
  utilizationPercent: number | null;
  status: SeatStatus;
  scheduled: boolean;
}

export interface SectionPageDto {
  rows: SectionReportRow[];
  total: number;
  page: number;
  pageCount: number;
  pageSize: number;
}

export interface TypeRowDto {
  type: "BBU" | "EXTERNAL";
  students: number;
  registeredStudents: number;
  active: number;
  cancelled: number;
}

export interface DepartmentRowDto {
  /** A department id, or null for students without a department. */
  departmentId: string | null;
  name: string | null;
  active: boolean;
  students: number;
  registeredStudents: number;
  activeRegistrations: number;
  cancelled: number;
}

export interface StatusBreakdownDto {
  active: number;
  cancelledByStudent: number;
  cancelledByAdmin: number;
  cancelledBySection: number;
  /** The cancelled half of an administrator's section change. Not a cancellation. */
  moved: number;
  /** New registrations made by the student themself, and by an administrator. */
  newBySelfService: number;
  newByAdmin: number;
}

export interface TrendReportDto extends Trend {
  /** Cambodia days the selected term's registration opens and closes, when one term is selected and the window has started. */
  windowOpensDay: string | null;
  windowClosesDay: string | null;
}

export interface ReportDto {
  options: ReportFilterOptions;
  /** "ALL", a term id, or null when there is no term at all. */
  selection: TermSelection | null;
  term: ReportTermDto | null;
  scope: ReportScope;
  summary: ReportSummaryDto;
  attention: AttentionDto;
  termComparison: TermRowDto[];
  courses: CourseRowDto[];
  sections: SectionPageDto;
  types: TypeRowDto[];
  departments: DepartmentRowDto[];
  status: StatusBreakdownDto;
  trend: TrendReportDto;
}

// --- SQL fragments (static text only; request values are always bound parameters) ---------------------------------------

type Raw<T> = T[];

/** Which students a filter keeps. `skip` leaves a dimension out (a breakdown does not filter by its own dimension). */
function studentConditions(scope: ReportScope, skip: { type?: boolean; department?: boolean } = {}): Prisma.Sql[] {
  const out: Prisma.Sql[] = [];
  const type = scope.type && (REPORT_STUDENT_TYPES as readonly string[]).includes(scope.type) ? scope.type : null;
  if (type && !skip.type) out.push(Prisma.sql`u.student_type = ${type}::"StudentType"`);
  if (scope.department && !skip.department) {
    out.push(scope.department === "none" ? Prisma.sql`u.department_id IS NULL` : Prisma.sql`u.department_id = ${scope.department}`);
  }
  return out;
}

const all = (parts: Prisma.Sql[]): Prisma.Sql => (parts.length === 0 ? Prisma.sql`TRUE` : Prisma.join(parts, " AND "));

/** The registration rows a scope selects, with a flag for "this registration was replaced by a section change". */
const REGISTRATIONS = Prisma.sql`FROM registration r JOIN "user" u ON u.id = r.student_id LEFT JOIN registration n ON n.previous_registration_id = r.id`;

function registrationConditions(scope: ReportScope, skip: { term?: boolean; type?: boolean; department?: boolean } = {}): Prisma.Sql {
  const parts: Prisma.Sql[] = [];
  if (scope.termId && !skip.term) parts.push(Prisma.sql`r.term_id = ${scope.termId}`);
  if (scope.course) parts.push(Prisma.sql`r.course_id = ${scope.course}`);
  parts.push(...studentConditions(scope, skip));
  return all(parts);
}

type GroupBy = "none" | "term" | "course" | "department" | "type";
const GROUP_KEY: Record<GroupBy, Prisma.Sql> = {
  none: Prisma.sql`NULL::text`,
  term: Prisma.sql`r.term_id`,
  course: Prisma.sql`r.course_id`,
  department: Prisma.sql`u.department_id`,
  type: Prisma.sql`u.student_type::text`,
};

interface AggregateRow {
  key: string | null;
  active: number;
  cancelled: number;
  moved: number;
  cancelled_by_student: number;
  cancelled_by_admin: number;
  cancelled_by_section: number;
  new_by_student: number;
  new_by_admin: number;
  registered_students: number;
  suspended_registered: number;
  active_bbu: number;
  active_external: number;
}

/** One pass over the registrations in scope, optionally grouped. Everything is a count of rows or of distinct students. */
async function aggregateRegistrations(scope: ReportScope, group: GroupBy, skip: { term?: boolean; type?: boolean; department?: boolean } = {}): Promise<AggregateRow[]> {
  const key = GROUP_KEY[group];
  const groupBy = group === "none" ? Prisma.empty : Prisma.sql`GROUP BY ${key}`;
  return prisma.$queryRaw<Raw<AggregateRow>>(Prisma.sql`
    SELECT
      ${key} AS key,
      COUNT(*) FILTER (WHERE r.status = 'ACTIVE')::int AS active,
      COUNT(*) FILTER (WHERE r.status = 'CANCELLED' AND n.id IS NULL)::int AS cancelled,
      COUNT(*) FILTER (WHERE r.status = 'CANCELLED' AND n.id IS NOT NULL)::int AS moved,
      COUNT(*) FILTER (WHERE r.status = 'CANCELLED' AND n.id IS NULL AND r.cancel_reason = 'STUDENT')::int AS cancelled_by_student,
      COUNT(*) FILTER (WHERE r.status = 'CANCELLED' AND n.id IS NULL AND r.cancel_reason = 'ADMIN')::int AS cancelled_by_admin,
      COUNT(*) FILTER (WHERE r.status = 'CANCELLED' AND n.id IS NULL AND r.cancel_reason = 'SECTION_CANCELLED')::int AS cancelled_by_section,
      COUNT(*) FILTER (WHERE r.previous_registration_id IS NULL AND r.source = 'STUDENT')::int AS new_by_student,
      COUNT(*) FILTER (WHERE r.previous_registration_id IS NULL AND r.source = 'ADMIN')::int AS new_by_admin,
      COUNT(DISTINCT r.student_id) FILTER (WHERE r.status = 'ACTIVE')::int AS registered_students,
      COUNT(DISTINCT r.student_id) FILTER (WHERE r.status = 'ACTIVE' AND u.account_status = 'SUSPENDED')::int AS suspended_registered,
      COUNT(*) FILTER (WHERE r.status = 'ACTIVE' AND u.student_type = 'BBU')::int AS active_bbu,
      COUNT(*) FILTER (WHERE r.status = 'ACTIVE' AND u.student_type = 'EXTERNAL')::int AS active_external
    ${REGISTRATIONS}
    WHERE ${registrationConditions(scope, skip)}
    ${groupBy}
  `);
}

interface SectionFactRow {
  section_id: string;
  section_code: string;
  capacity: number;
  term_id: string;
  course_id: string;
  course_code: string;
  title_en: string;
  title_km: string | null;
  term_code: string;
  term_start: string;
  scheduled: boolean;
  active: number;
  active_in_group: number;
}

/** Every PUBLISHED section in scope with its seats taken. A section's own `active` never depends on the student filters. */
async function sectionFacts(scope: ReportScope, options: { allTerms?: boolean } = {}): Promise<SectionFactRow[]> {
  const parts: Prisma.Sql[] = [Prisma.sql`s.status = 'PUBLISHED'`];
  if (scope.termId && !options.allTerms) parts.push(Prisma.sql`s.term_id = ${scope.termId}`);
  if (scope.course) parts.push(Prisma.sql`s.course_id = ${scope.course}`);
  return prisma.$queryRaw<Raw<SectionFactRow>>(Prisma.sql`
    SELECT
      s.id AS section_id, s.section_code, s.capacity, s.term_id, s.course_id,
      c.code AS course_code, c.title_en, c.title_km,
      t.code AS term_code, t.start_date::text AS term_start,
      EXISTS (SELECT 1 FROM section_meeting m WHERE m.section_id = s.id) AS scheduled,
      COUNT(r.id)::int AS active,
      COUNT(r.id) FILTER (WHERE ${all(studentConditions(scope))})::int AS active_in_group
    FROM section s
    JOIN course c ON c.id = s.course_id
    JOIN term t ON t.id = s.term_id
    LEFT JOIN registration r ON r.section_id = s.id AND r.status = 'ACTIVE'
    LEFT JOIN "user" u ON u.id = r.student_id
    WHERE ${all(parts)}
    GROUP BY s.id, c.code, c.title_en, c.title_km, t.code, t.start_date
  `);
}

function toSectionRow(f: SectionFactRow): SectionReportRow {
  return {
    sectionId: f.section_id,
    courseCode: f.course_code,
    courseTitleEn: f.title_en,
    courseTitleKm: f.title_km,
    termCode: f.term_code,
    sectionCode: f.section_code,
    capacity: f.capacity,
    active: f.active,
    activeInGroup: f.active_in_group,
    seatsLeft: seatsLeftOf(f.capacity, f.active),
    utilizationPercent: percentOf(f.active, f.capacity),
    status: seatStatus(f.active, f.capacity),
    scheduled: f.scheduled,
  };
}

async function countStudents(scope: ReportScope, skip: { type?: boolean; department?: boolean } = {}): Promise<number> {
  const rows = await prisma.$queryRaw<Raw<{ n: number }>>(Prisma.sql`
    SELECT COUNT(*)::int AS n FROM "user" u WHERE u.role = 'STUDENT' AND ${all(studentConditions(scope, skip))}
  `);
  return rows[0]?.n ?? 0;
}

// --- Terms and filter choices -----------------------------------------------------------------------------------------

function toTermDto(t: { id: string; code: string; nameEn: string; nameKm: string | null; startDate: Date; endDate: Date; registrationOpensAt: Date; registrationClosesAt: Date }, now: Date): ReportTermDto {
  return {
    id: t.id,
    code: t.code,
    nameEn: t.nameEn,
    nameKm: t.nameKm,
    startDate: formatDateOnly(t.startDate),
    endDate: formatDateOnly(t.endDate),
    registrationOpensAt: t.registrationOpensAt.toISOString(),
    registrationClosesAt: t.registrationClosesAt.toISOString(),
    windowState: registrationWindowState({ opensAt: t.registrationOpensAt, closesAt: t.registrationClosesAt }, now),
  };
}

async function filterOptions(now: Date): Promise<ReportFilterOptions> {
  const [terms, departments, courses] = await Promise.all([
    prisma.term.findMany({ orderBy: [{ startDate: "desc" }, { code: "asc" }] }),
    prisma.department.findMany({ select: { id: true, name: true, active: true }, orderBy: [{ name: "asc" }, { id: "asc" }] }),
    prisma.course.findMany({ select: { id: true, code: true, titleEn: true, titleKm: true }, orderBy: [{ code: "asc" }] }),
  ]);
  return { terms: terms.map((t) => toTermDto(t, now)), departments, courses };
}

// --- The reports (each one re-checks the administrator, then counts) ------------------------------------------------------

function summaryOf(scope: ReportScope, students: number, totals: AggregateRow, facts: SectionFactRow[]): ReportSummaryDto {
  const capacity = facts.reduce((sum, f) => sum + f.capacity, 0);
  const filled = facts.reduce((sum, f) => sum + f.active, 0);
  const inGroup = facts.reduce((sum, f) => sum + f.active_in_group, 0);
  const newRegistrations = totals.active + totals.cancelled;
  return {
    students,
    registeredStudents: totals.registered_students,
    participationPercent: percentOf(totals.registered_students, students),
    activeRegistrations: totals.active,
    cancelledRegistrations: totals.cancelled,
    newRegistrations,
    cancellationPercent: percentOf(totals.cancelled, newRegistrations),
    publishedSections: facts.length,
    capacity,
    filledSeats: filled,
    seatsLeft: Math.max(0, capacity - filled),
    utilizationPercent: percentOf(filled, capacity),
    groupSeatsPercent: scope.type || scope.department ? percentOf(inGroup, capacity) : null,
    suspendedRegistered: totals.suspended_registered,
  };
}

function attentionOf(rows: SectionReportRow[]): AttentionDto {
  const count = (status: SeatStatus) => rows.filter((r) => r.status === status).length;
  return { full: count("FULL"), nearlyFull: count("NEARLY_FULL"), available: count("AVAILABLE"), empty: count("EMPTY"), unscheduled: rows.filter((r) => !r.scheduled).length };
}

const emptyAggregate: AggregateRow = {
  key: null, active: 0, cancelled: 0, moved: 0, cancelled_by_student: 0, cancelled_by_admin: 0, cancelled_by_section: 0,
  new_by_student: 0, new_by_admin: 0, registered_students: 0, suspended_registered: 0, active_bbu: 0, active_external: 0,
};

function termRows(terms: ReportTermDto[], facts: SectionFactRow[], groups: AggregateRow[]): TermRowDto[] {
  return terms.map((term) => {
    const mine = facts.filter((f) => f.term_id === term.id);
    const g = groups.find((x) => x.key === term.id) ?? emptyAggregate;
    const capacity = mine.reduce((s, f) => s + f.capacity, 0);
    const filled = mine.reduce((s, f) => s + f.active, 0);
    return {
      term,
      publishedSections: mine.length,
      capacity,
      filledSeats: filled,
      utilizationPercent: percentOf(filled, capacity),
      active: g.active,
      cancelled: g.cancelled,
      registeredStudents: g.registered_students,
      activeBbu: g.active_bbu,
      activeExternal: g.active_external,
    };
  });
}

function courseRows(courses: ReportFilterOptions["courses"], facts: SectionFactRow[], groups: AggregateRow[]): CourseRowDto[] {
  const rows: CourseRowDto[] = [];
  for (const course of courses) {
    const mine = facts.filter((f) => f.course_id === course.id);
    if (mine.length === 0) continue; // a course with no published section in scope has nothing to report
    const g = groups.find((x) => x.key === course.id) ?? emptyAggregate;
    const capacity = mine.reduce((s, f) => s + f.capacity, 0);
    const filled = mine.reduce((s, f) => s + f.active, 0);
    rows.push({
      courseId: course.id,
      code: course.code,
      titleEn: course.titleEn,
      titleKm: course.titleKm,
      sections: mine.length,
      capacity,
      filledSeats: filled,
      utilizationPercent: percentOf(filled, capacity),
      active: g.active,
      cancelled: g.cancelled,
      activeBbu: g.active_bbu,
      activeExternal: g.active_external,
    });
  }
  return rows;
}

function sectionPage(rows: SectionReportRow[], table: Omit<SectionTableQuery, "pageSize"> & { pageSize: number }): SectionPageDto {
  const shown = rows.filter((r) => {
    switch (table.flag) {
      case "FULL":
      case "NEARLY_FULL":
      case "AVAILABLE":
      case "EMPTY":
        return r.status === table.flag;
      case "UNSCHEDULED":
        return !r.scheduled;
      default:
        return true;
    }
  });
  const sign = table.dir === "desc" ? -1 : 1;
  const byKey: Record<SectionSortKey, (a: SectionReportRow, b: SectionReportRow) => number> = {
    course: (a, b) => a.courseCode.localeCompare(b.courseCode),
    term: (a, b) => a.termCode.localeCompare(b.termCode),
    // A section with no capacity to divide by sorts as 0%.
    utilization: (a, b) => (a.utilizationPercent ?? 0) - (b.utilizationPercent ?? 0),
    seatsLeft: (a, b) => a.seatsLeft - b.seatsLeft,
    active: (a, b) => a.active - b.active,
  };
  const sorted = [...shown].sort((a, b) => sign * byKey[table.sort](a, b) || a.courseCode.localeCompare(b.courseCode) || a.termCode.localeCompare(b.termCode) || a.sectionCode.localeCompare(b.sectionCode) || a.sectionId.localeCompare(b.sectionId));
  const pageCount = Math.max(1, Math.ceil(sorted.length / table.pageSize));
  const page = Math.min(table.page, pageCount);
  return { rows: sorted.slice((page - 1) * table.pageSize, page * table.pageSize), total: sorted.length, page, pageCount, pageSize: table.pageSize };
}

function typeRows(students: { type: string; n: number }[], groups: AggregateRow[]): TypeRowDto[] {
  return REPORT_STUDENT_TYPES.map((type) => {
    const g = groups.find((x) => x.key === type) ?? emptyAggregate;
    return {
      type,
      students: students.find((s) => s.type === type)?.n ?? 0,
      registeredStudents: g.registered_students,
      active: g.active,
      cancelled: g.cancelled,
    };
  });
}

function departmentRows(departments: ReportFilterOptions["departments"], students: { key: string | null; n: number }[], groups: AggregateRow[]): DepartmentRowDto[] {
  const rows: DepartmentRowDto[] = [];
  const add = (departmentId: string | null, name: string | null, active: boolean) => {
    const g = groups.find((x) => x.key === departmentId) ?? emptyAggregate;
    const n = students.find((s) => s.key === departmentId)?.n ?? 0;
    if (n === 0 && g.active === 0 && g.cancelled === 0) return; // nothing to say about a department nobody is in
    rows.push({ departmentId, name, active, students: n, registeredStudents: g.registered_students, activeRegistrations: g.active, cancelled: g.cancelled });
  };
  for (const d of departments) add(d.id, d.name, d.active);
  add(null, null, true);
  return rows.sort((a, b) => b.activeRegistrations - a.activeRegistrations || (a.name ?? "￿").localeCompare(b.name ?? "￿"));
}

/** New registrations and real cancellations per Cambodia day; with `from` ("YYYY-MM-DD"), only that day and later. */
async function dailyCounts(scope: ReportScope, from?: string): Promise<DayCount[]> {
  const cond = registrationConditions(scope);
  return prisma.$queryRaw<Raw<DayCount>>(Prisma.sql`
    SELECT day, SUM(registrations)::int AS registrations, SUM(cancellations)::int AS cancellations FROM (
      SELECT to_char((r.registered_at AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Phnom_Penh', 'YYYY-MM-DD') AS day, 1 AS registrations, 0 AS cancellations
      ${REGISTRATIONS} WHERE ${cond} AND r.previous_registration_id IS NULL
      UNION ALL
      SELECT to_char((r.cancelled_at AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Phnom_Penh', 'YYYY-MM-DD'), 0, 1
      ${REGISTRATIONS} WHERE ${cond} AND r.status = 'CANCELLED' AND n.id IS NULL
    ) x WHERE ${from ? Prisma.sql`day >= ${from}` : Prisma.sql`TRUE`} GROUP BY day ORDER BY day
  `);
}

async function trendOf(scope: ReportScope, term: ReportTermDto | null, today: string): Promise<TrendReportDto> {
  const rows = await dailyCounts(scope);

  // For one term, stretch the chart to the days its registration window ran, up to today (never into the future).
  let opens: string | null = null;
  let closes: string | null = null;
  if (term) {
    const o = utcToCambodiaLocal(new Date(term.registrationOpensAt)).slice(0, 10);
    const c = utcToCambodiaLocal(new Date(term.registrationClosesAt)).slice(0, 10);
    if (o <= today) {
      opens = o;
      closes = c <= today ? c : null;
    }
  }
  // With no registrations at all there is nothing to draw: not a chart of zeros.
  const trend = buildTrend(rows, rows.length > 0 && term && opens ? { from: opens, to: closes ?? today } : undefined);
  return { ...trend, windowOpensDay: opens, windowClosesDay: closes };
}

// Authorization first, in the database, on every exported function. Callers (a page, an export route) check the session too, but
// this never depends on them.

/** The terms, departments and courses a filter can pick from. */
export async function getReportFilterOptions(actorId: string, options: { clock?: Clock } = {}): Promise<ReportFilterOptions> {
  await assertAdmin(actorId);
  return filterOptions((options.clock ?? systemClock)());
}

export async function getReportSummary(actorId: string, scope: ReportScope): Promise<{ summary: ReportSummaryDto; attention: AttentionDto }> {
  await assertAdmin(actorId);
  const [students, totals, facts] = await Promise.all([countStudents(scope), aggregateRegistrations(scope, "none"), sectionFacts(scope)]);
  return { summary: summaryOf(scope, students, totals[0] ?? emptyAggregate, facts), attention: attentionOf(facts.map(toSectionRow)) };
}

/** One row per term (every term, newest first), whatever term is selected; the other filters apply. */
export async function getTermComparison(actorId: string, scope: ReportScope, options: { clock?: Clock } = {}): Promise<TermRowDto[]> {
  await assertAdmin(actorId);
  const now = (options.clock ?? systemClock)();
  const [terms, facts, groups] = await Promise.all([
    prisma.term.findMany({ orderBy: [{ startDate: "desc" }, { code: "asc" }] }),
    sectionFacts(scope, { allTerms: true }),
    aggregateRegistrations(scope, "term", { term: true }),
  ]);
  return termRows(terms.map((t) => toTermDto(t, now)), facts, groups);
}

export async function getCourseSummary(actorId: string, scope: ReportScope): Promise<CourseRowDto[]> {
  await assertAdmin(actorId);
  const [courses, facts, groups] = await Promise.all([
    prisma.course.findMany({ select: { id: true, code: true, titleEn: true, titleKm: true }, orderBy: { code: "asc" } }),
    sectionFacts(scope),
    aggregateRegistrations(scope, "course"),
  ]);
  return courseRows(courses, facts, groups);
}

export async function getSectionReport(actorId: string, scope: ReportScope, table: SectionTableQuery): Promise<SectionPageDto> {
  await assertAdmin(actorId);
  return sectionPage((await sectionFacts(scope)).map(toSectionRow), table);
}

/** Every section in scope, unpaged and in the table's order (for the CSV export). */
export async function listSectionReportRows(actorId: string, scope: ReportScope, table: SectionTableQuery): Promise<SectionReportRow[]> {
  await assertAdmin(actorId);
  return sectionPage((await sectionFacts(scope)).map(toSectionRow), { ...table, page: 1, pageSize: Number.MAX_SAFE_INTEGER }).rows;
}

/** BBU against External. The student-type filter is not applied (it would hide the comparison); the others are. */
export async function getTypeDistribution(actorId: string, scope: ReportScope): Promise<TypeRowDto[]> {
  await assertAdmin(actorId);
  const [students, groups] = await Promise.all([
    prisma.$queryRaw<Raw<{ type: string; n: number }>>(Prisma.sql`
      SELECT u.student_type::text AS type, COUNT(*)::int AS n FROM "user" u
      WHERE u.role = 'STUDENT' AND u.student_type IS NOT NULL AND ${all(studentConditions(scope, { type: true }))} GROUP BY 1
    `),
    aggregateRegistrations(scope, "type", { type: true }),
  ]);
  return typeRows(students, groups);
}

/** By the student's CURRENT department. The department filter is not applied (it would hide the comparison); the others are. */
export async function getDepartmentDistribution(actorId: string, scope: ReportScope): Promise<DepartmentRowDto[]> {
  await assertAdmin(actorId);
  const [departments, students, groups] = await Promise.all([
    prisma.department.findMany({ select: { id: true, name: true, active: true } }),
    prisma.$queryRaw<Raw<{ key: string | null; n: number }>>(Prisma.sql`
      SELECT u.department_id AS key, COUNT(*)::int AS n FROM "user" u
      WHERE u.role = 'STUDENT' AND ${all(studentConditions(scope, { department: true }))} GROUP BY 1
    `),
    aggregateRegistrations(scope, "department", { department: true }),
  ]);
  return departmentRows(departments, students, groups);
}

export async function getStatusBreakdown(actorId: string, scope: ReportScope): Promise<StatusBreakdownDto> {
  await assertAdmin(actorId);
  return statusOf((await aggregateRegistrations(scope, "none"))[0] ?? emptyAggregate);
}

function statusOf(t: AggregateRow): StatusBreakdownDto {
  return {
    active: t.active,
    cancelledByStudent: t.cancelled_by_student,
    cancelledByAdmin: t.cancelled_by_admin,
    cancelledBySection: t.cancelled_by_section,
    moved: t.moved,
    newBySelfService: t.new_by_student,
    newByAdmin: t.new_by_admin,
  };
}

/** The days since `from` on which anything was registered or cancelled, in every term (the dashboard's chart). */
export async function getDailyCounts(actorId: string, from: string): Promise<DayCount[]> {
  await assertAdmin(actorId);
  return dailyCounts({ termId: null, type: null, department: null, course: null }, from);
}

export async function getTrendReport(actorId: string, scope: ReportScope, options: { clock?: Clock } = {}): Promise<TrendReportDto> {
  await assertAdmin(actorId);
  const now = (options.clock ?? systemClock)();
  const term = scope.termId ? ((await filterOptions(now)).terms.find((t) => t.id === scope.termId) ?? null) : null;
  return trendOf(scope, term, cambodiaToday(now));
}

/**
 * What a page address means: the term resolved the way the page does it ("all", a known term, or the default), and the scope the
 * queries use. The CSV exports use this so a file always holds exactly what the page shows.
 */
export async function resolveReportScope(
  actorId: string,
  query: ReportQuery,
  options: { clock?: Clock } = {},
): Promise<{ scope: ReportScope; selection: TermSelection | null; term: ReportTermDto | null }> {
  await assertAdmin(actorId);
  const now = (options.clock ?? systemClock)();
  const choices = await filterOptions(now);
  const selection = resolveTermSelection(query.term, choices.terms, cambodiaToday(now));
  const term = selection && selection !== "ALL" ? (choices.terms.find((t) => t.id === selection) ?? null) : null;
  return { scope: scopeOf(query, term ? term.id : null), selection, term };
}

/**
 * Everything the Reports page shows, in one parallel round of read-only queries. The term is resolved here: the one asked for
 * ("all" or an id), otherwise the running term, the next one to start, or the latest.
 */
export async function getReport(actorId: string, query: ReportQuery, options: { clock?: Clock } = {}): Promise<ReportDto> {
  await assertAdmin(actorId);
  const now = (options.clock ?? systemClock)();
  const today = cambodiaToday(now);
  const choices = await filterOptions(now);
  const selection = resolveTermSelection(query.term, choices.terms, today);
  const term = selection && selection !== "ALL" ? (choices.terms.find((t) => t.id === selection) ?? null) : null;
  const scope = scopeOf(query, term ? term.id : null);

  const [students, totals, facts, allFacts, termGroups, courseGroups, typeStudents, typeGroups, deptStudents, deptGroups, trend] = await Promise.all([
    countStudents(scope),
    aggregateRegistrations(scope, "none"),
    sectionFacts(scope),
    sectionFacts(scope, { allTerms: true }),
    aggregateRegistrations(scope, "term", { term: true }),
    aggregateRegistrations(scope, "course"),
    prisma.$queryRaw<Raw<{ type: string; n: number }>>(Prisma.sql`
      SELECT u.student_type::text AS type, COUNT(*)::int AS n FROM "user" u
      WHERE u.role = 'STUDENT' AND u.student_type IS NOT NULL AND ${all(studentConditions(scope, { type: true }))} GROUP BY 1
    `),
    aggregateRegistrations(scope, "type", { type: true }),
    prisma.$queryRaw<Raw<{ key: string | null; n: number }>>(Prisma.sql`
      SELECT u.department_id AS key, COUNT(*)::int AS n FROM "user" u
      WHERE u.role = 'STUDENT' AND ${all(studentConditions(scope, { department: true }))} GROUP BY 1
    `),
    aggregateRegistrations(scope, "department", { department: true }),
    trendOf(scope, term, today),
  ]);

  const sectionRows = facts.map(toSectionRow);
  const total = totals[0] ?? emptyAggregate;
  return {
    options: choices,
    selection,
    term,
    scope,
    summary: summaryOf(scope, students, total, facts),
    attention: attentionOf(sectionRows),
    termComparison: termRows(choices.terms, allFacts, termGroups),
    courses: courseRows(choices.courses, facts, courseGroups),
    sections: sectionPage(sectionRows, query.table),
    types: typeRows(typeStudents, typeGroups),
    departments: departmentRows(choices.departments, deptStudents, deptGroups),
    status: statusOf(total),
    trend,
  };
}
