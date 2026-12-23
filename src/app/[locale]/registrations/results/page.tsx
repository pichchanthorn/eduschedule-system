import type { Metadata } from "next";
import { ClipboardCheck, DatabaseZap } from "lucide-react";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { EmptyState } from "@/components/empty-state";
import { StudentPageHeader, StudentShell } from "@/components/layout/student-shell";
import { parseDateOnly } from "@/domain/timezone";
import { ResultCard } from "@/features/gradebook/components/result-card";
import { GradebookError } from "@/features/gradebook/errors";
import { listMyResults } from "@/features/gradebook/gradebook";
import { requireStudent } from "@/server/session";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "gradebook" });
  return { title: t("mine.title") };
}

// Rendered on every request: it reads the signed-in student's own marks and scores, so nothing here may be cached.
export default async function MyResultsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const student = await requireStudent();
  const t = await getTranslations("gradebook");
  const format = await getFormatter();

  // Only this student's own rows come back: the id is the session's.
  const results = await listMyResults(student.id).catch((error: unknown) => {
    if (error instanceof GradebookError && error.code === "NOT_READY") return null;
    throw error;
  });
  const day = (value: string) => format.dateTime(parseDateOnly(value)!, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

  return (
    <StudentShell current="registrations" userName={student.name}>
      <StudentPageHeader title={t("mine.title")} description={t("mine.description")} />
      {results === null ? (
        <EmptyState icon={DatabaseZap} testId="gradebook-not-ready">
          {t("errors.NOT_READY")}
        </EmptyState>
      ) : results.length === 0 ? (
        <EmptyState icon={ClipboardCheck} testId="results-empty">
          {t("mine.empty")}
        </EmptyState>
      ) : (
        <ul className="grid items-start gap-5 lg:grid-cols-2" data-testid="results">
          {results.map((entry) => (
            <li key={entry.section.id} className="min-w-0">
              <ResultCard entry={entry} locale={locale} day={day} />
            </li>
          ))}
        </ul>
      )}
    </StudentShell>
  );
}
