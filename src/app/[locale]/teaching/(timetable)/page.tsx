import type { Metadata } from "next";
import { Users } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PortalPageHeader } from "@/components/layout/portal-shell";
import { TeachingShell } from "@/components/layout/teaching-shell";
import { localizedTitle } from "@/domain/catalog";
import { systemClock } from "@/domain/registration";
import { cambodiaToday } from "@/domain/timezone";
import { CourseCode } from "@/features/catalog/components/course-code";
import { parseTimetableParams, TimetableView } from "@/features/registration/components/timetable-view";
import { getMyTeaching } from "@/features/teaching/teaching";
import { Link } from "@/i18n/navigation";
import { requireInstructor } from "@/server/session";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "teaching" });
  return { title: t("title") };
}

// Rendered on every request: it reads the signed-in instructor's own classes and today's date, so nothing here may be cached.
export default async function TeachingPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const instructor = await requireInstructor();
  const t = await getTranslations("teaching");
  const tt = await getTranslations("timetable");

  const { termId, week } = parseTimetableParams(await searchParams);
  const now = systemClock();
  const { timetable, sections } = await getMyTeaching(instructor.id, { termId }, { clock: () => now });

  return (
    <TeachingShell current="teaching" userName={instructor.name}>
      <PortalPageHeader title={t("title")} description={t("description")} />

      {timetable.term === null ? (
        <p className="student-card student-rise rounded-2xl border border-border/60 bg-card px-4 py-10 text-center text-muted-foreground" data-testid="teaching-empty">
          {t("empty")}
        </p>
      ) : (
        <>
          <TimetableView
            data={timetable}
            term={timetable.term}
            weekParam={week}
            today={cambodiaToday(now)}
            path="/teaching"
            sectionPath="/teaching/sections"
            noFixedTimeHint={t("noFixedTimeHint")}
          />

          <section aria-labelledby="teaching-sections" className="space-y-3">
            <h2 id="teaching-sections" className="text-lg font-semibold">
              {t("sectionsTitle")}
            </h2>
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" data-testid="teaching-sections">
              {sections.map((section) => (
                <li key={section.id} className="student-card min-w-0 rounded-2xl border border-border/60 bg-card p-4">
                  <p className="font-semibold [overflow-wrap:anywhere]">
                    <CourseCode code={section.course.code} /> <span className="font-normal text-muted-foreground">{localizedTitle(section.course.titleEn, section.course.titleKm, locale)}</span>
                  </p>
                  <p className="text-sm text-muted-foreground">{tt("section", { code: section.sectionCode })}</p>
                  <Link
                    href={`/teaching/sections/${encodeURIComponent(section.id)}`}
                    className="mt-2 inline-flex min-h-11 items-center gap-2 rounded-md text-sm font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Users aria-hidden="true" className="size-4" />
                    {t("studentsOf", { count: section.studentCount, capacity: section.capacity })}
                    <span className="sr-only">
                      {" "}
                      {section.course.code} {section.sectionCode}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </TeachingShell>
  );
}
