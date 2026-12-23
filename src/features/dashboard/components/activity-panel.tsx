import { History } from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import { IconTile } from "@/components/admin/icon-tile";
import type { ActivityRowDto } from "@/features/students/activity-log";
import { ACTIVITY_LOOK } from "@/features/students/components/activity-table";
import { Link } from "@/i18n/navigation";
import { Panel } from "./panel";
import { PanelEmpty } from "./panel-empty";
import { PanelLink } from "./panel-link";

/** The latest records of the activity log: what happened, to whom, and how long ago. */
export async function ActivityPanel({ rows, now, className }: { rows: readonly ActivityRowDto[]; now: Date; className?: string }) {
  const t = await getTranslations("admin.dashboard.activity");
  const tlog = await getTranslations("activityLog");
  const format = await getFormatter();

  /** "NET203 B", for the records that are about a section. */
  const sectionOf = (row: ActivityRowDto) => {
    const value = (field: string) => {
      const item = row.items.find((i) => i.field === field);
      return item?.value ?? item?.to ?? null;
    };
    return [value("course"), value("section")].filter(Boolean).join(" ");
  };

  return (
    <Panel id="dash-activity" icon={History} title={t("title")} action={<PanelLink href="/admin/activity">{t("all")}</PanelLink>} testId="admin-activity" {...(className ? { className } : {})}>
      {rows.length === 0 ? (
        <PanelEmpty icon={History}>{t("empty")}</PanelEmpty>
      ) : (
        // Four on a phone, so the page stays short; the rest are one tap away.
        <ul className="space-y-4">
          {rows.map((row) => {
            const at = new Date(row.at);
            return (
              <li key={row.id} className="flex items-start gap-3 max-sm:nth-[n+5]:hidden" data-testid="admin-activity-row">
                <IconTile icon={ACTIVITY_LOOK[row.type].icon} tone={ACTIVITY_LOOK[row.type].tone} size="sm" className="mt-0.5" />
                <div className="min-w-0 flex-1 text-sm">
                  <p className="[overflow-wrap:anywhere]">
                    <Link href={`/admin/students/${encodeURIComponent(row.student.id)}`} className="rounded font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
                      {row.student.name}
                    </Link>
                  </p>
                  <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{[tlog(`types.${row.type}`), sectionOf(row)].filter(Boolean).join(" · ")}</p>
                </div>
                <time dateTime={row.at} className="shrink-0 pt-0.5 text-xs text-muted-foreground">
                  {format.relativeTime(at, now)}
                </time>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
