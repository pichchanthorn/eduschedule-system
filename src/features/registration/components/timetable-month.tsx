import { useFormatter, useTranslations } from "next-intl";
import { addDays, mondayOf, monthWeeks, weekdayOf } from "@/domain/schedule";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import type { TimetableEntry, TimetableTerm } from "../timetable";

interface TimetableMonthProps {
  /** The Monday of the week shown beside this calendar. */
  week: string;
  term: TimetableTerm;
  entries: readonly TimetableEntry[];
  /** Today's date in Cambodia. */
  today: string;
  hrefFor: (date: string) => string;
}

/**
 * The month around the week that is shown, as a small calendar. Each day of the term links to its week, the shown week is
 * tinted, today is a black circle, and a dot marks a day with classes. Everything here is also in the week's own list, so
 * the calendar is a shortcut, never the only way to read something.
 */
export function TimetableMonth({ week, term, entries, today, hrefFor }: TimetableMonthProps) {
  const t = useTranslations("timetable");
  const format = useFormatter();

  // The month that holds most of the week: its Thursday's.
  const thursday = addDays(week, 3);
  const weeks = monthWeeks(thursday);
  const month = thursday.slice(0, 7);
  const utc = (date: string) => new Date(`${date}T00:00:00.000Z`);
  const classDays = new Set(entries.map((entry) => entry.day));
  const title = format.dateTime(utc(`${month}-01`), { month: "long", year: "numeric", timeZone: "UTC" });

  return (
    <nav aria-label={title} className="mx-auto w-full max-w-sm rounded-2xl border border-border bg-card p-4" data-testid="timetable-month">
      <p aria-hidden="true" className="mb-3 px-1 font-semibold">
        {title}
      </p>
      <div aria-hidden="true" className="mb-1 grid grid-cols-7 text-center text-xs text-muted-foreground">
        {weeks[0]!.map((date) => (
          <span key={date}>{format.dateTime(utc(date), { weekday: "narrow", timeZone: "UTC" })}</span>
        ))}
      </div>
      <ol className="space-y-1">
        {weeks.map((dates) => (
          <li key={dates[0]}>
            <ol className={cn("grid grid-cols-7 rounded-full", dates[0] === week && "bg-secondary")}>
              {dates.map((date) => {
                const inTerm = date >= term.startDate && date <= term.endDate;
                const hasClass = inTerm && classDays.has(weekdayOf(date));
                const isToday = date === today;
                const day = Number(date.slice(8));
                const box = cn(
                  "relative mx-auto grid size-9 place-items-center rounded-full text-sm tabular-nums",
                  isToday ? "bg-primary font-semibold text-primary-foreground" : date.slice(0, 7) === month ? "text-foreground" : "text-muted-foreground",
                );
                const dot = hasClass ? <span aria-hidden="true" className="absolute bottom-1 size-1 rounded-full bg-current" /> : null;
                return (
                  <li key={date}>
                    {inTerm ? (
                      <Link
                        href={hrefFor(mondayOf(date))}
                        aria-label={format.dateTime(utc(date), { dateStyle: "full", timeZone: "UTC" })}
                        aria-current={isToday ? "date" : undefined}
                        className={cn(box, "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1", !isToday && "hover:bg-accent")}
                      >
                        {day}
                        {dot}
                      </Link>
                    ) : (
                      <span className={cn(box, !isToday && "font-light text-muted-foreground")}>{day}</span>
                    )}
                  </li>
                );
              })}
            </ol>
          </li>
        ))}
      </ol>
      <p className="mt-3 flex items-center gap-2 px-1 text-xs text-muted-foreground">
        <span aria-hidden="true" className="size-3 rounded-full bg-primary" />
        {t("today")}
      </p>
    </nav>
  );
}
