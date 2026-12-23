import { Building2 } from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import type { DepartmentCount } from "../rules";
import { Donut } from "./donut";
import { Panel } from "./panel";
import { PanelEmpty } from "./panel-empty";
import { PanelLink } from "./panel-link";

// The chart colours in their fixed order. Literal class names, so Tailwind finds them.
const COLORS = ["text-chart-1", "text-chart-2", "text-chart-3", "text-chart-4", "text-chart-5"] as const;

/** Where the students study, as a ring. */
export async function DepartmentsPanel({ departments, total, className }: { departments: { named: DepartmentCount[]; others: number }; total: number; className?: string }) {
  const t = await getTranslations("admin.dashboard.departments");
  const tactivity = await getTranslations("admin.dashboard.activity");
  const format = await getFormatter();
  const parts = [
    ...departments.named.map((row, index) => ({ id: row.name ?? "", label: row.name ?? t("none"), value: row.students, color: COLORS[index]! })),
    ...(departments.others > 0 ? [{ id: "others", label: t("others"), value: departments.others, color: "text-stone-400" }] : []),
  ];

  return (
    <Panel id="dash-departments" icon={Building2} title={t("title")} action={<PanelLink href="/admin/departments">{tactivity("all")}</PanelLink>} testId="admin-departments" {...(className ? { className } : {})}>
      {parts.length === 0 ? (
        <PanelEmpty icon={Building2}>{t("empty")}</PanelEmpty>
      ) : (
        <Donut parts={parts} ariaLabel={t("aria", { list: parts.map((part) => `${part.label} ${part.value}`).join(", ") })} testId="admin-departments-chart">
          <span className="text-3xl leading-none font-semibold">{format.number(total)}</span>
          <span className="mt-1 text-xs text-muted-foreground">{t("students")}</span>
        </Donut>
      )}
    </Panel>
  );
}
