import { CalendarDays } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { localizedTitle } from "@/domain/catalog";
import { weekdayOf } from "@/domain/schedule";
import { Link } from "@/i18n/navigation";
import { courseTone } from "@/lib/tone";
import { cn } from "@/lib/utils";
import type { DashboardTerm, WeekDay } from "../rules";
import { Panel } from "./panel";
import { PanelEmpty } from "./panel-empty";

/** How many classes meet on each day of the week, and the list of today's when the term is running. */
export async function WeekPanel({ week, term, today, locale, className }: { week: readonly WeekDay[]; term: DashboardTerm | null; today: string; locale: string; className?: string }) {
  const t = await getTranslations("admin.dashboard.week");
  const tsc = await getTranslations("schedule");

  const running = term !== null && term.startDate <= today && today <= term.endDate;
  const current = running ? weekdayOf(today) : null;
  const max = Math.max(0, ...week.map((day) => day.classes.length));
  const classes = week.find((day) => day.day === current)?.classes ?? [];

  return (
    <Panel id="dash-week" icon={CalendarDays} title={t("title")} hint={term ? localizedTitle(term.nameEn, term.nameKm, locale) : undefined} testId="admin-week" {...(className ? { className } : {})}>
      {max === 0 ? (
        <PanelEmpty icon={CalendarDays}>{t("empty")}</PanelEmpty>
      ) : (
        <>
          <div role="img" aria-label={t("aria", { list: week.map((day) => `${tsc(`days.${day.day}`)} ${day.classes.length}`).join(", ") })} className="grid grid-cols-7 gap-1">
            {week.map((day) => {
              const isToday = day.day === current;
              return (
                <div key={day.day} className="flex min-w-0 flex-col items-center gap-1.5">
                  <div className="flex h-24 w-full flex-col items-center justify-end gap-1">
                    <span className={cn("text-xs tabular-nums", day.classes.length === 0 ? "text-muted-foreground" : "font-semibold")}>{day.classes.length}</span>
                    <span className={cn("w-full max-w-6 rounded-t-md", isToday ? "bg-chart-1" : "bg-chart-1/35")} style={{ height: day.classes.length === 0 ? 3 : `${(day.classes.length / max) * 75}%` }} />
                  </div>
                  <span className={cn("rounded-full px-1.5 text-xs whitespace-nowrap max-sm:px-1 max-sm:text-[0.6875rem] lg:max-xl:px-1 lg:max-xl:text-[0.6875rem]", isToday ? "bg-primary font-medium text-primary-foreground" : "text-muted-foreground")}>{tsc(`daysShort.${day.day}`)}</span>
                </div>
              );
            })}
          </div>
          {current ? (
            <div className="space-y-2 border-t border-border/70 pt-4" data-testid="admin-today">
              <h3 className="text-sm font-medium">{t("today", { day: tsc(`days.${current}`) })}</h3>
              {classes.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("none")}</p>
              ) : (
                <ul className="space-y-2">
                  {classes.map((item) => (
                    <li key={`${item.section.id}-${item.startTime}`}>
                      <Link href={`/admin/sections/${item.section.id}/roster`} className={cn("flex items-center gap-3 rounded-2xl p-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring", courseTone(item.section.course.code))}>
                        <span className="shrink-0 font-semibold tabular-nums">{tsc("timeRange", { start: item.startTime, end: item.endTime })}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block font-medium [overflow-wrap:anywhere]">
                            {item.section.course.code} {item.section.sectionCode}
                          </span>
                          <span className="block text-xs text-foreground/75 [overflow-wrap:anywhere]">
                            {[item.building ? tsc("buildingValue", { building: item.building }) : null, item.room ? tsc("roomValue", { room: item.room }) : null].filter(Boolean).join(", ") ||
                              localizedTitle(item.section.course.titleEn, item.section.course.titleKm, locale)}
                          </span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}
        </>
      )}
    </Panel>
  );
}
