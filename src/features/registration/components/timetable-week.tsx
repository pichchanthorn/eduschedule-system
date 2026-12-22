import { CalendarClock } from "lucide-react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { localizedTitle } from "@/domain/catalog";
import { WEEKDAYS } from "@/domain/schedule";
import { Link } from "@/i18n/navigation";
import { courseTone } from "@/lib/tone";
import { cn } from "@/lib/utils";
import type { TimetableEntry } from "../timetable";

/**
 * One week of a timetable, Monday to Sunday: one row per day, with the date at the start and the day's classes beside it in
 * time order (a day with none says so). Rows, not seven columns, so a Khmer course title has room on every screen. Each
 * class is a block in its course's own soft colour: course, time, section, place and instructor.
 * `sectionPath` is the page that a class links to (its id is added).
 */
export function TimetableWeek({ dates, entries, today, sectionPath }: { dates: string[]; entries: TimetableEntry[]; today: string; sectionPath: string }) {
  const t = useTranslations("timetable");
  const tsc = useTranslations("schedule");
  const locale = useLocale();
  const format = useFormatter();

  return (
    <div className="min-w-0 rounded-2xl border border-border bg-card" data-testid="timetable">
      <ol aria-label={t("listLabel")} className="divide-y divide-border">
        {WEEKDAYS.map((day, index) => {
          const date = dates[index]!;
          const classes = entries.filter((entry) => entry.day === day);
          const isToday = date === today;
          const label = format.dateTime(new Date(`${date}T00:00:00.000Z`), { day: "numeric", month: "short", timeZone: "UTC" });
          return (
            <li
              key={day}
              className="flex min-w-0 items-start gap-3 p-3 sm:gap-5 sm:p-4"
              data-testid={`timetable-day-${day}`}
              data-date={date}
              data-today={isToday ? "true" : "false"}
            >
              <h2 className="flex w-20 shrink-0 flex-col items-start gap-0.5 py-1 text-sm sm:w-24">
                <span className={cn("font-semibold", isToday && "-ms-2 rounded-full bg-primary px-2.5 text-primary-foreground")}>{tsc(`daysShort.${day}`)}</span>
                <span className="font-normal text-muted-foreground">{label}</span>
                {isToday ? <span className="text-xs font-medium">{t("today")}</span> : null}
              </h2>
              {classes.length === 0 ? (
                <p className="py-1 text-sm text-muted-foreground" data-testid="timetable-no-classes">
                  {t("noClasses")}
                </p>
              ) : (
                <ul className="grid min-w-0 flex-1 gap-2 sm:grid-cols-[repeat(auto-fill,minmax(16rem,1fr))]">
                  {classes.map((entry) => {
                    const place = [entry.building ? tsc("buildingValue", { building: entry.building }) : null, entry.room ? tsc("roomValue", { room: entry.room }) : null].filter(Boolean).join(", ");
                    return (
                      <li
                        key={`${entry.sectionId}-${entry.startTime}`}
                        className={cn("flex min-w-0 items-start gap-3 rounded-2xl p-3 text-sm", courseTone(entry.course.code))}
                        data-testid="timetable-entry"
                        data-course={entry.course.code}
                        data-start={entry.startTime}
                        data-end={entry.endTime}
                      >
                        <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-xl bg-card shadow-sm">
                          <CalendarClock className="size-4.5" />
                        </span>
                        <div className="min-w-0">
                          <p className="[overflow-wrap:anywhere]">
                            <Link href={`${sectionPath}/${encodeURIComponent(entry.sectionId)}`} className="font-semibold underline-offset-2 hover:underline">
                              {entry.course.code}
                            </Link>{" "}
                            <span>{localizedTitle(entry.course.titleEn, entry.course.titleKm, locale)}</span>
                          </p>
                          <p>
                            <span className="font-semibold tabular-nums" data-testid="timetable-time">
                              {tsc("timeRange", { start: entry.startTime, end: entry.endTime })}
                            </span>{" "}
                            <span className="text-muted-foreground">· {t("section", { code: entry.sectionCode })}</span>
                          </p>
                          {place ? <p className="text-muted-foreground [overflow-wrap:anywhere]">{place}</p> : null}
                          {entry.instructorName ? <p className="text-muted-foreground [overflow-wrap:anywhere]">{tsc("instructorValue", { name: entry.instructorName })}</p> : null}
                        </div>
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
