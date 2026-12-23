import type { Metadata } from "next";
import { Armchair, BarChart3, BookOpen, CalendarRange, Layers, ListChecks, UserPlus, Users, type LucideIcon } from "lucide-react";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { AdminPageHeader } from "@/components/layout/admin-page-header";
import { AdminStatCard } from "@/components/layout/admin-stat-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { localizedTitle } from "@/domain/catalog";
import { CourseCode } from "@/features/catalog/components/course-code";
import { getAdminOverview } from "@/features/catalog/overview";
import { Legend, SegmentedBar } from "@/features/reports/components/charts";
import { SECTION_STATUS_VARIANT } from "@/features/catalog/section-status";
import { Link } from "@/i18n/navigation";
import { toneAt } from "@/lib/tone";
import { cn } from "@/lib/utils";
import { requireAdmin } from "@/server/session";

// The four quick actions. Each one goes to a page that already exists; the description is the tool's own.
const QUICK_ACTIONS: readonly {
  key: "students" | "courses" | "terms" | "sections";
  action: "addStudent" | "createCourse" | "createTerm" | "createSection";
  href: string;
  icon: LucideIcon;
}[] = [
  { key: "students", action: "addStudent", href: "/admin/students/new", icon: UserPlus },
  { key: "courses", action: "createCourse", href: "/admin/courses/new", icon: BookOpen },
  { key: "terms", action: "createTerm", href: "/admin/terms/new", icon: CalendarRange },
  { key: "sections", action: "createSection", href: "/admin/sections/new", icon: Layers },
];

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
  const treports = await getTranslations("reports");
  const format = await getFormatter();
  // Every figure below is counted from the database (see getAdminOverview for what each one means).
  const overview = await getAdminOverview(admin.id);

  const stats = [
    {
      key: "students",
      icon: Users,
      label: t("stats.students"),
      value: String(overview.students.total),
      detail: t("stats.studentsDetail", { bbu: overview.students.bbu, external: overview.students.external }),
    },
    { key: "courses", icon: BookOpen, label: t("stats.courses"), value: String(overview.courses), detail: undefined },
    {
      key: "published-sections",
      icon: Layers,
      label: t("stats.publishedSections"),
      value: String(overview.sections.published),
      detail: t("stats.sectionsDetail", { draft: overview.sections.draft, cancelled: overview.sections.cancelled }),
    },
    {
      key: "active-registrations",
      icon: ListChecks,
      label: t("stats.activeRegistrations"),
      value: String(overview.activeRegistrations),
      detail: t("stats.activeRegistrationsDetail"),
    },
    {
      key: "seats",
      icon: Armchair,
      label: t("stats.seats"),
      value: t("stats.seatsValue", { filled: overview.seats.filled, capacity: overview.seats.capacity }),
      detail: t("stats.seatsDetail"),
    },
    {
      key: "terms",
      icon: CalendarRange,
      label: t("stats.terms"),
      value: String(overview.terms.total),
      detail: t("stats.termsDetail", { open: overview.terms.registrationOpen }),
    },
  ];

  // Each chart splits one of the totals above into its parts, so it needs no query of its own. One with nothing to show is left out.
  const charts = [
    {
      key: "seats",
      title: t("charts.seats"),
      parts: [
        { id: "filled", label: t("charts.filled"), value: overview.seats.filled },
        { id: "free", label: t("charts.free"), value: Math.max(0, overview.seats.capacity - overview.seats.filled) },
      ],
    },
    {
      key: "students",
      title: t("charts.students"),
      parts: [
        { id: "bbu", label: treports("filters.bbu"), value: overview.students.bbu },
        { id: "external", label: treports("filters.external"), value: overview.students.external },
      ],
    },
    {
      key: "sections",
      title: t("charts.sections"),
      parts: [
        { id: "published", label: tcat("status.PUBLISHED"), value: overview.sections.published },
        { id: "draft", label: tcat("status.DRAFT"), value: overview.sections.draft },
        { id: "cancelled", label: tcat("status.CANCELLED"), value: overview.sections.cancelled },
      ],
    },
  ]
    .map((chart) => ({
      ...chart,
      parts: chart.parts.map((part, i) => ({ ...part, slot: part.id === "free" ? ("rest" as const) : ((i + 1) as 1 | 2 | 3), valueText: format.number(part.value) })),
    }))
    .filter((chart) => chart.parts.some((part) => part.value > 0));

  return (
    <div className="space-y-8">
      <AdminPageHeader eyebrow={t("welcome", { name: admin.name })} title={t("title")} description={t("subtitle")} />

      <section aria-labelledby="admin-stats-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="admin-stats-heading" className="text-lg font-semibold">
            {t("stats.heading")}
          </h2>
          <Button asChild variant="outline" size="sm">
            <Link href="/admin/reports" data-testid="admin-reports-link">
              <BarChart3 aria-hidden="true" />
              {treports("dashboardLink")}
            </Link>
          </Button>
        </div>
        <dl className="grid grid-cols-2 gap-2.5 sm:gap-3 xl:grid-cols-3" data-testid="admin-stats">
          {stats.map(({ key, icon, label, value, detail }, index) => (
            <AdminStatCard key={key} icon={icon} label={label} value={value} detail={detail} testId={`admin-stat-${key}`} index={index} compact />
          ))}
        </dl>
      </section>

      {charts.length > 0 ? (
        <section aria-labelledby="admin-charts-heading" className="space-y-3" data-testid="admin-charts">
          <h2 id="admin-charts-heading" className="text-lg font-semibold">
            {t("charts.heading")}
          </h2>
          <ul className="grid gap-3 lg:grid-cols-3">
            {charts.map((chart) => (
              <li key={chart.key} className="min-w-0 space-y-3 rounded-2xl border border-border bg-card p-4" data-testid={`admin-chart-${chart.key}`}>
                <h3 className="text-sm font-medium">{chart.title}</h3>
                <SegmentedBar ariaLabel={`${chart.title}: ${chart.parts.map((p) => `${p.label} ${p.valueText}`).join(", ")}`} segments={chart.parts} />
                <Legend items={chart.parts} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="admin-actions-heading" className="space-y-3">
        <h2 id="admin-actions-heading" className="text-lg font-semibold">
          {t("quickActions.heading")}
        </h2>
        <ul className="grid grid-cols-2 gap-2.5 sm:gap-3 xl:grid-cols-4">
          {QUICK_ACTIONS.map(({ key, action, href, icon: Icon }, index) => (
            <li key={key} data-testid={`admin-tool-${key}`}>
              <Link
                href={href}
                className="flex h-full min-w-0 items-start gap-3 rounded-xl border border-border bg-card p-3 max-sm:flex-col sm:p-4 shadow-[var(--shadow-admin)] outline-none transition-colors hover:border-primary/40 hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span aria-hidden="true" className={cn("grid size-9 shrink-0 place-items-center rounded-xl text-foreground", toneAt(index))}>
                  <Icon className="size-5" />
                </span>
                <span className="min-w-0">
                  <span className="block font-medium [overflow-wrap:anywhere]">{t(`quickActions.${action}`)}</span>
                  <span className="mt-0.5 block text-sm text-muted-foreground [overflow-wrap:anywhere]">{t(`tools.${key}.description`)}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {/* Only when there are sections to show: nothing is invented to fill the space. */}
      {overview.recentSections.length > 0 ? (
        <section aria-labelledby="admin-recent-heading" className="space-y-3" data-testid="admin-recent-sections">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="admin-recent-heading" className="text-lg font-semibold">
              {t("recent.heading")}
            </h2>
            <Button asChild variant="ghost" size="sm">
              <Link href="/admin/sections">{t("recent.viewAll")}</Link>
            </Button>
          </div>
          <ul className="divide-y divide-border rounded-xl border border-border bg-card shadow-[var(--shadow-admin)]">
            {overview.recentSections.map((section) => (
              <li key={section.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 p-4" data-testid="admin-recent-section">
                <div className="min-w-0">
                  <p className="font-medium [overflow-wrap:anywhere]">
                    <CourseCode code={section.course.code} />{" "}
                    <span className="font-normal text-muted-foreground">
                      {localizedTitle(section.course.titleEn, section.course.titleKm, locale)}
                    </span>
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {section.term.code} · {section.sectionCode}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <Badge variant={SECTION_STATUS_VARIANT[section.status]}>{tcat(`status.${section.status}`)}</Badge>
                  <Button asChild variant="outline" size="sm">
                    <Link href={`/admin/sections/${section.id}`}>
                      {tcat("actions.edit")}
                      <span className="sr-only">
                        {" "}
                        {section.course.code} {section.sectionCode} {section.term.code}
                      </span>
                    </Link>
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
