import type { Metadata } from "next";
import { Armchair, Ban, CalendarX2, CircleCheck, CircleDashed, Download, Gauge, Layers, ListChecks, TriangleAlert, UserX, Users, type LucideIcon } from "lucide-react";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { AdminPageHeader } from "@/components/layout/admin-page-header";
import { AdminStatCard } from "@/components/layout/admin-stat-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Pagination } from "@/components/ui/pagination";
import { localizedTitle } from "@/domain/catalog";
import { systemClock } from "@/domain/registration";
import { percentOf, type SeatStatus } from "@/domain/reports";
import { mondayOf } from "@/domain/schedule";
import { ChartFigure, Legend, RankedBars, SegmentedBar, TrendColumns, TrendLine } from "@/features/reports/components/charts";
import { PhoneCollapse } from "@/features/reports/components/phone-collapse";
import { ReportFilters } from "@/features/reports/components/report-filters";
import { ReportTable, type ReportColumn } from "@/features/reports/components/report-table";
import { parseReportQuery, reportSearch, type ReportSearchOverride, type SectionFlag, type SectionSortKey } from "@/features/reports/filters";
import { getReport, type CourseRowDto, type DepartmentRowDto, type SectionReportRow, type TermRowDto } from "@/features/reports/reports";
import { Link } from "@/i18n/navigation";
import { requireAdmin } from "@/server/session";

type SearchParams = Record<string, string | string[] | undefined>;

const STATUS_BADGE: Record<SeatStatus, { variant: "destructive" | "warning" | "success" | "secondary"; icon: LucideIcon }> = {
  FULL: { variant: "destructive", icon: Ban },
  NEARLY_FULL: { variant: "warning", icon: TriangleAlert },
  AVAILABLE: { variant: "success", icon: CircleCheck },
  EMPTY: { variant: "secondary", icon: CircleDashed },
};

const FLAG_ORDER: readonly (SectionFlag | null)[] = [null, "FULL", "NEARLY_FULL", "AVAILABLE", "EMPTY", "UNSCHEDULED"];

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "reports" });
  return { title: t("title") };
}

// Rendered on every request: the numbers are counted from the database and must never be served from a cache.
export default async function ReportsPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<SearchParams> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const admin = await requireAdmin();
  const t = await getTranslations("reports");
  const format = await getFormatter();

  const query = parseReportQuery(await searchParams);
  const report = await getReport(admin.id, query, { clock: systemClock });
  const { summary, attention, term, selection } = report;

  // ---- small helpers -----------------------------------------------------------------------------------------------------
  const count = (n: number) => format.number(n);
  const percent = (n: number | null) => (n === null ? "—" : `${format.number(n, { maximumFractionDigits: 1 })}%`);
  /** A percentage in a table cell: a dash that a screen reader reads as "not available". */
  const percentCell = (n: number | null) =>
    n === null ? (
      <>
        <span aria-hidden="true">—</span>
        <span className="sr-only">{t("notAvailable")}</span>
      </>
    ) : (
      percent(n)
    );
  const date = (day: string) => format.dateTime(new Date(`${day}T00:00:00.000Z`), { day: "numeric", month: "short", timeZone: "UTC" });
  const dateLong = (day: string) => format.dateTime(new Date(`${day}T00:00:00.000Z`), { dateStyle: "medium", timeZone: "UTC" });
  const termParam = selection === "ALL" ? "all" : selection;
  const search = (override?: ReportSearchOverride, includeTable = true) =>
    reportSearch(query, { term: termParam, includeTable, ...(override ? { override } : {}) });
  const hasStudentFilter = Boolean(query.type || query.department);

  // ---- no terms at all -----------------------------------------------------------------------------------------------------
  if (selection === null) {
    return (
      <div className="space-y-6">
        <AdminPageHeader title={t("title")} description={t("description")} />
        <div className="space-y-4 rounded-xl border border-border bg-card px-4 py-10 text-center shadow-[var(--shadow-admin)]" data-testid="reports-empty">
          <p className="font-medium">{t("empty.noTerms")}</p>
          <p className="text-sm text-muted-foreground">{t("empty.noTermsHint")}</p>
          <Button asChild>
            <Link href="/admin/terms/new">{t("empty.createTerm")}</Link>
          </Button>
        </div>
      </div>
    );
  }

  // ---- KPI tiles -----------------------------------------------------------------------------------------------------------
  const kpis: { key: string; icon: LucideIcon; label: string; value: string; detail?: string }[] = [
    {
      key: "students",
      icon: Users,
      label: t("kpi.students"),
      value: count(summary.students),
      detail: summary.participationPercent === null ? t("kpi.studentsDetailNone", { registered: count(summary.registeredStudents) }) : t("kpi.studentsDetail", { registered: count(summary.registeredStudents), percent: percent(summary.participationPercent) }),
    },
    {
      key: "active",
      icon: ListChecks,
      label: t("kpi.active"),
      value: count(summary.activeRegistrations),
      detail: summary.suspendedRegistered > 0 ? t("kpi.suspendedNote", { count: count(summary.suspendedRegistered) }) : t("kpi.activeDetail"),
    },
    {
      key: "cancelled",
      icon: UserX,
      label: t("kpi.cancelled"),
      value: count(summary.cancelledRegistrations),
      detail: summary.cancellationPercent === null ? t("kpi.cancelledDetailNone") : t("kpi.cancelledDetail", { percent: percent(summary.cancellationPercent) }),
    },
    {
      key: "utilization",
      icon: Gauge,
      label: t("kpi.utilization"),
      value: percent(summary.utilizationPercent),
      detail:
        summary.capacity === 0
          ? t("kpi.noSeats")
          : hasStudentFilter && summary.groupSeatsPercent !== null
            ? t("kpi.utilizationGroup", { filled: count(summary.filledSeats), capacity: count(summary.capacity), percent: percent(summary.groupSeatsPercent) })
            : t("kpi.utilizationDetail", { filled: count(summary.filledSeats), capacity: count(summary.capacity) }),
    },
    { key: "sections", icon: Layers, label: t("kpi.sections"), value: count(summary.publishedSections), detail: t("kpi.sectionsDetail") },
    { key: "full", icon: Ban, label: t("kpi.full"), value: count(attention.full), detail: t("kpi.fullDetail", { count: count(attention.nearlyFull) }) },
    { key: "seats", icon: Armchair, label: t("kpi.seatsLeft"), value: count(summary.seatsLeft), detail: t("kpi.seatsLeftDetail") },
    { key: "unscheduled", icon: CalendarX2, label: t("kpi.unscheduled"), value: count(attention.unscheduled), detail: t("kpi.unscheduledDetail") },
  ];

  // ---- chart data ------------------------------------------------------------------------------------------------------------
  const courseTitle = (c: { code: string; titleEn: string; titleKm: string | null }) => `${c.code} ${localizedTitle(c.titleEn, c.titleKm, locale)}`;
  const COURSE_BARS = 12;
  const rankedCourses = [...report.courses].sort((a, b) => (b.utilizationPercent ?? -1) - (a.utilizationPercent ?? -1) || a.code.localeCompare(b.code));
  const departmentName = (d: DepartmentRowDto) => d.name ?? t("filters.noDepartment");
  const maxDepartment = Math.max(1, ...report.departments.map((d) => d.activeRegistrations));
  const typeTotal = report.types.reduce((sum, r) => sum + r.active, 0);
  const typeName = (type: "BBU" | "EXTERNAL") => (type === "BBU" ? t("filters.bbu") : t("filters.external"));
  const share = (value: number, total: number) => percent(percentOf(value, total));
  const statusParts = [
    { id: "active", label: t("status.active"), value: report.status.active },
    { id: "student", label: t("status.cancelledByStudent"), value: report.status.cancelledByStudent },
    { id: "admin", label: t("status.cancelledByAdmin"), value: report.status.cancelledByAdmin },
    { id: "section", label: t("status.cancelledBySection"), value: report.status.cancelledBySection },
    { id: "moved", label: t("status.moved"), value: report.status.moved },
  ].map((p, i) => ({ ...p, slot: (i + 1) as 1 | 2 | 3 | 4 | 5 }));
  const statusTotal = statusParts.reduce((sum, p) => sum + p.value, 0);

  const trend = report.trend;
  const trendPoints = trend.points;
  const weekly = trend.granularity === "WEEK";
  const labelOf = (key: string) => date(key);
  const keyOfDay = (day: string | null) => (day ? (weekly ? mondayOf(day) : day) : null);
  const markers = [
    { day: trend.windowOpensDay, label: t("trend.windowOpens") },
    { day: trend.windowClosesDay, label: t("trend.windowCloses") },
  ].flatMap((m) => {
    const key = keyOfDay(m.day);
    const index = key ? trendPoints.findIndex((p) => p.key === key) : -1;
    return index >= 0 ? [{ index, label: `${m.label}: ${m.day ? dateLong(m.day) : ""}` }] : [];
  });
  const pointName = (key: string) => (weekly ? t("trend.weekOf", { date: dateLong(key) }) : dateLong(key));
  const pointTitle = (p: (typeof trendPoints)[number]) => t("trend.pointTitle", { name: pointName(p.key), registrations: count(p.registrations), cancellations: count(p.cancellations), running: count(p.running) });

  // ---- table columns -----------------------------------------------------------------------------------------------------------
  const termColumns: ReportColumn<TermRowDto>[] = [
    { key: "term", header: t("tables.term"), label: t("tables.term"), strong: true, cell: (r) => `${r.term.code} — ${localizedTitle(r.term.nameEn, r.term.nameKm, locale)}` },
    { key: "window", header: t("tables.window"), label: t("tables.window"), cell: (r) => t(`window.${r.term.windowState}`) },
    { key: "sections", header: t("tables.sections"), label: t("tables.sections"), numeric: true, cell: (r) => count(r.publishedSections) },
    { key: "capacity", header: t("tables.capacity"), label: t("tables.capacity"), numeric: true, cell: (r) => count(r.capacity) },
    { key: "active", header: t("tables.active"), label: t("tables.active"), numeric: true, cell: (r) => count(r.active) },
    { key: "utilization", header: t("tables.utilization"), label: t("tables.utilization"), numeric: true, cell: (r) => percentCell(r.utilizationPercent) },
    { key: "cancelled", header: t("tables.cancelled"), label: t("tables.cancelled"), numeric: true, cell: (r) => count(r.cancelled) },
    { key: "students", header: t("tables.registeredStudents"), label: t("tables.registeredStudents"), numeric: true, cell: (r) => count(r.registeredStudents) },
    { key: "bbu", header: t("filters.bbu"), label: t("filters.bbu"), numeric: true, cell: (r) => count(r.activeBbu) },
    { key: "external", header: t("filters.external"), label: t("filters.external"), numeric: true, cell: (r) => count(r.activeExternal) },
  ];
  const courseColumns: ReportColumn<CourseRowDto>[] = [
    { key: "course", header: t("tables.course"), label: t("tables.course"), strong: true, cell: (r) => courseTitle(r) },
    { key: "sections", header: t("tables.sections"), label: t("tables.sections"), numeric: true, cell: (r) => count(r.sections) },
    { key: "capacity", header: t("tables.capacity"), label: t("tables.capacity"), numeric: true, cell: (r) => count(r.capacity) },
    { key: "active", header: t("tables.active"), label: t("tables.active"), numeric: true, cell: (r) => count(r.active) },
    { key: "utilization", header: t("tables.utilization"), label: t("tables.utilization"), numeric: true, cell: (r) => percentCell(r.utilizationPercent) },
    { key: "cancelled", header: t("tables.cancelled"), label: t("tables.cancelled"), numeric: true, cell: (r) => count(r.cancelled) },
    { key: "bbu", header: t("filters.bbu"), label: t("filters.bbu"), numeric: true, cell: (r) => count(r.activeBbu) },
    { key: "external", header: t("filters.external"), label: t("filters.external"), numeric: true, cell: (r) => count(r.activeExternal) },
  ];
  const departmentColumns: ReportColumn<DepartmentRowDto>[] = [
    { key: "department", header: t("tables.department"), label: t("tables.department"), strong: true, cell: (r) => departmentName(r) },
    { key: "students", header: t("tables.students"), label: t("tables.students"), numeric: true, cell: (r) => count(r.students) },
    { key: "registered", header: t("tables.registeredStudents"), label: t("tables.registeredStudents"), numeric: true, cell: (r) => count(r.registeredStudents) },
    { key: "active", header: t("tables.active"), label: t("tables.active"), numeric: true, cell: (r) => count(r.activeRegistrations) },
    { key: "cancelled", header: t("tables.cancelled"), label: t("tables.cancelled"), numeric: true, cell: (r) => count(r.cancelled) },
  ];

  /** A column header that sorts the section table (the first click sorts ascending, the next descending). */
  const sortHeader = (key: SectionSortKey, label: string) => {
    const current = query.table.sort === key;
    const nextDir = current && query.table.dir === "asc" ? "desc" : "asc";
    return (
      <Link href={`/admin/reports?${search({ sort: key, dir: nextDir, page: 1 })}#sections`} className="underline-offset-2 hover:underline" data-testid={`sort-${key}`}>
        {label}
        {current ? <span className="sr-only"> ({query.table.dir === "asc" ? t("tables.sortedAsc") : t("tables.sortedDesc")})</span> : null}
        {current ? <span aria-hidden="true"> {query.table.dir === "asc" ? "↑" : "↓"}</span> : null}
      </Link>
    );
  };
  const sectionColumns: ReportColumn<SectionReportRow>[] = [
    { key: "course", header: sortHeader("course", t("tables.course")), label: t("tables.course"), strong: true, cell: (r) => courseTitle({ code: r.courseCode, titleEn: r.courseTitleEn, titleKm: r.courseTitleKm }) },
    { key: "term", header: sortHeader("term", t("tables.term")), label: t("tables.term"), cell: (r) => r.termCode },
    { key: "section", header: t("tables.section"), label: t("tables.section"), cell: (r) => r.sectionCode },
    { key: "capacity", header: t("tables.capacity"), label: t("tables.capacity"), numeric: true, cell: (r) => count(r.capacity) },
    { key: "active", header: sortHeader("active", t("tables.registered")), label: t("tables.registered"), numeric: true, cell: (r) => count(r.active) },
    ...(hasStudentFilter ? [{ key: "group", header: t("tables.inGroup"), label: t("tables.inGroup"), numeric: true, cell: (r: SectionReportRow) => count(r.activeInGroup) }] : []),
    { key: "left", header: sortHeader("seatsLeft", t("tables.seatsLeft")), label: t("tables.seatsLeft"), numeric: true, cell: (r) => count(r.seatsLeft) },
    { key: "used", header: sortHeader("utilization", t("tables.utilization")), label: t("tables.utilization"), numeric: true, cell: (r) => percentCell(r.utilizationPercent) },
    {
      key: "status",
      header: t("tables.status"),
      label: t("tables.status"),
      cell: (r) => {
        const { variant, icon: Icon } = STATUS_BADGE[r.status];
        return (
          <Badge variant={variant} data-testid={`status-${r.status}`}>
            <Icon aria-hidden="true" className="size-3.5" />
            {t(`seatStatus.${r.status}`)}
          </Badge>
        );
      },
    },
    { key: "schedule", header: t("tables.schedule"), label: t("tables.schedule"), cell: (r) => (r.scheduled ? t("tables.scheduled") : t("tables.notScheduled")) },
  ];

  // The address already asks something of the section table (a link was shared, or a page was reloaded), so a phone opens it.
  const { flag, sort, dir, page, pageSize } = query.table;
  const tableChosen = flag !== null || sort !== "course" || dir !== "asc" || page !== 1 || pageSize !== 10;

  const flagLabel = (flag: SectionFlag | null) => (flag === null ? t("flags.ALL") : t(`flags.${flag}`));
  const flagCount = (flag: SectionFlag | null) =>
    flag === null ? summary.publishedSections : flag === "FULL" ? attention.full : flag === "NEARLY_FULL" ? attention.nearlyFull : flag === "AVAILABLE" ? attention.available : flag === "EMPTY" ? attention.empty : attention.unscheduled;

  const exportHref = (name: "sections" | "courses" | "trend") => `/api/admin/reports/export?report=${name}${search({ page: 1 }, name === "sections") ? `&${search({ page: 1 }, name === "sections")}` : ""}`;

  const pointsLabel = trendPoints.length === 0 ? "" : t("trend.range", { from: dateLong(trendPoints[0]!.key), to: dateLong(trendPoints.at(-1)!.key), unit: weekly ? t("trend.perWeek") : t("trend.perDay") });

  // ---- the page ------------------------------------------------------------------------------------------------------------
  return (
    <div className="space-y-5 md:space-y-8">
      <AdminPageHeader title={t("title")} description={t("description")} />

      <ReportFilters options={report.options} selection={selection} query={query} />

      <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]" data-testid="report-context">
        {term ? (
          <>
            <span className="font-medium text-foreground">
              {term.code} — {localizedTitle(term.nameEn, term.nameKm, locale)}
            </span>{" "}
            · {dateLong(term.startDate)} – {dateLong(term.endDate)} · {t("context.registration")}: {t(`window.${term.windowState}`)}
          </>
        ) : (
          <span className="font-medium text-foreground">{t("context.allTerms")}</span>
        )}
      </p>

      <section aria-labelledby="report-kpi-heading" className="space-y-3">
        <h2 id="report-kpi-heading" className="text-lg font-semibold">
          {t("kpi.heading")}
        </h2>
        <dl className="grid grid-cols-2 gap-2.5 sm:gap-3 xl:grid-cols-4" data-testid="report-kpis">
          {kpis.map(({ key, icon, label, value, detail }, index) => (
            <AdminStatCard key={key} icon={icon} label={label} value={value} detail={detail} testId={`report-kpi-${key}`} index={index} compact />
          ))}
        </dl>
        {summary.activeRegistrations === 0 && summary.cancelledRegistrations === 0 ? (
          <p className="rounded-lg border bg-card px-4 py-3 text-sm text-muted-foreground" data-testid="report-no-data">
            {t("empty.noRegistrations")}
          </p>
        ) : null}
      </section>

      <section aria-labelledby="report-attention-heading" className="space-y-3" data-testid="report-attention">
        <div>
          <h2 id="report-attention-heading" className="text-lg font-semibold">
            {t("attention.heading")}
          </h2>
          <p className="text-sm text-muted-foreground">{t("attention.hint")}</p>
        </div>
        <ul className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          {(["FULL", "NEARLY_FULL", "EMPTY", "UNSCHEDULED"] as const).map((flag) => (
            <li key={flag}>
              <Link href={`/admin/reports?${search({ flag, page: 1 })}#sections`} className="flex min-h-11 items-center justify-between gap-2 rounded-full border border-border bg-card px-4 text-sm font-medium outline-none hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring" data-testid={`attention-${flag}`}>
                {t(`flags.${flag}`)}
                <span className="rounded-full bg-secondary px-2 py-0.5 text-xs tabular-nums">{count(flagCount(flag))}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="report-charts-heading" className="space-y-3">
        <h2 id="report-charts-heading" className="text-lg font-semibold">
          {t("charts.heading")}
        </h2>
        <div className="grid items-start gap-2.5 md:gap-4 xl:grid-cols-2">
          <ChartFigure
            testId="chart-course"
            openOnPhone
            title={t("charts.course.title")}
            description={rankedCourses.length > COURSE_BARS ? t("charts.course.descriptionTop", { count: COURSE_BARS }) : t("charts.course.description")}
            tableLabel={t("charts.viewTable")}
            table={<ReportTable caption={t("charts.course.title")} columns={courseColumns} rows={report.courses} rowKey={(r) => r.courseId} testId="chart-course-rows" empty={t("charts.empty")} />}
          >
            {rankedCourses.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("charts.empty")}</p>
            ) : (
              <RankedBars
                ariaLabel={t("charts.course.title")}
                max={100}
                testId="chart-course-bars"
                items={rankedCourses.slice(0, COURSE_BARS).map((c) => ({
                  id: c.courseId,
                  label: courseTitle(c),
                  value: c.utilizationPercent,
                  valueText: percent(c.utilizationPercent),
                  title: t("charts.course.tooltip", { course: courseTitle(c), filled: count(c.filledSeats), capacity: count(c.capacity) }),
                }))}
              />
            )}
          </ChartFigure>

          {/* Beside both of the bar charts, so no hole is left under the shorter one. */}
          <div className="grid min-w-0 gap-2.5 md:gap-4 xl:row-span-2">
            <ChartFigure
              testId="chart-type"
              title={t("charts.type.title")}
              description={t("charts.type.description")}
              tableLabel={t("charts.viewTable")}
              legend={<Legend testId="chart-type-legend" items={report.types.map((r, i) => ({ id: r.type, label: typeName(r.type), slot: (i + 1) as 1 | 2, valueText: `${count(r.active)} (${share(r.active, typeTotal)})` }))} />}
              table={
                <ReportTable
                  caption={t("charts.type.title")}
                  columns={[
                    { key: "type", header: t("tables.type"), label: t("tables.type"), strong: true, cell: (r) => typeName(r.type) },
                    { key: "students", header: t("tables.students"), label: t("tables.students"), numeric: true, cell: (r) => count(r.students) },
                    { key: "registered", header: t("tables.registeredStudents"), label: t("tables.registeredStudents"), numeric: true, cell: (r) => count(r.registeredStudents) },
                    { key: "active", header: t("tables.active"), label: t("tables.active"), numeric: true, cell: (r) => count(r.active) },
                    { key: "cancelled", header: t("tables.cancelled"), label: t("tables.cancelled"), numeric: true, cell: (r) => count(r.cancelled) },
                  ]}
                  rows={report.types}
                  rowKey={(r) => r.type}
                  testId="chart-type-rows"
                  empty={t("charts.empty")}
                />
              }
            >
              {typeTotal === 0 ? (
                <p className="text-sm text-muted-foreground">{t("charts.empty")}</p>
              ) : (
                <SegmentedBar
                  testId="chart-type-bar"
                  ariaLabel={`${t("charts.type.title")}: ${report.types.map((r) => `${typeName(r.type)} ${count(r.active)} (${share(r.active, typeTotal)})`).join(", ")}`}
                  segments={report.types.map((r, i) => ({ id: r.type, label: typeName(r.type), value: r.active, slot: (i + 1) as 1 | 2, valueText: `${count(r.active)} (${share(r.active, typeTotal)})` }))}
                />
              )}
            </ChartFigure>

            <ChartFigure
              testId="chart-status"
              title={t("charts.status.title")}
              description={t("charts.status.description")}
              tableLabel={t("charts.viewTable")}
              legend={<Legend testId="chart-status-legend" items={statusParts.map((p) => ({ id: p.id, label: p.label, slot: p.slot, valueText: count(p.value) }))} />}
              table={
                <ReportTable
                  caption={t("charts.status.title")}
                  columns={[
                    { key: "status", header: t("tables.status"), label: t("tables.status"), strong: true, cell: (r: (typeof statusParts)[number]) => r.label },
                    { key: "count", header: t("tables.registrations"), label: t("tables.registrations"), numeric: true, cell: (r) => count(r.value) },
                  ]}
                  rows={statusParts}
                  rowKey={(r) => r.id}
                  testId="chart-status-rows"
                  empty={t("charts.empty")}
                />
              }
            >
              {statusTotal === 0 ? (
                <p className="text-sm text-muted-foreground">{t("charts.empty")}</p>
              ) : (
                <SegmentedBar
                  testId="chart-status-bar"
                  ariaLabel={`${t("charts.status.title")}: ${statusParts.map((p) => `${p.label} ${count(p.value)}`).join(", ")}`}
                  segments={statusParts.map((p) => ({ id: p.id, label: p.label, value: p.value, slot: p.slot, valueText: count(p.value) }))}
                />
              )}
              <p className="text-sm text-muted-foreground">{t("charts.status.sources", { self: count(report.status.newBySelfService), admin: count(report.status.newByAdmin) })}</p>
            </ChartFigure>
          </div>

          <ChartFigure
            testId="chart-department"
            title={t("charts.department.title")}
            description={t("charts.department.description")}
            tableLabel={t("charts.viewTable")}
            table={<ReportTable caption={t("charts.department.title")} columns={departmentColumns} rows={report.departments} rowKey={(r) => r.departmentId ?? "none"} testId="chart-department-rows" empty={t("charts.empty")} />}
          >
            {report.departments.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("charts.empty")}</p>
            ) : (
              <RankedBars
                ariaLabel={t("charts.department.title")}
                max={maxDepartment}
                testId="chart-department-bars"
                items={report.departments.map((d) => ({
                  id: d.departmentId ?? "none",
                  label: departmentName(d),
                  value: d.activeRegistrations,
                  valueText: count(d.activeRegistrations),
                  title: t("charts.department.tooltip", { department: departmentName(d), active: count(d.activeRegistrations), students: count(d.registeredStudents) }),
                }))}
              />
            )}
          </ChartFigure>
        </div>
      </section>

      <section aria-labelledby="report-trend-heading" className="space-y-3" data-testid="report-trend">
        <PhoneCollapse titleId="report-trend-heading" title={t("trend.heading")} description={t("trend.hint")} testId="report-trend">
          {trendPoints.length === 0 ? (
            <p className="rounded-lg border bg-card px-4 py-6 text-center text-sm text-muted-foreground" data-testid="trend-empty">
              {t("trend.empty")}
            </p>
          ) : (
            <>
              <p className="text-sm text-muted-foreground" data-testid="trend-range">
                {pointsLabel}
                {markers.length > 0 ? ` · ${t("trend.markersNote")}` : ""}
              </p>
              <div className="grid items-start gap-2.5 md:gap-4 xl:grid-cols-2">
                <ChartFigure
                  testId="chart-trend-columns"
                  openOnPhone
                  title={t("trend.columnsTitle", { unit: weekly ? t("trend.perWeek") : t("trend.perDay") })}
                  tableLabel={t("charts.viewTable")}
                  legend={<Legend items={[{ id: "new", label: t("trend.newRegistrations"), slot: 1 }, { id: "cancelled", label: t("trend.cancellations"), slot: 2 }]} />}
                  table={
                    <ReportTable
                      caption={t("trend.columnsTitle", { unit: weekly ? t("trend.perWeek") : t("trend.perDay") })}
                      columns={[
                        { key: "day", header: weekly ? t("trend.weekStarting") : t("trend.day"), label: weekly ? t("trend.weekStarting") : t("trend.day"), strong: true, cell: (p: (typeof trendPoints)[number]) => dateLong(p.key) },
                        { key: "new", header: t("trend.newRegistrations"), label: t("trend.newRegistrations"), numeric: true, cell: (p) => count(p.registrations) },
                        { key: "cancelled", header: t("trend.cancellations"), label: t("trend.cancellations"), numeric: true, cell: (p) => count(p.cancellations) },
                        { key: "running", header: t("trend.runningTotal"), label: t("trend.runningTotal"), numeric: true, cell: (p) => count(p.running) },
                      ]}
                      rows={trendPoints}
                      rowKey={(p) => p.key}
                      testId="chart-trend-rows"
                      empty={t("trend.empty")}
                    />
                  }
                >
                  <TrendColumns testId="chart-trend-columns-svg" points={trendPoints} markers={markers} pointTitle={pointTitle} labelOf={labelOf} ariaLabel={t("trend.columnsAria", { range: pointsLabel })} />
                </ChartFigure>

                <ChartFigure
                  testId="chart-trend-line"
                  openOnPhone
                  title={t("trend.lineTitle")}
                  description={t("trend.lineDescription")}
                  tableLabel={t("charts.viewTable")}
                  table={<p className="text-sm text-muted-foreground">{t("trend.lineTableNote")}</p>}
                >
                  <TrendLine testId="chart-trend-line-svg" points={trendPoints} markers={markers} pointTitle={pointTitle} labelOf={labelOf} ariaLabel={t("trend.lineAria", { total: count(trendPoints.at(-1)!.running), range: pointsLabel })} />
                </ChartFigure>
              </div>
            </>
          )}
        </PhoneCollapse>
      </section>

      <section aria-labelledby="report-terms-heading" className="space-y-3">
        <PhoneCollapse titleId="report-terms-heading" title={t("tables.termsHeading")} description={t("tables.termsHint")} testId="report-terms">
          <ReportTable caption={t("tables.termsHeading")} columns={termColumns} rows={report.termComparison} rowKey={(r) => r.term.id} testId="table-terms" empty={t("charts.empty")} />
        </PhoneCollapse>
      </section>

      <section aria-labelledby="report-courses-heading" className="space-y-3">
        <PhoneCollapse titleId="report-courses-heading" title={t("tables.coursesHeading")} testId="report-courses">
          <ReportTable caption={t("tables.coursesHeading")} columns={courseColumns} rows={report.courses} rowKey={(r) => r.courseId} testId="table-courses" empty={t("charts.empty")} />
        </PhoneCollapse>
      </section>

      <section id="sections" aria-labelledby="report-sections-heading" className="scroll-mt-4 space-y-3">
        <PhoneCollapse
          titleId="report-sections-heading"
          title={t("tables.sectionsHeading")}
          description={hasStudentFilter ? t("tables.sectionsHintGroup") : t("tables.sectionsHint")}
          defaultOpen={tableChosen}
          anchor="sections"
          testId="report-sections"
        >
          <nav aria-label={t("flags.label")} className="flex flex-wrap gap-2" data-testid="section-flags">
            {FLAG_ORDER.map((flag) => {
              const current = query.table.flag === flag;
              return (
                <Link
                  key={flag ?? "ALL"}
                  href={`/admin/reports?${search({ flag, page: 1 })}#sections`}
                  aria-current={current ? "page" : undefined}
                  data-testid={`flag-${flag ?? "ALL"}`}
                  className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring ${current ? "border-primary bg-accent text-accent-foreground" : "border-border bg-card text-muted-foreground hover:text-foreground"}`}
                >
                  {flagLabel(flag)}
                  <span className="rounded-full bg-secondary px-2 py-0.5 text-xs tabular-nums text-secondary-foreground">{count(flagCount(flag))}</span>
                </Link>
              );
            })}
          </nav>
          <ReportTable caption={t("tables.sectionsHeading")} columns={sectionColumns} rows={report.sections.rows} rowKey={(r) => r.sectionId} testId="table-sections" empty={query.table.flag ? t("tables.sectionsEmptyFiltered") : t("charts.empty")} />
          <Pagination
            page={report.sections.page}
            pageCount={report.sections.pageCount}
            hrefFor={(page) => `/admin/reports?${search({ page })}#sections`}
            labels={{ navigation: t("pagination.label"), previous: t("pagination.previous"), next: t("pagination.next"), position: t("pagination.position", { page: report.sections.page, count: report.sections.pageCount }) }}
          />
        </PhoneCollapse>
      </section>

      <section aria-labelledby="report-export-heading" className="space-y-3" data-testid="report-exports">
        <PhoneCollapse titleId="report-export-heading" title={t("export.heading")} description={t("export.hint")} testId="report-export">
          <ul className="flex flex-wrap gap-3">
            {(["sections", "courses", "trend"] as const).map((name) => (
              <li key={name}>
                {/* A plain link to the download address: the browser saves the file; it is not a page. */}
                <Button asChild variant="outline">
                  <a href={exportHref(name)} download data-testid={`export-${name}`}>
                    <Download aria-hidden="true" />
                    {t(`export.${name}`)}
                  </a>
                </Button>
              </li>
            ))}
          </ul>
        </PhoneCollapse>
      </section>
    </div>
  );
}
