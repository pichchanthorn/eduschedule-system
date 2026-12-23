import type { Metadata } from "next";
import { BookOpen, ClipboardCheck, ClipboardList } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { CSSProperties } from "react";
import { EmptyState } from "@/components/empty-state";
import { StudentPageHeader, StudentShell } from "@/components/layout/student-shell";
import { Button } from "@/components/ui/button";
import { RegistrationCard } from "@/features/registration/components/registration-card";
import { listMyRegistrations } from "@/features/registration/registrations";
import { Link } from "@/i18n/navigation";
import { requireStudent } from "@/server/session";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "myRegistrations" });
  return { title: t("title") };
}

// Rendered on every request: it reads the signed-in student's session and cookies and their live
// registrations, so nothing about this page may be cached or prerendered.
export default async function MyRegistrationsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const student = await requireStudent();

  const t = await getTranslations("myRegistrations");
  const tn = await getTranslations("studentNav");
  const tg = await getTranslations("gradebook");

  // Only this student's own registrations come back (the id is the session's), active ones first, then
  // the cancelled ones as history, newest first within each.
  const registrations = await listMyRegistrations(student.id);
  const hasActive = registrations.some((r) => r.status === "ACTIVE");

  return (
    <StudentShell current="registrations" userName={student.name}>
      <StudentPageHeader title={t("title")} description={t("description")}>
        {hasActive ? (
          <Button asChild variant="outline" className="mt-2">
            <Link href="/registrations/results" data-testid="my-results-link">
              <ClipboardCheck aria-hidden="true" />
              {tg("mine.title")}
            </Link>
          </Button>
        ) : null}
      </StudentPageHeader>

      {registrations.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          testId="registrations-empty"
          action={
            <Button asChild>
              <Link href="/sections">
                <BookOpen aria-hidden="true" />
                {tn("browse")}
              </Link>
            </Button>
          }
        >
          {t("empty")}
        </EmptyState>
      ) : (
        <>
          {!hasActive ? (
            <p
              className="rounded-2xl border border-border/60 bg-card px-4 py-3 text-sm text-muted-foreground"
              data-testid="registrations-no-active"
            >
              {t("noActive")}
            </p>
          ) : null}
          {/* One list, keyed by registration, so a card keeps its state (and its confirmation message) when
              a cancellation moves it from the active registrations to the history. */}
          <ul aria-label={t("listLabel")} className="grid gap-5 md:grid-cols-2 xl:grid-cols-3" data-testid="registrations-list">
            {registrations.map((registration, index) => (
              <li key={registration.id} className="student-rise min-w-0" style={{ "--i": Math.min(index, 8) } as CSSProperties}>
                <RegistrationCard registration={registration} locale={locale} />
              </li>
            ))}
          </ul>
        </>
      )}
    </StudentShell>
  );
}
