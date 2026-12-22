import { useFormatter, useLocale, useTranslations } from "next-intl";
import { localizedTitle } from "@/domain/catalog";
import { WEEKDAYS } from "@/domain/schedule";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import type { TimetableEntry } from "../timetable";

/**
 * One week of a timetable, Monday to Sunday. The same list adapts to the screen:
 *  - phone: one day under another, each with its classes (a day with none says so);
 *  - tablet: seven columns in a box that scrolls sideways, so the cards keep a readable width;
 *  - desktop (wide enough): seven columns side by side.
 * Within a day the classes are in time order. A class is a plain card: time, course, section, place and instructor.
 * `sectionPath` is the page that a class links to (its id is added).
 */
export function TimetableWeek({ dates, entries, today, sectionPath }: { dates: string[]; entries: TimetableEntry[]; today: string; sectionPath: string }) {
  const t = useTranslations("timetable");
  const tsc = useTranslations("schedule");
  const locale = useLocale();
  const format = useFormatter();

  return (
    <div className="overflow-x-auto rounded-2xl" data-testid="timetable">
      <ol aria-label={t("listLabel")} className="grid gap-3 md:min-w-[62rem] md:grid-cols-7 xl:min-w-0">
        {WEEKDAYS.map((day, index) => {
          const date = dates[index]!;
          const classes = entries.filter((entry) => entry.day === day);
          const isToday = date === today;
          const label = format.dateTime(new Date(`${date}T00:00:00.000Z`), { day: "numeric", month: "short", timeZone: "UTC" });
          return (
            <li
              key={day}
              className={cn("student-card min-w-0 rounded-2xl border bg-card p-3", isToday ? "border-primary ring-1 ring-primary/40" : "border-border/60")}
              data-testid={`timetable-day-${day}`}
              data-date={date}
              data-today={isToday ? "true" : "false"}
            >
              <h3 className="mb-2 flex flex-wrap items-baseline justify-between gap-x-2 text-sm">
                <span className="font-semibold">
                  <span className="md:hidden">{tsc(`days.${day}`)}</span>
                  <span className="hidden md:inline">{tsc(`daysShort.${day}`)}</span>
                </span>
                <span className="text-muted-foreground">{label}</span>
                {isToday ? <span className="w-full text-xs font-medium text-primary">{t("today")}</span> : null}
              </h3>
              {classes.length === 0 ? (
                <p className="text-sm text-muted-foreground" data-testid="timetable-no-classes">
                  {t("noClasses")}
                </p>
              ) : (
                <ul className="space-y-2">
                  {classes.map((entry) => {
                    const place = [entry.building ? tsc("buildingValue", { building: entry.building }) : null, entry.room ? tsc("roomValue", { room: entry.room }) : null].filter(Boolean).join(", ");
                    return (
                      <li
                        key={`${entry.sectionId}-${entry.startTime}`}
                        className="rounded-lg border-s-4 border-primary bg-accent/50 p-2.5 text-sm"
                        data-testid="timetable-entry"
                        data-course={entry.course.code}
                        data-start={entry.startTime}
                        data-end={entry.endTime}
                      >
                        <p className="font-semibold text-primary" data-testid="timetable-time">
                          {tsc("timeRange", { start: entry.startTime, end: entry.endTime })}
                        </p>
                        <p className="[overflow-wrap:anywhere]">
                          <Link href={`${sectionPath}/${encodeURIComponent(entry.sectionId)}`} className="font-medium underline-offset-2 hover:underline">
                            {entry.course.code}
                          </Link>{" "}
                          <span className="text-muted-foreground">{localizedTitle(entry.course.titleEn, entry.course.titleKm, locale)}</span>
                        </p>
                        <p className="text-muted-foreground">{t("section", { code: entry.sectionCode })}</p>
                        {place ? <p className="text-muted-foreground [overflow-wrap:anywhere]">{place}</p> : null}
                        {entry.instructorName ? <p className="text-muted-foreground [overflow-wrap:anywhere]">{tsc("instructorValue", { name: entry.instructorName })}</p> : null}
                      </li>
                    );
                  })}
                </ul>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
