import type { Metadata } from "next";
import { BookOpen, ChevronLeft, ChevronRight } from "lucide-react";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { StudentPageHeader, StudentShell } from "@/components/layout/student-shell";
import { Button } from "@/components/ui/button";
import { localizedTitle, parseIdFilter } from "@/domain/catalog";
import { systemClock } from "@/domain/registration";
import { addDays, clampWeek, defaultWeek, isDateOnly, mondayOf, termWeekBounds, weekDates } from "@/domain/schedule";
import { cambodiaToday } from "@/domain/timezone";
import { TimetableWeek } from "@/features/registration/components/timetable-week";
import { getMyTimetable } from "@/features/registration/timetable";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { requireStudent } from "@/server/session";

type SearchParams = Record<string, string | string[] | undefined>;

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "timetable" });
  return { title: t("title") };
}

// Rendered on every request: it reads the signed-in student's own registrations and today's date, so nothing here may be cached.
export default async function TimetablePage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<SearchParams> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const student = await requireStudent();
  const t = await getTranslations("timetable");
  const format = await getFormatter();

  const raw = await searchParams;
  const termId = parseIdFilter(raw.term);
  const weekParam = typeof raw.week === "string" && isDateOnly(raw.week) ? raw.week : undefined;

  const now = systemClock();
  const today = cambodiaToday(now);
  const data = await getMyTimetable(student.id, { termId }, { clock: () => now });
  const term = data.term;

  return (
    <StudentShell current="timetable" userName={student.name}>
      <StudentPageHeader title={t("title")} description={t("description")} />

      {term === null ? (
        <div className="student-card student-rise space-y-4 rounded-2xl border border-border/60 bg-card px-4 py-10 text-center" data-testid="timetable-empty">
          <p className="text-muted-foreground">{t("empty")}</p>
          <Button asChild>
            <Link href="/sections">
              <BookOpen aria-hidden="true" />
              {t("browse")}
            </Link>
          </Button>
        </div>
      ) : (
        (() => {
          // The week shown: the one asked for, kept inside the term's weeks; without one, this week (or the nearest week of the term).
          const week = weekParam ? clampWeek(mondayOf(weekParam), term.startDate, term.endDate) : defaultWeek(today, term.startDate, term.endDate);
          const { first, last } = termWeekBounds(term.startDate, term.endDate);
          const dates = weekDates(week);
          const href = (target: string, monday: string) => `/timetable?term=${encodeURIComponent(target)}&week=${monday}`;
          const day = (date: string) => format.dateTime(new Date(`${date}T00:00:00.000Z`), { dateStyle: "medium", timeZone: "UTC" });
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
                      href={`/timetable?term=${encodeURIComponent(choice.id)}`}
                      aria-current={choice.id === term.id ? "page" : undefined}
                      className={cn(
                        "inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        choice.id === term.id ? "border-primary bg-accent text-accent-foreground" : "border-border bg-card text-muted-foreground hover:text-foreground",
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

              <nav aria-label={t("weekLabel")} className="flex flex-wrap items-center justify-between gap-3" data-testid="timetable-weeks">
                <Button asChild variant="outline" className={previous ? undefined : "pointer-events-none opacity-50"} aria-disabled={previous ? undefined : true}>
                  <Link href={href(term.id, previous ?? week)} aria-label={t("previousWeek")} data-testid="week-previous" tabIndex={previous ? undefined : -1}>
                    <ChevronLeft aria-hidden="true" className="rtl:rotate-180" />
                    <span className="max-sm:sr-only">{t("previousWeek")}</span>
                  </Link>
                </Button>
                <div className="text-center">
                  <p role="status" className="font-semibold" data-testid="timetable-week-range">
                    {t("weekRange", { start: day(dates[0]!), end: day(dates[6]!) })}
                  </p>
                  {week !== thisWeek ? (
                    <Link href={href(term.id, thisWeek)} className="text-sm font-medium text-primary underline-offset-4 hover:underline" data-testid="week-this">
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

              <TimetableWeek dates={dates} entries={data.entries} today={today} />

              {data.unscheduled.length > 0 ? (
                <section aria-labelledby="no-fixed-time" className="student-card space-y-3 rounded-2xl border border-border/60 bg-card p-4" data-testid="timetable-unscheduled">
                  <h2 id="no-fixed-time" className="text-lg font-semibold">
                    {t("noFixedTimeTitle")}
                  </h2>
                  <p className="text-sm text-muted-foreground">{t("noFixedTimeHint")}</p>
                  <ul className="space-y-1.5">
                    {data.unscheduled.map((section) => (
                      <li key={section.registrationId} className="[overflow-wrap:anywhere]" data-testid="timetable-unscheduled-entry">
                        <Link href={`/sections/${encodeURIComponent(section.sectionId)}`} className="font-medium underline-offset-2 hover:underline">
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
        })()
      )}
    </StudentShell>
  );
}
