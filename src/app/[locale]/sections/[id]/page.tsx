import type { Metadata } from "next";
import { ArrowLeft, CheckCircle2, Info } from "lucide-react";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { SiteHeader } from "@/components/layout/site-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { localizedTitle } from "@/domain/catalog";
import { systemClock, type RegistrationWindowState } from "@/domain/registration";
import { cambodiaMomentFormat, parseDateOnly } from "@/domain/timezone";
import { sectionAvailability, sectionWindowState, type SectionAvailability } from "@/features/registration/browse";
import { RegisterButton } from "@/features/registration/components/register-button";
import { StudentNav } from "@/features/registration/components/student-nav";
import { findBrowsableSection } from "@/features/registration/registrations";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { requireStudent } from "@/server/session";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "sectionDetail" });
  // The same title for every section: the tab title never looks anything up, so it can never leak a section.
  return { title: t("title") };
}

const WINDOW_BADGE: Record<RegistrationWindowState, "success" | "info" | "secondary"> = {
  OPEN: "success",
  NOT_OPEN_YET: "info",
  CLOSED: "secondary",
};

/** The colour of the status line. The words always carry the meaning; colour only backs them up. */
const NOTE_TONE: Record<SectionAvailability, string> = {
  AVAILABLE: "text-success",
  REGISTERED: "text-success",
  SAME_COURSE_REGISTERED: "text-warning",
  NOT_OPEN_YET: "text-muted-foreground",
  CLOSED: "text-muted-foreground",
  FULL: "text-warning",
};

// Section ids are generated UUIDs. Anything else cannot name a section, so it is a 404 before any query runs
// (a stray control character such as %00 would otherwise reach the database and fail there).
const SECTION_ID_SHAPE = /^[A-Za-z0-9_-]{1,100}$/;

// Rendered on every request: it reads the signed-in student's session and cookies, the clock and the live
// seat counts, so nothing about this page may be cached or prerendered.
export default async function SectionDetailPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  // First, so a signed-out visitor is sent to sign in and never learns whether a section exists.
  const student = await requireStudent();

  if (!SECTION_ID_SHAPE.test(id)) notFound();
  // Only PUBLISHED sections come back. An unknown, draft or cancelled section is null: the default 404.
  const section = await findBrowsableSection(student.id, id);
  if (!section) notFound();

  const t = await getTranslations("sectionDetail");
  const tb = await getTranslations("browse");
  const tcat = await getTranslations("catalog");
  const tc = await getTranslations("common");
  const format = await getFormatter();

  const now = systemClock();
  const availability = sectionAvailability(section, now);
  const windowState = sectionWindowState(section, now);

  // Term days have no time and no zone, so they are formatted in UTC, where they are anchored. Registration
  // times are instants, shown in Cambodia time.
  const day = (value: string) => format.dateTime(parseDateOnly(value) ?? new Date(value), { dateStyle: "medium", timeZone: "UTC" });
  const moment = (iso: string) => format.dateTime(new Date(iso), cambodiaMomentFormat(locale));
  // "Opens on" before the window, "closed on" after it; the other states do not mention a date.
  const noteDate = availability === "NOT_OPEN_YET" ? moment(section.registrationOpensAt) : moment(section.registrationClosesAt);
  const Icon = availability === "AVAILABLE" || availability === "REGISTERED" ? CheckCircle2 : Info;
  const description = section.course.description?.trim() ? section.course.description : null;

  const rows: { label: string; value: string; testId?: string }[] = [
    { label: tb("fields.term"), value: `${section.term.code} — ${localizedTitle(section.term.nameEn, section.term.nameKm, locale)}` },
    { label: t("fields.termDates"), value: `${day(section.term.startDate)} – ${day(section.term.endDate)}` },
    { label: tb("fields.section"), value: section.sectionCode },
    { label: tb("fields.credits"), value: String(section.course.credits) },
    {
      label: tb("fields.seats"),
      value: tb("seatsValue", { remaining: section.seatsRemaining, capacity: section.capacity }),
      testId: "seats-left",
    },
    { label: t("fields.registrationOpens"), value: moment(section.registrationOpensAt) },
    { label: t("fields.registrationCloses"), value: moment(section.registrationClosesAt) },
  ];

  return (
    <>
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-card px-3 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        {tc("skipToContent")}
      </a>
      <SiteHeader userName={student.name} />
      <StudentNav current="sections" />
      <main id="main" className="mx-auto w-full max-w-3xl space-y-6 px-4 py-8">
        <Link
          href="/sections"
          className="inline-flex min-h-11 items-center gap-2 rounded-md text-sm font-medium text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft aria-hidden="true" className="size-4 shrink-0 rtl:rotate-180" />
          {t("back")}
        </Link>

        <header className="space-y-3">
          <h1 className="text-2xl font-semibold [overflow-wrap:anywhere] sm:text-3xl">
            {section.course.code}{" "}
            <span className="font-normal text-muted-foreground">
              {localizedTitle(section.course.titleEn, section.course.titleKm, locale)}
            </span>
          </h1>
          <div className="flex flex-wrap gap-2">
            {section.myRegistrationId !== null ? (
              <Badge variant="success" data-testid="registered-badge">
                {tb("registered")}
              </Badge>
            ) : null}
            {section.seatsRemaining === 0 ? <Badge variant="warning">{tb("full")}</Badge> : null}
            <Badge variant={WINDOW_BADGE[windowState]} data-testid="window-state" data-state={windowState}>
              {tb(`windowState.${windowState}`)}
            </Badge>
          </div>
        </header>

        <Card>
          <CardHeader>
            <CardTitle>
              <h2>{t("sectionHeading")}</h2>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-[14rem_1fr]">
              {rows.map((row) => (
                <div key={row.label} className="contents">
                  <dt className="text-sm text-muted-foreground">{row.label}</dt>
                  <dd className="min-w-0 font-medium [overflow-wrap:anywhere]" data-testid={row.testId}>
                    {row.value}
                  </dd>
                </div>
              ))}
            </dl>
            <p className="text-sm text-muted-foreground">{tcat("fields.timeZoneHint")}</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>
              <h2>{t("descriptionHeading")}</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {/* Plain text: React escapes it, so it can never be read as HTML, and the line breaks are kept. */}
            {description ? (
              <p className="whitespace-pre-line [overflow-wrap:anywhere]" data-testid="course-description">
                {description}
              </p>
            ) : (
              <p className="text-muted-foreground">{t("noDescription")}</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>
              <h2>{t("registrationHeading")}</h2>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className={cn("flex items-start gap-2 text-sm", NOTE_TONE[availability])} data-testid="availability-note" data-availability={availability}>
              <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              <span className="min-w-0">{tb(`availability.${availability}`, { date: noteDate })}</span>
            </p>
            {/* Always rendered, so a confirmation survives the refresh that follows a registration. */}
            <RegisterButton sectionId={section.id} canRegister={availability === "AVAILABLE"} />
          </CardContent>
        </Card>
      </main>
    </>
  );
}
