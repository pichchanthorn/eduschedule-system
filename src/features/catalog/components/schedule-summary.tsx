import { useTranslations } from "next-intl";
import { groupMeetings, type Meeting } from "@/domain/schedule";

/**
 * When and where a section meets, in a few short lines: "Mon, Wed 09:00–10:30 · Building A, Room 101", then the instructor. Meetings
 * that share the same times and place are put together. A section with no meetings reads "No fixed time". Used wherever a section
 * is listed (the admin list, the student's browse cards and section page), so they all say it the same way.
 */
export function ScheduleSummary({
  meetings,
  instructorName,
  className,
}: {
  meetings: readonly Meeting[];
  instructorName?: string | null | undefined;
  className?: string;
}) {
  const t = useTranslations("schedule");
  const groups = groupMeetings(meetings);
  return (
    <div className={className} data-testid="schedule-summary">
      {groups.length === 0 ? (
        <p className="text-muted-foreground" data-testid="no-fixed-time">
          {t("noFixedTime")}
        </p>
      ) : (
        <ul className="space-y-0.5">
          {groups.map((group) => {
            const place = [group.building ? t("buildingValue", { building: group.building }) : null, group.room ? t("roomValue", { room: group.room }) : null].filter(Boolean).join(", ");
            return (
              <li key={`${group.days.join("")}-${group.startTime}-${group.endTime}-${group.room}-${group.building}`} className="[overflow-wrap:anywhere]">
                <span className="font-medium">{group.days.map((day) => t(`daysShort.${day}`)).join(", ")}</span> {t("timeRange", { start: group.startTime, end: group.endTime })}
                {place ? <span className="text-muted-foreground"> · {place}</span> : null}
              </li>
            );
          })}
        </ul>
      )}
      {instructorName ? <p className="mt-0.5 text-muted-foreground [overflow-wrap:anywhere]">{t("instructorValue", { name: instructorName })}</p> : null}
    </div>
  );
}
