import type { Metadata } from "next";
import { BookOpen } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { SiteHeader } from "@/components/layout/site-header";
import { Button } from "@/components/ui/button";
import { RegistrationCard } from "@/features/registration/components/registration-card";
import { StudentNav } from "@/features/registration/components/student-nav";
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
  const tc = await getTranslations("common");

  // Only this student's own registrations come back (the id is the session's), active ones first, then
  // the cancelled ones as history, newest first within each.
  const registrations = await listMyRegistrations(student.id);
  const hasActive = registrations.some((r) => r.status === "ACTIVE");

  return (
    <>
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-card px-3 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        {tc("skipToContent")}
      </a>
      <SiteHeader userName={student.name} />
      <StudentNav current="registrations" />
      <main id="main" className="mx-auto w-full max-w-5xl space-y-6 px-4 py-8">
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold sm:text-3xl">{t("title")}</h1>
          <p className="text-muted-foreground">{t("description")}</p>
        </div>

        {registrations.length === 0 ? (
          <div className="space-y-4 rounded-lg border bg-card px-4 py-8 text-center" data-testid="registrations-empty">
            <p className="text-muted-foreground">{t("empty")}</p>
            <Button asChild>
              <Link href="/sections">
                <BookOpen aria-hidden="true" />
                {tn("browse")}
              </Link>
            </Button>
          </div>
        ) : (
          <>
            {!hasActive ? (
              <p className="rounded-lg border bg-card px-4 py-3 text-sm text-muted-foreground" data-testid="registrations-no-active">
                {t("noActive")}
              </p>
            ) : null}
            {/* One list, keyed by registration, so a card keeps its state (and its confirmation message) when
                a cancellation moves it from the active registrations to the history. */}
            <ul aria-label={t("listLabel")} className="grid gap-4 md:grid-cols-2" data-testid="registrations-list">
              {registrations.map((registration) => (
                <li key={registration.id} className="min-w-0">
                  <RegistrationCard registration={registration} locale={locale} />
                </li>
              ))}
            </ul>
          </>
        )}
      </main>
    </>
  );
}
