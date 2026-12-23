import { BellRing, CalendarX2, ChevronRight, CircleAlert, CircleCheck, FilePen, KeyRound, TriangleAlert, UserRoundX, UsersRound, type LucideIcon } from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import { IconTile } from "@/components/admin/icon-tile";
import { Link } from "@/i18n/navigation";
import { attentionHref, type AttentionItem, type AttentionKind } from "../rules";
import { Panel } from "./panel";
import { PanelEmpty } from "./panel-empty";

const LOOK: Record<AttentionKind, { icon: LucideIcon; tone: string }> = {
  FULL: { icon: CircleAlert, tone: "bg-red-100" },
  NEARLY_FULL: { icon: TriangleAlert, tone: "bg-tone-2" },
  DRAFT: { icon: FilePen, tone: "bg-tone-2" },
  UNSCHEDULED: { icon: CalendarX2, tone: "bg-tone-2" },
  NO_INSTRUCTOR: { icon: UserRoundX, tone: "bg-tone-2" },
  EMPTY: { icon: UsersRound, tone: "bg-tone-5" },
  NEW_ACCOUNTS: { icon: KeyRound, tone: "bg-tone-5" },
};

/** How many section names a row spells out before "+3 more". */
const NAMED = 2;

/** What an administrator may want to act on. Every row leads to the section, or to the list of them. */
export async function AttentionPanel({ items, className }: { items: readonly AttentionItem[]; className?: string }) {
  const t = await getTranslations("admin.dashboard.attention");
  const format = await getFormatter();

  return (
    <Panel id="dash-attention" icon={BellRing} title={t("title")} testId="admin-attention" {...(className ? { className } : {})}>
      {items.length === 0 ? (
        <PanelEmpty icon={CircleCheck} tone="bg-tone-3">
          {t("clear")}
        </PanelEmpty>
      ) : (
        <ul className="-mx-2 -my-1">
          {items.map((item) => {
            const names = item.sections.slice(0, NAMED).map((s) => `${s.course.code} ${s.sectionCode}`);
            const more = item.sections.length - names.length;
            const detail = item.kind === "NEW_ACCOUNTS" ? t("NEW_ACCOUNTSHint") : [names.join(", "), more > 0 ? t("more", { count: more }) : null].filter(Boolean).join(" ");
            return (
              <li key={item.kind} data-testid={`admin-attention-${item.kind}`}>
                <Link href={attentionHref(item)} className="flex items-center gap-3 rounded-2xl p-2 outline-none transition-colors hover:bg-white focus-visible:ring-2 focus-visible:ring-ring">
                  <IconTile icon={LOOK[item.kind].icon} tone={LOOK[item.kind].tone} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium [overflow-wrap:anywhere]">{t(item.kind)}</span>
                    <span className="block text-xs text-muted-foreground [overflow-wrap:anywhere]">{detail}</span>
                  </span>
                  <span className="text-lg font-semibold tabular-nums">{format.number(item.count)}</span>
                  <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
