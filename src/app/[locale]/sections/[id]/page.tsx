import type { Metadata } from "next";
import { CheckCircle2, Info } from "lucide-react";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import type { CSSProperties } from "react";
import { StudentShell } from "@/components/layout/student-shell";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { localizedTitle } from "@/domain/catalog";
import { systemClock, type RegistrationWindowState } from "@/domain/registration";
import { cambodiaMomentFormat, parseDateOnly } from "@/domain/timezone";
import { CourseCode } from "@/features/catalog/components/course-code";
import { CoursePoster } from "@/features/catalog/components/course-poster";
import { ScheduleSummary } from "@/features/catalog/components/schedule-summary";
import { MaterialItem } from "@/features/materials/components/material-item";
import { listMyMaterials } from "@/features/materials/materials";
import { sectionAvailability, sectionWindowState, type SectionAvailability } from "@/features/registration/browse";
import { RegisterSteps } from "@/features/registration/components/register-steps";
import { SectionChip } from "@/features/registration/components/section-chip";
import { findBrowsableSection } from "@/features/registration/registrations";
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
  // Null unless this student is registered in the section now; the check is in the data function.
  const materials = await listMyMaterials(student.id, section.id);

  const t = await getTranslations("sectionDetail");
  const tb = await getTranslations("browse");
  const tcat = await getTranslations("catalog");
  const tsc = await getTranslations("schedule");
  const tm = await getTranslations("materials");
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
    <StudentShell current="sections" userName={student.name}>
      <header className="student-rise space-y-3">
        <h1 className="text-2xl font-semibold text-balance [overflow-wrap:anywhere] sm:text-3xl">
          <CourseCode code={section.course.code} /> <SectionChip code={section.sectionCode} className="text-base sm:text-lg" />{" "}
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

      {/* One grid, so everything exists once in the page: on a narrow screen registering comes first, below the title, then the poster and
          the information cards; from 1024px the information cards fill the left column beside the first two. The poster is the course's
          chosen one, or the neutral photo picked from the course code when none is chosen. */}
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:grid-rows-[auto_1fr]">
        <Card className="student-card student-rise rounded-2xl border-border/60 lg:col-start-2 lg:row-start-1">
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
            <RegisterSteps
              sectionId={section.id}
              termId={section.term.id}
              canRegister={availability === "AVAILABLE"}
              summary={
                <>
                  <p className="font-medium text-foreground [overflow-wrap:anywhere]">
                    <CourseCode code={section.course.code} /> <SectionChip code={section.sectionCode} />
                  </p>
                  <ScheduleSummary meetings={section.meetings} />
                </>
              }
            />
          </CardContent>
        </Card>
        <CoursePoster
          posterUploadId={section.course.posterUploadId}
          uploadSize="large"
          posterKey={section.course.imageKey}
          courseCode={section.course.code}
          alt={localizedTitle(section.course.titleEn, section.course.titleKm, locale)}
          className="student-card student-rise max-w-xl rounded-2xl border border-border/60 lg:col-start-2 lg:row-start-2 lg:max-w-none"
        />
        <div className="min-w-0 space-y-6 lg:col-start-1 lg:row-span-2 lg:row-start-1">
          {materials ? (
            <Card className="student-card student-rise rounded-2xl border-border/60" data-testid="materials">
              <CardHeader>
                <CardTitle>
                  <h2>{tm("title")}</h2>
                </CardTitle>
                <p className="text-sm text-muted-foreground">{materials.length > 0 ? tm("studentDescription") : tm("empty")}</p>
              </CardHeader>
              {materials.length > 0 ? (
                <CardContent>
                  <ul className="space-y-2.5">
                    {materials.map((material) => (
                      <MaterialItem key={material.id} material={material} />
                    ))}
                  </ul>
                </CardContent>
              ) : null}
            </Card>
          ) : null}

          <Card className="student-card student-rise rounded-2xl border-border/60">
            <CardHeader>
              <CardTitle>
                <h2>{t("sectionHeading")}</h2>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {/* The layout follows the width of this card (a container query), not the screen: side by side
                  while the card is wide, each label above its value when it is narrow (for example beside the
                  registration card at 1024px). `break-words` breaks only a word that cannot fit on a line, so
                  Khmer keeps its normal word-boundary line breaks and is not cut inside a syllable. */}
              <div className="@container">
                <dl className="space-y-4">
                  {rows.map((row) => (
                    <div key={row.label} className="grid min-w-0 gap-1 @md:grid-cols-[14rem_minmax(0,1fr)] @md:gap-x-6">
                      <dt className="text-sm text-muted-foreground">{row.label}</dt>
                      <dd className="min-w-0 font-medium break-words text-pretty" data-testid={row.testId}>
                        {row.value}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
              <div className="space-y-1 text-sm" data-testid="section-schedule">
                <h3 className="text-muted-foreground">{tsc("heading")}</h3>
                <ScheduleSummary meetings={section.meetings} instructorName={section.instructorName} />
              </div>
              <p className="text-sm text-muted-foreground">{tcat("fields.timeZoneHint")}</p>
            </CardContent>
          </Card>

          <Card className="student-card student-rise rounded-2xl border-border/60" style={{ "--i": 2 } as CSSProperties}>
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
        </div>
      </div>
    </StudentShell>
  );
}
