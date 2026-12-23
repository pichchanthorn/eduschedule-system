import { ChartPie } from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import { percentOf } from "@/domain/reports";
import { Donut } from "./donut";
import { Panel } from "./panel";
import { PanelEmpty } from "./panel-empty";

/** How many of all the seats on offer are taken, as a ring. */
export async function SeatsFilledPanel({ filled, capacity, className }: { filled: number; capacity: number; className?: string }) {
  const t = await getTranslations("admin.dashboard.filled");
  const tadmin = await getTranslations("admin");
  const format = await getFormatter();
  const share = percentOf(filled, capacity);
  const percent = share === null ? "" : format.number(share / 100, { style: "percent", maximumFractionDigits: 1 });

  return (
    <Panel id="dash-filled" icon={ChartPie} title={tadmin("stats.seats")} hint={t("hint")} testId="admin-seats-filled" {...(className ? { className } : {})}>
      {share === null ? (
        <PanelEmpty icon={ChartPie}>{t("empty")}</PanelEmpty>
      ) : (
        <Donut
          parts={[
            { id: "filled", label: t("filled"), value: filled, color: "text-chart-1" },
            { id: "free", label: t("free"), value: Math.max(0, capacity - filled), color: "text-chart-1/20" },
          ]}
          ariaLabel={t("aria", { filled, capacity, percent })}
          testId="admin-seats-filled-chart"
        >
          <span className="text-2xl leading-none font-semibold">{percent}</span>
          <span className="mt-1 text-xs text-muted-foreground">{t("ofSeats", { capacity })}</span>
        </Donut>
      )}
    </Panel>
  );
}
