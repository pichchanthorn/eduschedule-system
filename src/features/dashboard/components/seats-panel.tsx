import { Armchair } from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/badge";
import { localizedTitle } from "@/domain/catalog";
import type { SeatStatus } from "@/domain/reports";
import { CourseCode } from "@/features/catalog/components/course-code";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { TOP_SECTIONS, type DashboardTerm, type SeatRow } from "../rules";
import { Panel } from "./panel";
import { PanelEmpty } from "./panel-empty";
import { PanelLink } from "./panel-link";

// The bar's colour says how full the section is; a full or nearly full one also says so in words.
const BAR: Record<SeatStatus, { fill: string; track: string }> = {
  FULL: { fill: "bg-red-500", track: "bg-red-100" },
  NEARLY_FULL: { fill: "bg-amber-500", track: "bg-amber-100" },
  AVAILABLE: { fill: "bg-chart-1", track: "bg-chart-1/15" },
  EMPTY: { fill: "bg-chart-1", track: "bg-chart-1/15" },
};

/** How full the sections of the current term are, the fullest first. */
export async function SeatsPanel({ rows, term, locale, className }: { rows: readonly SeatRow[]; term: DashboardTerm | null; locale: string; className?: string }) {
  const t = await getTranslations("admin.dashboard.seats");
  const treports = await getTranslations("reports");
  const format = await getFormatter();

  return (
    <Panel
      id="dash-seats" icon={Armchair}
      title={t("title")}
      hint={term ? localizedTitle(term.nameEn, term.nameKm, locale) : undefined}
      action={<PanelLink href={term ? `/admin/sections?term=${encodeURIComponent(term.id)}` : "/admin/sections"}>{t("all")}</PanelLink>}
      testId="admin-seats"
      {...(className ? { className } : {})}
    >
      {rows.length === 0 ? (
        <PanelEmpty icon={Armchair}>{t("empty")}</PanelEmpty>
      ) : (
        <ul className="-mx-2 -my-1">
          {rows.slice(0, TOP_SECTIONS).map((row) => (
            <li key={row.id} data-testid="admin-seat-row">
              <Link href={`/admin/sections/${row.id}/roster`} className="block rounded-2xl p-2 outline-none transition-colors hover:bg-white focus-visible:ring-2 focus-visible:ring-ring">
                <span className="flex items-center gap-2 text-sm">
                  <CourseCode code={row.course.code} className="shrink-0" />
                  <span className="shrink-0 font-medium">{row.sectionCode}</span>
                  <span className="min-w-0 flex-1 truncate text-muted-foreground">{localizedTitle(row.course.titleEn, row.course.titleKm, locale)}</span>
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{t("taken", { active: row.active, capacity: row.capacity })}</span>
                  {row.seats === "FULL" || row.seats === "NEARLY_FULL" ? <Badge variant={row.seats === "FULL" ? "destructive" : "warning"}>{treports(`seatStatus.${row.seats}`)}</Badge> : null}
                </span>
                <span className="mt-1.5 flex items-center gap-3">
                  <span aria-hidden="true" className={cn("h-2 min-w-0 flex-1 overflow-hidden rounded-full", BAR[row.seats].track)}>
                    <span className={cn("block h-full rounded-full", BAR[row.seats].fill)} style={{ width: `${Math.min(100, row.percent ?? 0)}%` }} />
                  </span>
                  <span className="w-11 text-end text-sm font-medium tabular-nums">{row.percent === null ? "—" : format.number(row.percent / 100, { style: "percent", maximumFractionDigits: 0 })}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
