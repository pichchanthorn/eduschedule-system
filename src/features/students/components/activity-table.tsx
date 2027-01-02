import { ArrowLeftRight, Building2, CalendarPlus, CalendarX2, KeyRound, LogOut, type LucideIcon, ShieldCheck, ShieldOff, UserPen, UserPlus } from "lucide-react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { IconTile } from "@/components/admin/icon-tile";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cambodiaMomentFormat } from "@/domain/timezone";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import type { ActivityRowDto } from "../activity-log";
import type { ActivityTypeName, DetailItem } from "../activity-query";
import { EmailStatusBadge } from "./badges";

/** Each kind of activity has its own icon and colour, so the log can be scanned. The words are always beside it. */
export const ACTIVITY_LOOK: Record<ActivityTypeName, { icon: LucideIcon; tone: string }> = {
  STUDENT_CREATED: { icon: UserPlus, tone: "bg-tone-3" },
  PROFILE_UPDATED: { icon: UserPen, tone: "bg-tone-1" },
  DEPARTMENT_CHANGED: { icon: Building2, tone: "bg-tone-1" },
  PASSWORD_RESET: { icon: KeyRound, tone: "bg-tone-5" },
  SESSION_REVOKED: { icon: LogOut, tone: "bg-tone-5" },
  ACCOUNT_SUSPENDED: { icon: ShieldOff, tone: "bg-red-100" },
  ACCOUNT_REACTIVATED: { icon: ShieldCheck, tone: "bg-tone-3" },
  REGISTRATION_ADDED: { icon: CalendarPlus, tone: "bg-tone-3" },
  REGISTRATION_CANCELLED: { icon: CalendarX2, tone: "bg-red-100" },
  SECTION_CHANGED: { icon: ArrowLeftRight, tone: "bg-tone-1" },
};

/** Values that are codes are shown in words; anything else is shown as it was written. */
const CODED_VALUE: Record<string, string> = {
  studentType: "students.type",
  gender: "students.gender",
  source: "activityLog.actors",
  cancelledBy: "activityLog.actors",
};

// Columns appear as the screen gets wider, so the table fits without sideways scrolling: Reason from 1024px and Performed by
// from 1280px have their own columns; below that they are shown under the date and the activity. Below 768px every row is a
// card (see `stackOnMobile`), where everything is shown with its label.
const COLUMN = { reason: "hidden lg:table-cell", performedBy: "hidden xl:table-cell" } as const;

/**
 * The activity log as a table: when, who did it, to which student (left out on a student's own page), what happened, why,
 * the details, and for a suspension how its email is doing. Times are Cambodia time. Records are only ever read here.
 * Details are readable lines ("Department: Computer Science → Law"), never database IDs.
 */
export function ActivityTable({ rows, showStudent }: { rows: ActivityRowDto[]; showStudent: boolean }) {
  const t = useTranslations("activityLog");
  const ts = useTranslations("students");
  const te = useTranslations("students.email");
  const locale = useLocale();
  const format = useFormatter();

  const reasonText = (reason: string | null) => {
    if (!reason) return "-";
    return t.has(`reasons.${reason}` as never) ? t(`reasons.${reason}` as never) : reason;
  };

  const none = t("noValue");
  const fieldLabel = (field: string) => (t.has(`fields.${field}` as never) ? t(`fields.${field}` as never) : field);
  const valueText = (field: string, value: string | null | undefined) => {
    if (value === null || value === undefined || value === "") return none;
    const ns = CODED_VALUE[field];
    if (ns === "students.type" && ts.has(`type.${value}` as never)) return ts(`type.${value}` as never);
    if (ns === "students.gender" && ts.has(`gender.${value}` as never)) return ts(`gender.${value}` as never);
    if (ns === "activityLog.actors" && t.has(`actors.${value}` as never)) return t(`actors.${value}` as never);
    return value;
  };

  const renderItem = (item: DetailItem, index: number) => {
    if (item.field === "detail") return <li key={index}>{item.value}</li>;
    const changed = item.from !== undefined || item.to !== undefined;
    return (
      <li key={index} className="flex flex-wrap gap-x-1.5">
        <span className="font-medium text-foreground">{fieldLabel(item.field)}:</span>
        {changed ? (
          <span>
            <span className="text-muted-foreground">{valueText(item.field, item.from)}</span> <span role="img" aria-label={t("changedTo")}>→</span> <span className="text-foreground">{valueText(item.field, item.to)}</span>
          </span>
        ) : (
          <span>{valueText(item.field, item.value)}</span>
        )}
      </li>
    );
  };

  return (
    <Table stackOnMobile data-testid="activity-table">
      <TableCaption className="sr-only">{t("tableLabel")}</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead>{t("columns.when")}</TableHead>
          {showStudent ? <TableHead>{t("columns.student")}</TableHead> : null}
          <TableHead>{t("columns.activity")}</TableHead>
          <TableHead className={COLUMN.reason}>{t("columns.reason")}</TableHead>
          <TableHead className={COLUMN.performedBy}>{t("columns.performedBy")}</TableHead>
          <TableHead>{t("columns.details")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.id}>
            <TableCell label={t("columns.when")} className="text-sm">
              {format.dateTime(new Date(row.at), cambodiaMomentFormat(locale))}
              <span className="mt-0.5 block text-xs text-muted-foreground max-md:hidden xl:hidden">{row.actor.name} · {t(`roles.${row.actor.role}`)}</span>
            </TableCell>
            {showStudent ? (
              <TableCell label={t("columns.student")} className="[overflow-wrap:anywhere]">
                <Link href={`/admin/students/${encodeURIComponent(row.student.id)}`} className="font-medium text-primary underline-offset-4 hover:underline">
                  {row.student.name}
                </Link>
                <span className="block text-xs text-muted-foreground">{row.student.systemStudentId ?? "-"}</span>
              </TableCell>
            ) : null}
            <TableCell label={t("columns.activity")} className="font-medium">
              <span className="flex items-center gap-2.5">
                <IconTile icon={ACTIVITY_LOOK[row.type].icon} tone={ACTIVITY_LOOK[row.type].tone} size="sm" className="max-md:hidden" />
                <span className="min-w-0">{t(`types.${row.type}`)}</span>
              </span>
              <span className="mt-0.5 block text-xs font-normal text-muted-foreground max-md:hidden lg:hidden">{row.reason ? reasonText(row.reason) : null}</span>
              {row.email ? (
                // Which email this record sent (a suspension notice or a password-reset notice), and how it is doing.
                <span className="mt-1 flex flex-wrap items-center gap-2 font-normal" data-testid="activity-email">
                  <span className="text-xs text-muted-foreground">{te("inActivity", { kind: te(`kinds.${row.type === "ACCOUNT_SUSPENDED" || row.type === "PASSWORD_RESET" ? row.type : "UNKNOWN"}`) })}</span>
                  <EmailStatusBadge status={row.email.status} />
                </span>
              ) : null}
            </TableCell>
            <TableCell label={t("columns.reason")} className={cn(COLUMN.reason, !row.reason && "max-md:hidden!")}>
              {reasonText(row.reason)}
            </TableCell>
            <TableCell label={t("columns.performedBy")} className={`[overflow-wrap:anywhere] ${COLUMN.performedBy}`}>
              {row.actor.name}
              <span className="block text-xs text-muted-foreground">{t(`roles.${row.actor.role}`)}</span>
            </TableCell>
            <TableCell label={t("columns.details")} className="text-sm text-muted-foreground [overflow-wrap:anywhere]" data-testid="activity-details">
              {row.items.length > 0 ? <ul className="gap-x-3 max-md:flex max-md:flex-wrap md:space-y-0.5">{row.items.map(renderItem)}</ul> : "-"}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
