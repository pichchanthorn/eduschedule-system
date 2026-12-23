import { Armchair, Layers, ListChecks, Users, type LucideIcon } from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { IconTile } from "@/components/admin/icon-tile";
import { percentOf } from "@/domain/reports";
import type { AdminOverviewDto } from "@/features/catalog/overview";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { RECENT_DAYS, sumOf, type DayPoint } from "../rules";

/** The four figures an administrator looks at first, each with a small picture of what is behind it. Every card opens its page. */
export async function KpiCards({ overview, days }: { overview: AdminOverviewDto; days: readonly DayPoint[] }) {
  const t = await getTranslations("admin");
  const tk = await getTranslations("admin.dashboard.kpi");
  const treports = await getTranslations("reports");
  const format = await getFormatter();

  const recent = days.slice(-RECENT_DAYS);
  const { filled, capacity } = overview.seats;
  const percent = percentOf(filled, capacity);

  return (
    <section aria-labelledby="admin-stats-heading">
      <h2 id="admin-stats-heading" className="sr-only">
        {t("stats.heading")}
      </h2>
      <dl className="grid grid-cols-2 gap-2.5 sm:gap-3 xl:grid-cols-4" data-testid="admin-stats">
        <KpiCard
          id="active-registrations"
          icon={ListChecks}
          tone="bg-tone-1"
          href="/admin/reports"
          label={t("stats.activeRegistrations")}
          value={format.number(overview.activeRegistrations)}
          picture={<MiniColumns values={recent.map((point) => point.registrations)} />}
          detail={tk("newRecent", { count: sumOf(recent, "registrations"), days: RECENT_DAYS })}
        />
        <KpiCard
          id="seats"
          icon={Armchair}
          tone="bg-tone-5"
          href="/admin/sections"
          label={t("stats.seats")}
          value={percent === null ? "—" : format.number(percent / 100, { style: "percent", maximumFractionDigits: 1 })}
          picture={<Parts parts={[{ value: filled, className: "bg-chart-1" }, { value: Math.max(0, capacity - filled), className: "bg-chart-1/20" }]} />}
          detail={capacity > 0 ? tk("seats", { filled, capacity }) : tk("noSeats")}
        />
        <KpiCard
          id="students"
          icon={Users}
          tone="bg-tone-3"
          href="/admin/students"
          label={t("stats.students")}
          value={format.number(overview.students.total)}
          picture={<Parts parts={[{ value: overview.students.bbu, className: "bg-chart-1" }, { value: overview.students.external, className: "bg-chart-2" }]} />}
          detail={
            <Key
              items={[
                { label: treports("filters.bbu"), value: overview.students.bbu, className: "bg-chart-1" },
                { label: treports("filters.external"), value: overview.students.external, className: "bg-chart-2" },
              ]}
            />
          }
        />
        <KpiCard
          id="published-sections"
          icon={Layers}
          tone="bg-tone-2"
          href="/admin/sections"
          label={t("stats.publishedSections")}
          value={format.number(overview.sections.published)}
          picture={<Parts parts={[{ value: overview.sections.published, className: "bg-chart-1" }, { value: overview.sections.draft, className: "bg-chart-2" }]} />}
          detail={
            <>
              <Key
                items={[
                  { label: tk("published"), value: overview.sections.published, className: "bg-chart-1" },
                  { label: tk("draft"), value: overview.sections.draft, className: "bg-chart-2" },
                ]}
              />
              <span className="mt-1 block">{tk("catalog", { courses: overview.courses, terms: overview.terms.total })}</span>
            </>
          }
        />
      </dl>
    </section>
  );
}

function KpiCard({ id, icon, tone, href, label, value, picture, detail }: { id: string; icon: LucideIcon; tone: string; href: string; label: string; value: string; picture: ReactNode; detail: ReactNode }) {
  return (
    <div className="student-rise student-lift relative flex min-w-0 flex-col rounded-2xl border border-border bg-card p-3.5 sm:p-5" data-testid={`admin-stat-${id}`}>
      {/* A <dl> group may hold only <dt> and <dd>, so the icon is inside the term. The link covers the whole card. */}
      <dt className="flex items-start justify-between gap-2 text-sm font-medium text-muted-foreground max-sm:text-xs">
        <Link href={href} className="min-w-0 outline-none [overflow-wrap:anywhere] after:absolute after:inset-0 after:rounded-3xl focus-visible:after:ring-2 focus-visible:after:ring-ring">
          {label}
        </Link>
        <IconTile icon={icon} tone={tone} size="sm" />
      </dt>
      <dd className="mt-1 text-3xl leading-tight font-semibold tracking-tight">{value}</dd>
      <dd aria-hidden="true" className="mt-2.5 flex h-8 items-end">
        {picture}
      </dd>
      <dd className="mt-2 text-xs text-muted-foreground [overflow-wrap:anywhere]">{detail}</dd>
    </div>
  );
}

/** One small column a day. A day without registrations keeps a stub, so the days can be counted. */
function MiniColumns({ values }: { values: readonly number[] }) {
  const max = Math.max(1, ...values);
  return (
    <span className="flex h-full w-full items-end gap-0.5 sm:gap-1">
      {values.map((value, index) => (
        <span key={index} className={cn("min-w-0 flex-1 rounded-t-[3px]", value > 0 ? "bg-chart-1" : "bg-chart-1/20")} style={{ height: value > 0 ? `${Math.max(20, (value / max) * 100)}%` : 3 }} />
      ))}
    </span>
  );
}

/** One whole split into its parts. */
function Parts({ parts }: { parts: readonly { value: number; className: string }[] }) {
  const shown = parts.filter((part) => part.value > 0);
  return (
    <span className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-chart-1/10">
      {shown.map((part) => (
        <span key={part.className} className={cn("min-w-1", part.className)} style={{ flexGrow: part.value, flexBasis: 0 }} />
      ))}
    </span>
  );
}

function Key({ items }: { items: readonly { label: string; value: number; className: string }[] }) {
  return (
    <span className="flex flex-wrap gap-x-3 gap-y-0.5">
      {items.map((item) => (
        <span key={item.label} className="flex items-center gap-1.5">
          <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", item.className)} />
          {item.label} <span className="font-medium text-foreground tabular-nums">{item.value}</span>
        </span>
      ))}
    </span>
  );
}
