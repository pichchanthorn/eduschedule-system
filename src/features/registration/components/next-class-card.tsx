import { CalendarClock, CalendarDays, MapPin, UserRound } from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { localizedTitle } from "@/domain/catalog";
import { addDays, weekdayOf } from "@/domain/schedule";
import { Link } from "@/i18n/navigation";
import { courseTone } from "@/lib/tone";
import { cn } from "@/lib/utils";
import type { NextClass } from "../timetable";
import { SectionChip } from "./section-chip";

interface NextClassCardProps {
  /** The class that is on now or comes next. Null when no registered class has a time ahead of it. */
  next: NextClass | null;
  /** Today's date in Cambodia. */
  today: string;
  locale: string;
}

/** The first thing on the student's home page: which class is next, when, where and with whom, in that course's own colour. */
export async function NextClassCard({ next, today, locale }: NextClassCardProps) {
  const t = await getTranslations("account.nextClass");
  const tt = await getTranslations("timetable");
  const tsc = await getTranslations("schedule");
  const format = await getFormatter();

  if (!next) {
    return (
      <EmptyState
        icon={CalendarDays}
        testId="next-class-empty"
        className="py-8"
        action={
          <Button asChild>
            <Link href="/sections">{tt("browse")}</Link>
          </Button>
        }
      >
        {t("empty")}
      </EmptyState>
    );
  }

  const { entry, date, inProgress } = next;
  const when = inProgress ? t("now") : date === today ? tt("today") : date === addDays(today, 1) ? t("tomorrow") : tsc(`days.${weekdayOf(date)}`);
  const fullDate = format.dateTime(new Date(`${date}T00:00:00.000Z`), { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  const place = [entry.building ? tsc("buildingValue", { building: entry.building }) : null, entry.room ? tsc("roomValue", { room: entry.room }) : null].filter(Boolean).join(", ");

  return (
    <section
      aria-labelledby="next-class"
      className={cn("student-rise rounded-3xl border border-white/80 p-5 shadow-[var(--shadow-lift)] sm:p-6", courseTone(entry.course.code))}
      data-testid="next-class"
      data-course={entry.course.code}
      data-date={date}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="next-class" className="flex items-center gap-2 text-sm font-semibold">
          <CalendarClock aria-hidden="true" className="size-4.5 shrink-0" />
          {t("title")}
        </h2>
        <span className="rounded-full bg-primary px-3 py-0.5 text-sm font-medium text-primary-foreground" data-testid="next-class-when">
          {when}
        </span>
      </div>

      <div className="mt-4 flex flex-col gap-4 md:flex-row md:items-end md:justify-between md:gap-8">
        <div className="min-w-0 space-y-1.5">
          <p className="text-3xl font-semibold tabular-nums sm:text-4xl">{tsc("timeRange", { start: entry.startTime, end: entry.endTime })}</p>
          <p className="text-lg leading-snug font-semibold [overflow-wrap:anywhere]">
            {entry.course.code} <span className="font-normal">{localizedTitle(entry.course.titleEn, entry.course.titleKm, locale)}</span> <SectionChip code={entry.sectionCode} />
          </p>
          <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
            <li className="flex items-start gap-1.5">
              <CalendarDays aria-hidden="true" className="mt-1 size-4 shrink-0" />
              {fullDate}
            </li>
            {place ? (
              <li className="flex min-w-0 items-start gap-1.5 [overflow-wrap:anywhere]">
                <MapPin aria-hidden="true" className="mt-1 size-4 shrink-0" />
                {place}
              </li>
            ) : null}
            {entry.instructorName ? (
              <li className="flex min-w-0 items-start gap-1.5 [overflow-wrap:anywhere]">
                <UserRound aria-hidden="true" className="mt-1 size-4 shrink-0" />
                {entry.instructorName}
              </li>
            ) : null}
          </ul>
        </div>
        <Button asChild className="w-full shrink-0 md:w-auto">
          <Link href="/timetable">{t("openTimetable")}</Link>
        </Button>
      </div>
    </section>
  );
}
