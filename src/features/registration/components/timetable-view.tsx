import { ChevronLeft, ChevronRight } from "lucide-react";
import { getFormatter, getLocale, getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import { localizedTitle, parseIdFilter } from "@/domain/catalog";
import { addDays, clampWeek, defaultWeek, isDateOnly, mondayOf, termWeekBounds, weekDates } from "@/domain/schedule";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import type { Timetable, TimetableTerm } from "../timetable";
import { TimetableMonth } from "./timetable-month";
import { TimetableWeek } from "./timetable-week";

/** Which term and week the address asks for (`?term=…&week=YYYY-MM-DD`). Anything else is ignored. */
export function parseTimetableParams(raw: Record<string, string | string[] | undefined>): { termId: string | undefined; week: string | undefined } {
  return { termId: parseIdFilter(raw.term), week: typeof raw.week === "string" && isDateOnly(raw.week) ? raw.week : undefined };
}

interface TimetableViewProps {
  data: Timetable;
  /** The shown term: `data.term`, which the caller has checked is not null. */
  term: TimetableTerm;
  /** The week asked for in the address, if any. */
  weekParam: string | undefined;
  /** Today's date in Cambodia. */
  today: string;
  /** The page this is on; the links to other terms and weeks stay on it. */
  path: string;
  /** The page a class links to (its id is added). */
  sectionPath: string;
  noFixedTimeHint: string;
}

/** A timetable with its term and week controls. The student's page and the instructor's page both show this. */
export async function TimetableView({ data, term, weekParam, today, path, sectionPath, noFixedTimeHint }: TimetableViewProps) {
  const t = await getTranslations("timetable");
  const format = await getFormatter();
  const locale = await getLocale();

  // The week shown: the one asked for, kept inside the term's weeks; without one, this week (or the nearest week of the term).
  const week = weekParam ? clampWeek(mondayOf(weekParam), term.startDate, term.endDate) : defaultWeek(today, term.startDate, term.endDate);
  const { first, last } = termWeekBounds(term.startDate, term.endDate);
  const dates = weekDates(week);
  const href = (target: string, monday: string) => `${path}?term=${encodeURIComponent(target)}&week=${monday}`;
  const day = (date: string) => format.dateTime(new Date(`${date}T00:00:00.000Z`), { dateStyle: "medium", timeZone: "UTC" });
  // A narrow phone may put the two dates on two lines, but never breaks inside one.
  const unbroken = (date: string) => day(date).replaceAll(" ", "\u00a0");
  const thisWeek = defaultWeek(today, term.startDate, term.endDate);
  const previous = week > first ? addDays(week, -7) : null;
  const next = week < last ? addDays(week, 7) : null;
  return (
    <>
      {data.terms.length > 1 ? (
        <nav aria-label={t("termLabel")} className="flex flex-wrap items-center gap-2" data-testid="timetable-terms">
          <span className="text-sm font-medium">{t("termLabel")}</span>
          {data.terms.map((choice) => (
            <Link
              key={choice.id}
              href={`${path}?term=${encodeURIComponent(choice.id)}`}
              aria-current={choice.id === term.id ? "page" : undefined}
              className={cn(
                "inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring",
                choice.id === term.id ? "border-primary bg-primary text-primary-foreground" : "border-transparent bg-secondary text-muted-foreground hover:text-foreground",
              )}
            >
              {choice.code}
            </Link>
          ))}
        </nav>
      ) : null}

      <p className="text-sm text-muted-foreground" data-testid="timetable-term">
        {term.code} — {localizedTitle(term.nameEn, term.nameKm, locale)} · {day(term.startDate)} – {day(term.endDate)}
      </p>

      <nav aria-label={t("weekLabel")} className="student-card flex items-center justify-between gap-2 sm:gap-3 rounded-2xl border border-border/60 bg-card px-3 py-2.5 sm:px-4" data-testid="timetable-weeks">
        <Button asChild variant="outline" className={previous ? undefined : "pointer-events-none opacity-50"} aria-disabled={previous ? undefined : true}>
          <Link href={href(term.id, previous ?? week)} aria-label={t("previousWeek")} data-testid="week-previous" tabIndex={previous ? undefined : -1}>
            <ChevronLeft aria-hidden="true" className="rtl:rotate-180" />
            <span className="max-sm:sr-only">{t("previousWeek")}</span>
          </Link>
        </Button>
        <div className="min-w-0 text-center">
          <p role="status" className="text-sm font-semibold text-balance sm:text-base" data-testid="timetable-week-range">
            {t("weekRange", { start: unbroken(dates[0]!), end: unbroken(dates[6]!) })}
          </p>
          {week !== thisWeek ? (
            <Link
              href={href(term.id, thisWeek)}
              className="mt-1 inline-flex items-center rounded-full bg-secondary px-3 py-0.5 text-xs font-medium text-foreground transition-colors outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
              data-testid="week-this"
            >
              {t("thisWeek")}
            </Link>
          ) : null}
        </div>
        <Button asChild variant="outline" className={next ? undefined : "pointer-events-none opacity-50"} aria-disabled={next ? undefined : true}>
          <Link href={href(term.id, next ?? week)} aria-label={t("nextWeek")} data-testid="week-next" tabIndex={next ? undefined : -1}>
            <span className="max-sm:sr-only">{t("nextWeek")}</span>
            <ChevronRight aria-hidden="true" className="rtl:rotate-180" />
          </Link>
        </Button>
      </nav>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_19rem]">
        <TimetableWeek dates={dates} entries={data.entries} today={today} sectionPath={sectionPath} />
        <TimetableMonth week={week} term={term} entries={data.entries} today={today} hrefFor={(date) => href(term.id, date)} />
      </div>

      {data.unscheduled.length > 0 ? (
        <section aria-labelledby="no-fixed-time" className="student-card space-y-3 rounded-2xl border border-border/60 bg-card p-4" data-testid="timetable-unscheduled">
          <h2 id="no-fixed-time" className="text-lg font-semibold">
            {t("noFixedTimeTitle")}
          </h2>
          <p className="text-sm text-muted-foreground">{noFixedTimeHint}</p>
          <ul className="space-y-1.5">
            {data.unscheduled.map((section) => (
              <li key={section.sectionId} className="[overflow-wrap:anywhere]" data-testid="timetable-unscheduled-entry">
                <Link href={`${sectionPath}/${encodeURIComponent(section.sectionId)}`} className="font-medium underline-offset-2 hover:underline">
                  {section.course.code}
                </Link>{" "}
                <span className="text-muted-foreground">
                  {localizedTitle(section.course.titleEn, section.course.titleKm, locale)} · {t("section", { code: section.sectionCode })}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
