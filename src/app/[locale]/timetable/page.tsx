import type { Metadata } from "next";
import { BookOpen, CalendarDays } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { EmptyState } from "@/components/empty-state";
import { StudentPageHeader, StudentShell } from "@/components/layout/student-shell";
import { Button } from "@/components/ui/button";
import { systemClock } from "@/domain/registration";
import { cambodiaToday } from "@/domain/timezone";
import { parseTimetableParams, TimetableView } from "@/features/registration/components/timetable-view";
import { getMyTimetable } from "@/features/registration/timetable";
import { Link } from "@/i18n/navigation";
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

  const { termId, week } = parseTimetableParams(await searchParams);
  const now = systemClock();
  const data = await getMyTimetable(student.id, { termId }, { clock: () => now });

  return (
    <StudentShell current="timetable" userName={student.name}>
      <StudentPageHeader title={t("title")} description={t("description")} />

      {data.term === null ? (
        <EmptyState
          icon={CalendarDays}
          testId="timetable-empty"
          action={
            <Button asChild>
              <Link href="/sections">
                <BookOpen aria-hidden="true" />
                {t("browse")}
              </Link>
            </Button>
          }
        >
          {t("empty")}
        </EmptyState>
      ) : (
        <TimetableView data={data} term={data.term} weekParam={week} today={cambodiaToday(now)} path="/timetable" sectionPath="/sections" noFixedTimeHint={t("noFixedTimeHint")} />
      )}
    </StudentShell>
  );
}
