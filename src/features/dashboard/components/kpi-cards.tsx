import { getFormatter, getTranslations } from "next-intl/server";
import type { ComponentType, ReactNode } from "react";
import type { AdminOverviewDto } from "@/features/catalog/overview";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { CoursePictogram, InstructorPictogram, SectionPictogram, StudentPictogram } from "./pictograms";

/** Who and what the system holds: four figures, each with a large picture that says what it counts. Every tile opens its page. */
export async function KpiCards({ overview, instructors }: { overview: AdminOverviewDto; instructors: { active: number; withAccount: number } }) {
  const t = await getTranslations("admin");
  const tk = await getTranslations("admin.dashboard.kpi");
  const treports = await getTranslations("reports");
  const format = await getFormatter();
  const { students, sections } = overview;

  return (
    <section aria-labelledby="admin-stats-heading">
      <h2 id="admin-stats-heading" className="sr-only">
        {t("stats.heading")}
      </h2>
      <dl className="grid grid-cols-2 gap-2.5 sm:gap-3 xl:grid-cols-4 xl:gap-4" data-testid="admin-stats">
        <KpiCard
          id="students"
          picture={StudentPictogram}
          tile="bg-tone-1" ink="text-indigo-700"
          href="/admin/students"
          label={t("stats.students")}
          value={format.number(students.total)}
          detail={`${treports("filters.bbu")} ${students.bbu} · ${treports("filters.external")} ${students.external}`}
        />
        <KpiCard
          id="instructors"
          picture={InstructorPictogram}
          tile="bg-tone-3" ink="text-emerald-700"
          href="/admin/instructors"
          label={t("stats.instructors")}
          value={format.number(instructors.active)}
          detail={tk("accounts", { count: instructors.withAccount })}
        />
        <KpiCard id="courses" picture={CoursePictogram} tile="bg-tone-2" ink="text-amber-700" href="/admin/courses" label={t("stats.courses")} value={format.number(overview.courses)} detail={tk("terms", { count: overview.terms.total })} />
        <KpiCard
          id="published-sections"
          picture={SectionPictogram}
          tile="bg-tone-4" ink="text-rose-700"
          href="/admin/sections"
          label={t("stats.publishedSections")}
          value={format.number(sections.published)}
          detail={`${tk("draft")} ${sections.draft} · ${tk("cancelled")} ${sections.cancelled}`}
        />
      </dl>
    </section>
  );
}

function KpiCard({ id, picture: Picture, tile, ink, href, label, value, detail }: { id: string; picture: ComponentType; ink: string; tile: string; href: string; label: string; value: string; detail: ReactNode }) {
  return (
    <div className={cn("student-rise student-lift relative flex min-w-0 flex-col overflow-hidden rounded-3xl border border-white/80 p-3.5 shadow-[var(--glass-shadow)] sm:p-5", tile)} data-testid={`admin-stat-${id}`}>
      {/* A <dl> group may hold only <dt> and <dd>, so the picture is inside the term. The link covers the whole tile. On the smallest phones the label goes under the picture. */}
      <dt className="order-2 pe-14 text-sm max-[375px]:mt-2 max-[375px]:pe-0 leading-snug font-medium text-foreground sm:pe-24 sm:text-base">
        <Link href={href} className="outline-none [overflow-wrap:anywhere] after:absolute after:inset-0 after:z-10 after:rounded-3xl focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset">
          {label}
        </Link>
        <span aria-hidden="true" className={cn("absolute end-3 top-3 size-16 max-[375px]:size-14 sm:end-5 sm:top-4 sm:size-24", ink)}>
          <Picture />
        </span>
      </dt>
      <dd className="order-1 text-4xl leading-tight font-semibold tracking-tight text-foreground sm:text-5xl sm:leading-tight">{value}</dd>
      <dd className="order-3 mt-auto pt-2 text-xs text-foreground/75 [overflow-wrap:anywhere]">{detail}</dd>
    </div>
  );
}
