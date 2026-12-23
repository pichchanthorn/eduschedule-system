import type { Metadata } from "next";
import { Layers } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Badge } from "@/components/ui/badge";
import { localizedTitle } from "@/domain/catalog";
import { CourseCode } from "@/features/catalog/components/course-code";
import { SECTION_STATUS_VARIANT } from "@/features/catalog/section-status";
import { ActivityPanel } from "@/features/dashboard/components/activity-panel";
import { AttentionPanel } from "@/features/dashboard/components/attention-panel";
import { CoursesPanel } from "@/features/dashboard/components/courses-panel";
import { DepartmentsPanel } from "@/features/dashboard/components/departments-panel";
import { DashboardHero } from "@/features/dashboard/components/hero";
import { KpiCards } from "@/features/dashboard/components/kpi-cards";
import { Panel } from "@/features/dashboard/components/panel";
import { PanelLink } from "@/features/dashboard/components/panel-link";
import { SeatsFilledPanel } from "@/features/dashboard/components/seats-filled-panel";
import { SeatsPanel } from "@/features/dashboard/components/seats-panel";
import { TrendPanel } from "@/features/dashboard/components/trend-panel";
import { WeekPanel } from "@/features/dashboard/components/week-panel";
import { getDashboard } from "@/features/dashboard/dashboard";
import { listActivities } from "@/features/students/activity-log";
import { parseActivityQuery } from "@/features/students/activity-query";
import { Link } from "@/i18n/navigation";
import { requireAdmin } from "@/server/session";

/** How many records the "Recent activity" panel shows. */
const ACTIVITY_ROWS = 6;

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "admin" });
  return { title: t("title") };
}

export default async function AdminHomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const admin = await requireAdmin();

  const t = await getTranslations("admin");
  const tcat = await getTranslations("catalog");
  // Every figure below is counted from the database (see getDashboard and getAdminOverview for what each one means).
  const [dashboard, activity] = await Promise.all([getDashboard(admin.id), listActivities(admin.id, { ...parseActivityQuery({}), pageSize: ACTIVITY_ROWS })]);
  const { overview, now, today, term } = dashboard;

  return (
    <div className="space-y-3 sm:space-y-4">
      <DashboardHero name={admin.name} now={now} banner={dashboard.banner} locale={locale} />
      <KpiCards overview={overview} instructors={dashboard.instructors} />

      <div className="grid gap-3 sm:gap-4 lg:grid-cols-2 xl:grid-cols-6">
        <TrendPanel days={dashboard.days} className="xl:col-span-4" />
        <AttentionPanel items={dashboard.attention} className="xl:col-span-2" />
        <CoursesPanel rows={dashboard.courses} term={term} locale={locale} className="xl:col-span-2" />
        <DepartmentsPanel departments={dashboard.departments} total={overview.students.total} className="xl:col-span-2" />
        <SeatsFilledPanel {...overview.seats} className="lg:col-span-2" />
        <SeatsPanel rows={dashboard.seats} term={term} locale={locale} className="xl:col-span-4" />
        <WeekPanel week={dashboard.week} term={term} today={today} locale={locale} className="xl:col-span-2" />
        <ActivityPanel rows={activity.rows} now={now} className="xl:col-span-3" />

        {/* Only when there are sections to show: nothing is invented to fill the space. */}
        {overview.recentSections.length > 0 ? (
          <Panel id="dash-recent" icon={Layers} title={t("recent.heading")} action={<PanelLink href="/admin/sections">{t("recent.viewAll")}</PanelLink>} className="xl:col-span-3" testId="admin-recent-sections">
            <ul className="-mx-2 -my-1">
              {overview.recentSections.map((section) => (
                <li key={section.id} className="max-sm:nth-[n+4]:hidden" data-testid="admin-recent-section">
                  <Link href={`/admin/sections/${section.id}`} className="flex items-center justify-between gap-3 rounded-2xl p-2 outline-none transition-colors hover:bg-white focus-visible:ring-2 focus-visible:ring-ring">
                    <span className="min-w-0 text-sm">
                      <span className="flex flex-wrap items-center gap-x-2">
                        <CourseCode code={section.course.code} />
                        <span className="font-medium">{section.sectionCode}</span>
                        <span className="text-xs text-muted-foreground">{section.term.code}</span>
                      </span>
                      <span className="mt-1 block truncate text-xs text-muted-foreground">{localizedTitle(section.course.titleEn, section.course.titleKm, locale)}</span>
                    </span>
                    <Badge variant={SECTION_STATUS_VARIANT[section.status]}>{tcat(`status.${section.status}`)}</Badge>
                  </Link>
                </li>
              ))}
            </ul>
          </Panel>
        ) : null}
      </div>
    </div>
  );
}
