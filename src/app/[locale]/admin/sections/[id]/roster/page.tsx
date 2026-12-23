import type { Metadata } from "next";
import { Armchair, Ban, CircleCheck, CircleDashed, TriangleAlert, UserCheck, UserX, Users, type LucideIcon } from "lucide-react";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { AdminPageHeader } from "@/components/layout/admin-page-header";
import { AdminStatCard } from "@/components/layout/admin-stat-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/user-avatar";
import { localizedTitle } from "@/domain/catalog";
import { seatStatus, type SeatStatus } from "@/domain/reports";
import { cambodiaMomentFormat } from "@/domain/timezone";
import { SECTION_STATUS_VARIANT } from "@/features/catalog/section-status";
import { SectionTabs } from "@/features/gradebook/components/section-tabs";
import { getSectionRosterView, type RosterRowDto } from "@/features/registration/admin";
import { RegistrationError } from "@/features/registration/errors";
import { ReportTable, type ReportColumn } from "@/features/reports/components/report-table";
import { Link } from "@/i18n/navigation";
import { requireAdmin } from "@/server/session";

// The same four states, icons and colours the Reports page uses for a section's seats (the rule itself is the domain's seatStatus).
const SEAT_BADGE: Record<SeatStatus, { variant: "destructive" | "warning" | "success" | "secondary"; icon: LucideIcon }> = {
  FULL: { variant: "destructive", icon: Ban },
  NEARLY_FULL: { variant: "warning", icon: TriangleAlert },
  AVAILABLE: { variant: "success", icon: CircleCheck },
  EMPTY: { variant: "secondary", icon: CircleDashed },
};

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "roster" });
  return { title: t("title") };
}

// Rendered on every request: it lists who is registered right now, so it must never come from a cache.
export default async function SectionRosterPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  // Administrators only. The data function checks the role in the database again, so this page never depends on this check alone.
  const admin = await requireAdmin();
  const t = await getTranslations("roster");
  const tcat = await getTranslations("catalog");
  const tstu = await getTranslations("students");
  const trep = await getTranslations("reports");
  const format = await getFormatter();

  let view;
  try {
    view = await getSectionRosterView(admin.id, id);
  } catch (error) {
    // An unknown or malformed section id is a real 404 (with this section's own, translated, not-found page).
    if (error instanceof RegistrationError && error.code === "NOT_FOUND") notFound();
    throw error;
  }
  const { section, students, history } = view;

  const moment = (iso: string) => format.dateTime(new Date(iso), cambodiaMomentFormat(locale));
  const count = (n: number) => format.number(n);
  const published = section.status === "PUBLISHED";
  const seats = seatStatus(section.activeRegistrations, section.capacity);
  const courseTitle = localizedTitle(section.course.titleEn, section.course.titleKm, locale);
  const termName = localizedTitle(section.term.nameEn, section.term.nameKm, locale);
  const fillPercent = section.capacity > 0 ? Math.min(100, (section.activeRegistrations / section.capacity) * 100) : 0;

  const typeBadge = (row: RosterRowDto) => (row.studentType ? <Badge variant="outline">{tstu(`type.${row.studentType}`)}</Badge> : <span className="text-muted-foreground">—</span>);
  const nameLink = (row: RosterRowDto) => (
    <span className="flex min-w-0 items-center gap-2.5">
      <UserAvatar userId={row.studentId} name={row.name} photoFile={row.photoFile} size="xs" />
      <Link href={`/admin/students/${row.studentId}`} className="min-w-0 underline-offset-2 hover:underline [overflow-wrap:anywhere]" data-testid="roster-student-link">
        {row.name}
      </Link>
    </span>
  );
  const idCell = (row: RosterRowDto) => <span className="font-mono text-sm">{row.systemStudentId ?? "—"}</span>;
  const departmentCell = (row: RosterRowDto) => row.department ?? <span className="text-muted-foreground">{t("noDepartment")}</span>;

  const activeColumns: ReportColumn<RosterRowDto>[] = [
    { key: "id", header: t("columns.studentId"), label: t("columns.studentId"), cell: idCell },
    { key: "name", header: t("columns.name"), label: t("columns.name"), strong: true, cell: nameLink },
    { key: "type", header: t("columns.type"), label: t("columns.type"), cell: typeBadge },
    { key: "department", header: t("columns.department"), label: t("columns.department"), cell: departmentCell },
    {
      key: "status",
      header: t("columns.status"),
      label: t("columns.status"),
      cell: (row) => (
        <Badge variant="success" data-testid="roster-status">
          <UserCheck aria-hidden="true" className="size-3.5" />
          {tstu(`registrations.status.${row.status}`)}
        </Badge>
      ),
    },
    { key: "registered", header: t("columns.registered"), label: t("columns.registered"), cell: (row) => moment(row.registeredAt) },
  ];
  const historyColumns: ReportColumn<RosterRowDto>[] = [
    { key: "id", header: t("columns.studentId"), label: t("columns.studentId"), cell: idCell },
    { key: "name", header: t("columns.name"), label: t("columns.name"), strong: true, cell: nameLink },
    { key: "type", header: t("columns.type"), label: t("columns.type"), cell: typeBadge },
    {
      key: "status",
      header: t("columns.status"),
      label: t("columns.status"),
      cell: (row) => (
        <Badge variant="secondary" data-testid="roster-status">
          <UserX aria-hidden="true" className="size-3.5" />
          {tstu(`registrations.status.${row.status}`)}
        </Badge>
      ),
    },
    { key: "reason", header: t("columns.reason"), label: t("columns.reason"), cell: (row) => (row.cancelReason ? tstu(`registrations.cancelReason.${row.cancelReason}`) : "—") },
    { key: "cancelledAt", header: t("columns.cancelledOn"), label: t("columns.cancelledOn"), cell: (row) => (row.cancelledAt ? moment(row.cancelledAt) : "—") },
  ];

  const SeatIcon = SEAT_BADGE[seats].icon;

  return (
    <div className="space-y-8">
      <AdminPageHeader
        eyebrow={`${section.course.code} · ${section.term.code} · ${section.sectionCode}`}
        title={t("title")}
        description={t("description")}
        action={
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <Link href="/admin/sections">{t("backToSections")}</Link>
            </Button>
            <Button asChild>
              <Link href={`/admin/sections/${section.id}`} data-testid="roster-open-section">
                {t("openSection")}
              </Link>
            </Button>
          </div>
        }
      />

      {/* Only a published section has attendance and scores. */}
      {published ? <SectionTabs area="admin" sectionId={section.id} current="students" /> : null}

      <section aria-labelledby="roster-section-heading" className="space-y-4" data-testid="roster-section">
        <div className="rounded-xl border border-border bg-card p-4 shadow-[var(--shadow-admin)] sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 id="roster-section-heading" className="text-lg font-semibold [overflow-wrap:anywhere]">
                <span data-testid="roster-course">
                  {section.course.code} {courseTitle}
                </span>
              </h2>
              <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
                {tcat("fields.term")}: <span data-testid="roster-term">{section.term.code} — {termName}</span>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={SECTION_STATUS_VARIANT[section.status]} data-testid="roster-section-status">
                {tcat(`status.${section.status}`)}
              </Badge>
              {published ? (
                <Badge variant={SEAT_BADGE[seats].variant} data-testid="roster-seat-status">
                  <SeatIcon aria-hidden="true" className="size-3.5" />
                  {trep(`seatStatus.${seats}`)}
                </Badge>
              ) : null}
            </div>
          </div>

          <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 text-sm" data-testid="roster-details">
            <div>
              <dt className="text-muted-foreground">{tcat("fields.sectionCode")}</dt>
              <dd className="font-medium" data-testid="roster-section-code">
                {section.sectionCode}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">{t("instructor")}</dt>
              <dd className="font-medium [overflow-wrap:anywhere]" data-testid="roster-instructor">
                {section.instructorName ?? <span className="font-normal text-muted-foreground">{t("noInstructor")}</span>}
              </dd>
            </div>
          </dl>
        </div>

        <dl className="grid grid-cols-2 gap-2.5 max-sm:[&>:first-child]:col-span-full sm:grid-cols-3 sm:gap-3" data-testid="roster-stats">
          <AdminStatCard icon={Armchair} label={tcat("fields.capacity")} value={count(section.capacity)} compact testId="roster-stat-capacity" />
          <AdminStatCard icon={Users} label={t("activeRegistrations")} value={count(section.activeRegistrations)} detail={t("activeHint")} testId="roster-stat-active" index={1} compact />
          <AdminStatCard
            icon={CircleCheck}
            label={t("seatsLeft")}
            value={published ? count(section.seatsRemaining) : "—"}
            detail={published ? undefined : section.status === "DRAFT" ? t("noSeatsDraft") : t("noSeatsCancelled")}
            testId="roster-stat-remaining"
            index={2}
            compact
          />
        </dl>

        {published && section.capacity > 0 ? (
          <div
            role="progressbar"
            aria-label={t("fill", { active: count(section.activeRegistrations), capacity: count(section.capacity) })}
            aria-valuemin={0}
            aria-valuemax={section.capacity}
            aria-valuenow={Math.min(section.activeRegistrations, section.capacity)}
            className="h-2.5 overflow-hidden rounded-full bg-chart-1/15"
            data-testid="roster-meter"
          >
            <div className="h-full rounded-e-[4px] bg-chart-1" style={{ width: `${fillPercent}%` }} />
          </div>
        ) : null}
      </section>

      <section aria-labelledby="roster-students-heading" className="space-y-3" data-testid="roster-students-section">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="roster-students-heading" className="text-lg font-semibold">
            {t("studentsHeading")}
          </h2>
          <p className="text-sm text-muted-foreground" data-testid="roster-count">
            {t("activeCount", { count: count(students.length) })}
          </p>
        </div>
        {students.length === 0 ? (
          <div className="space-y-3 rounded-xl border border-border bg-card px-4 py-10 text-center shadow-[var(--shadow-admin)]" data-testid="roster-empty">
            <p className="font-medium">{t("empty.title")}</p>
            <p className="mx-auto max-w-prose text-sm text-muted-foreground">{published ? t("empty.hint") : t("empty.hintNotPublished")}</p>
            <Button asChild variant="outline">
              <Link href="/admin/students">{t("empty.openStudents")}</Link>
            </Button>
          </div>
        ) : (
          <ReportTable caption={t("studentsCaption")} columns={activeColumns} rows={students} rowKey={(r) => r.registrationId} testId="roster-students" empty={t("empty.title")} />
        )}
      </section>

      {history.length > 0 ? (
        <section aria-labelledby="roster-history-heading" className="space-y-3" data-testid="roster-history">
          <div>
            <h2 id="roster-history-heading" className="text-lg font-semibold">
              {t("historyHeading")} <span className="text-base font-normal text-muted-foreground">({count(history.length)})</span>
            </h2>
            <p className="text-sm text-muted-foreground">{t("historyHint")}</p>
          </div>
          <ReportTable caption={t("historyCaption")} columns={historyColumns} rows={history} rowKey={(r) => r.registrationId} testId="roster-history-table" empty={t("historyHint")} />
        </section>
      ) : null}
    </div>
  );
}
