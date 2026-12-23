import { TrendingUp } from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import { axisTicks } from "@/features/reports/components/chart-math";
import { sumOf, TREND_DAYS, type DayPoint } from "../rules";
import { Panel } from "./panel";
import { PanelEmpty } from "./panel-empty";
import { PanelLink } from "./panel-link";
import { TrendChart } from "./trend-chart";

/** Active registrations over the last 30 days, with what came in and what was cancelled, and the same numbers as a table. */
export async function TrendPanel({ days, className }: { days: readonly DayPoint[]; className?: string }) {
  const t = await getTranslations("admin.dashboard.trend");
  const treports = await getTranslations("reports");
  const format = await getFormatter();
  const dayText = (day: string) => format.dateTime(new Date(`${day}T00:00:00.000Z`), { day: "numeric", month: "short", timeZone: "UTC" });

  const [first, last] = [days[0]!, days[days.length - 1]!];
  const registrations = sumOf(days, "registrations");
  const cancellations = sumOf(days, "cancellations");
  const nothing = registrations === 0 && cancellations === 0 && last.active === 0;

  return (
    <Panel id="dash-trend" icon={TrendingUp} title={t("title")} hint={t("hint", { days: TREND_DAYS })} action={<PanelLink href="/admin/reports" testId="admin-reports-link">{treports("dashboardLink")}</PanelLink>} testId="admin-trend" {...(className ? { className } : {})}>
      {nothing ? (
        <PanelEmpty icon={TrendingUp}>{t("empty")}</PanelEmpty>
      ) : (
        <>
          <dl className="flex flex-wrap gap-x-8 gap-y-2">
            {[
              { label: t("active"), value: last.active },
              { label: t("new"), value: registrations },
              { label: t("cancelled"), value: cancellations },
            ].map((figure) => (
              <div key={figure.label} className="flex flex-col-reverse">
                <dt className="text-xs text-muted-foreground">{figure.label}</dt>
                <dd className="text-xl leading-tight font-semibold">{format.number(figure.value)}</dd>
              </div>
            ))}
          </dl>
          <TrendChart
            testId="admin-trend-chart"
            ariaLabel={t("aria", { days: TREND_DAYS, first: first.active, last: last.active })}
            ticks={axisTicks(Math.max(...days.map((point) => point.active)))}
            axisLabels={[first, days[Math.floor(days.length / 2)]!, last].map((point) => dayText(point.day))}
            points={days.map((point) => ({
              id: point.day,
              value: point.active,
              label: dayText(point.day),
              rows: [
                { label: t("active"), value: format.number(point.active) },
                { label: t("new"), value: format.number(point.registrations) },
                { label: t("cancelled"), value: format.number(point.cancellations) },
              ],
            }))}
          />
          <details className="text-sm">
            <summary className="w-fit cursor-pointer rounded text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">{treports("charts.viewTable")}</summary>
            <div className="mt-2 max-h-64 overflow-auto rounded-xl bg-white/60 px-3" tabIndex={0} role="group" aria-label={t("title")}>
              <table className="w-full text-end tabular-nums">
                <thead className="text-xs text-muted-foreground">
                  <tr>
                    <th scope="col" className="py-2 text-start font-medium">{t("day")}</th>
                    <th scope="col" className="font-medium">{t("new")}</th>
                    <th scope="col" className="font-medium">{t("cancelled")}</th>
                    <th scope="col" className="font-medium">{t("active")}</th>
                  </tr>
                </thead>
                <tbody>
                  {[...days].reverse().map((point) => (
                    <tr key={point.day} className="border-t border-border/60">
                      <th scope="row" className="py-1.5 text-start font-normal">{dayText(point.day)}</th>
                      <td>{point.registrations}</td>
                      <td>{point.cancellations}</td>
                      <td>{point.active}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </Panel>
  );
}
