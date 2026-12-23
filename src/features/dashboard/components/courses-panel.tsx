import { BookOpen } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { localizedTitle } from "@/domain/catalog";
import { axisTicks } from "@/features/reports/components/chart-math";
import { Legend } from "@/features/reports/components/charts";
import type { CourseCount, DashboardTerm } from "../rules";
import { Panel } from "./panel";
import { PanelEmpty } from "./panel-empty";

/** Active registrations in the term, course by course: BBU students and external learners side by side. */
export async function CoursesPanel({ rows, term, locale, className }: { rows: readonly CourseCount[]; term: DashboardTerm | null; locale: string; className?: string }) {
  const t = await getTranslations("admin.dashboard.courses");
  const treports = await getTranslations("reports");
  const types = [
    { key: "bbu", label: treports("filters.bbu"), slot: 1, bar: "bg-chart-1" },
    { key: "external", label: treports("filters.external"), slot: 2, bar: "bg-chart-2" },
  ] as const;

  const ticks = axisTicks(Math.max(0, ...rows.flatMap((row) => [row.bbu, row.external])));
  const top = ticks[ticks.length - 1]!;
  const describe = (row: CourseCount) => types.map((type) => `${type.label} ${row[type.key]}`).join(", ");

  return (
    <Panel id="dash-courses" icon={BookOpen} title={t("title")} hint={term ? localizedTitle(term.nameEn, term.nameKm, locale) : undefined} testId="admin-courses" {...(className ? { className } : {})}>
      {rows.every((row) => row.bbu + row.external === 0) ? (
        <PanelEmpty icon={BookOpen}>{t("empty")}</PanelEmpty>
      ) : (
        <div className="flex flex-1 flex-col justify-end gap-4">
          <div role="img" aria-label={t("aria", { list: rows.map((row) => `${row.code}: ${describe(row)}`).join("; ") })} className="flex gap-2" data-testid="admin-courses-chart">
            <div className="relative h-36 w-4 shrink-0 text-xs text-muted-foreground tabular-nums">
              {ticks.map((tick) => (
                <span key={tick} className="absolute end-0 translate-y-1/2 leading-none" style={{ bottom: `${(tick / top) * 100}%` }}>
                  {tick}
                </span>
              ))}
            </div>
            <div className="min-w-0 flex-1">
              <div className="relative h-36">
                {ticks.map((tick) => (
                  <span key={tick} className="absolute inset-x-0 h-px bg-foreground/8" style={{ bottom: `${(tick / top) * 100}%` }} />
                ))}
                <div className="relative flex h-full">
                  {rows.map((row) => (
                    <div key={row.code} title={`${row.code} ${localizedTitle(row.titleEn, row.titleKm, locale)}: ${describe(row)}`} className="flex min-w-0 flex-1 items-end justify-center gap-0.5 rounded-t-lg px-0.5 hover:bg-foreground/5">
                      {types.map((type) => (
                        <span key={type.key} className={`w-full max-w-4 rounded-t-[4px] ${type.bar}`} style={{ height: `${(row[type.key] / top) * 100}%` }} />
                      ))}
                    </div>
                  ))}
                </div>
              </div>
              <div className="mt-1.5 flex text-[0.6875rem] text-muted-foreground">
                {rows.map((row) => (
                  <span key={row.code} className="min-w-0 flex-1 truncate px-0.5 text-center">
                    {row.code}
                  </span>
                ))}
              </div>
            </div>
          </div>
          <Legend items={types.map((type) => ({ id: type.key, label: type.label, slot: type.slot, valueText: String(rows.reduce((sum, row) => sum + row[type.key], 0)) }))} />
        </div>
      )}
    </Panel>
  );
}
