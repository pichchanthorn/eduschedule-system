import type { Metadata } from "next";
import { BookOpen, CalendarClock, ChevronRight, ClipboardCheck, LayoutDashboard, ListChecks, UserPlus } from "lucide-react";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import type { CSSProperties } from "react";
import { AdminPageHeader } from "@/components/layout/admin-page-header";
import { AdminShell } from "@/components/layout/admin-shell";
import { PortalPageHeader } from "@/components/layout/portal-shell";
import { StudentPageHeader, StudentShell } from "@/components/layout/student-shell";
import { TeachingShell } from "@/components/layout/teaching-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getAccountKind } from "@/domain/account";
import { localizedTitle } from "@/domain/catalog";
import { CourseCode } from "@/features/catalog/components/course-code";
import { CoursePoster } from "@/features/catalog/components/course-poster";
import { ScheduleSummary } from "@/features/catalog/components/schedule-summary";
import { systemClock } from "@/domain/registration";
import { cambodiaMomentFormat, cambodiaToday } from "@/domain/timezone";
import { groupSectionsByTerm, sectionAvailability, termWindowState } from "@/features/registration/browse";
import { NextClassCard } from "@/features/registration/components/next-class-card";
import { OverviewStat } from "@/features/registration/components/overview-stat";
import { SectionChip } from "@/features/registration/components/section-chip";
import { listBrowsableSections, listMyRegistrations } from "@/features/registration/registrations";
import { getMyNextClass } from "@/features/registration/timetable";
import { Fact } from "@/features/students/components/account-facts";
import { PhotoCard, SecurityCard } from "@/features/students/components/profile-cards";
import { Link } from "@/i18n/navigation";
import { requireUser, type CurrentUser } from "@/server/session";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "account" });
  return { title: t("title") };
}

/** How many rows each preview list on the student overview shows. The full lists are one click away. */
const PREVIEW_LIMIT = 3;

/**
 * The student's overview. Everything on it comes from what already exists: the student's own registrations,
 * the published sections and the domain's own availability and window rules (the same ones the browse and
 * detail pages use). It decides and changes nothing.
 */
async function StudentOverview({ user, locale }: { user: CurrentUser; locale: string }) {
  const t = await getTranslations("account");
  const tr = await getTranslations("myRegistrations");
  const tb = await getTranslations("browse");
  const tg = await getTranslations("gradebook");
  const format = await getFormatter();

  const now = systemClock();
  const [registrations, sections, nextClass] = await Promise.all([
    listMyRegistrations(user.id),
    listBrowsableSections(user.id),
    getMyNextClass(user.id, { clock: () => now }),
  ]);

  const active = registrations.filter((r) => r.status === "ACTIVE");
  // "Available" is the browse page's own answer: the window is open, there is a seat, and the student is not already in.
  const available = sections.filter((s) => sectionAvailability(s, now) === "AVAILABLE");
  const nextClose = groupSectionsByTerm(sections)
    .filter((group) => termWindowState(group, now) === "OPEN")
    .map((group) => group.registrationClosesAt)
    .sort()[0];

  const moment = (iso: string) => format.dateTime(new Date(iso), cambodiaMomentFormat(locale));
  const kind = getAccountKind(user);

  const rowClass =
    "group -mx-3 flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-xl px-3 py-3 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring";

  return (
    <StudentShell current="account" userName={user.name}>
      <StudentPageHeader title={t("welcome", { name: user.name })} description={t("overviewDescription")}>
        <div className="flex flex-wrap items-center gap-3">
          <Badge variant="info">{t(`kind.${kind}`)}</Badge>
          {/* The same condition as on My registrations: without an active registration there is nothing to show there. */}
          {active.length > 0 ? (
            <Button asChild variant="outline">
              <Link href="/registrations/results" data-testid="overview-results-link">
                <ClipboardCheck aria-hidden="true" />
                {tg("mine.title")}
              </Link>
            </Button>
          ) : null}
        </div>
      </StudentPageHeader>

      <NextClassCard next={nextClass} today={cambodiaToday(now)} locale={locale} />

      <section aria-label={t("stats.label")}>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
          <OverviewStat index={0} testId="stat-active-registrations" icon={ListChecks} label={t("stats.activeRegistrations")} value={String(active.length)} href="/registrations" />
          <OverviewStat index={1} testId="stat-available-sections" icon={BookOpen} label={t("stats.available")} value={String(available.length)} href="/sections" />
          <OverviewStat
            index={2}
            testId="stat-next-deadline"
            icon={CalendarClock}
            label={t("stats.nextDeadline")}
            value={nextClose ? moment(nextClose) : t("stats.noDeadline")}
            compact
          />
        </dl>
      </section>

      {/* Side by side only where the page is wide enough for both (the menu takes 15rem on desktop). */}
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <Card className="student-card student-rise rounded-2xl border-border/60" style={{ "--i": 3 } as CSSProperties} data-testid="overview-registrations">
          <CardHeader className="flex-row items-center justify-between gap-3">
            <CardTitle>
              <h2>{tr("title")}</h2>
            </CardTitle>
            <Link href="/registrations" className="inline-flex min-h-11 items-center rounded-md text-sm font-medium text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
              {t("viewAll")}
            </Link>
          </CardHeader>
          <CardContent>
            {active.length === 0 ? (
              <p className="text-muted-foreground">{tr("noActive")}</p>
            ) : (
              <ul className="divide-y divide-border">
                {active.slice(0, PREVIEW_LIMIT).map((r) => {
                  const content = (
                    <>
                      <div className="flex min-w-0 flex-1 basis-56 items-center gap-3">
                        {/* A small 16:9 poster from 640px up; hidden on phones, where the row has no room for it. */}
                        <CoursePoster posterUploadId={r.section.course.posterUploadId} posterKey={r.section.course.imageKey} courseCode={r.section.course.code} alt={localizedTitle(r.section.course.titleEn, r.section.course.titleKm, locale)} variant="thumb" className="hidden w-24 shrink-0 rounded-lg sm:block" />
                        <span className="min-w-0 [overflow-wrap:anywhere]">
                          <CourseCode code={r.section.course.code} /> <SectionChip code={r.section.sectionCode} />
                          <span className="mt-1 block">{localizedTitle(r.section.course.titleEn, r.section.course.titleKm, locale)}</span>
                          <span className="block text-sm text-muted-foreground">
                            {tb("fields.term")}: {r.section.term.code}
                          </span>
                        </span>
                      </div>
                      <span className="flex items-center gap-1.5">
                        <Badge variant="success">{tr("status.ACTIVE")}</Badge>
                        {r.section.status === "PUBLISHED" ? (
                          <ChevronRight aria-hidden="true" className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground rtl:rotate-180" />
                        ) : null}
                      </span>
                    </>
                  );
                  return (
                    <li key={r.id}>
                      {r.section.status === "PUBLISHED" ? (
                        <Link href={`/sections/${encodeURIComponent(r.section.id)}`} className={`${rowClass} hover:bg-secondary/80`}>
                          {content}
                        </Link>
                      ) : (
                        <div className={rowClass}>{content}</div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card className="student-card student-rise rounded-2xl border-border/60" style={{ "--i": 4 } as CSSProperties} data-testid="overview-available">
          <CardHeader className="flex-row items-center justify-between gap-3">
            <CardTitle>
              <h2>{t("preview.availableTitle")}</h2>
            </CardTitle>
            <Link href="/sections" className="inline-flex min-h-11 items-center rounded-md text-sm font-medium text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
              {t("viewAll")}
            </Link>
          </CardHeader>
          <CardContent>
            {available.length === 0 ? (
              <p className="text-muted-foreground">{t("preview.availableEmpty")}</p>
            ) : (
              <ul className="divide-y divide-border">
                {available.slice(0, PREVIEW_LIMIT).map((s) => (
                  <li key={s.id}>
                    <Link href={`/sections/${encodeURIComponent(s.id)}`} className={`${rowClass} hover:bg-secondary/80`}>
                      <div className="flex min-w-0 flex-1 basis-56 items-center gap-3">
                        <CoursePoster posterUploadId={s.course.posterUploadId} posterKey={s.course.imageKey} courseCode={s.course.code} alt={localizedTitle(s.course.titleEn, s.course.titleKm, locale)} variant="thumb" className="hidden w-24 shrink-0 rounded-lg sm:block" />
                        {/* The day and time are what a student chooses between two sections of one course by. */}
                        <div className="min-w-0 [overflow-wrap:anywhere]">
                          <CourseCode code={s.course.code} /> <SectionChip code={s.sectionCode} />
                          <span className="mt-1 block">{localizedTitle(s.course.titleEn, s.course.titleKm, locale)}</span>
                          <ScheduleSummary meetings={s.meetings} className="text-sm" />
                          <p className="text-sm font-medium tabular-nums">
                            <span className="font-normal text-muted-foreground">{s.term.code} · </span>
                            {tb("fields.seats")}: {tb("seatsValue", { remaining: s.seatsRemaining, capacity: s.capacity })}
                          </p>
                        </div>
                      </div>
                      <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground rtl:rotate-180" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </StudentShell>
  );
}

export default async function AccountPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser();

  // Students get their overview here; their own details are on /profile.
  if (user.role === "STUDENT") return <StudentOverview user={user} locale={locale} />;

  const t = await getTranslations("account");
  // Instructors and administrators share one page: the photo and password are theirs to change. What only concerns students (BBU
  // verification, the discount) is not on it.
  const cards = (
    <div className="grid max-w-4xl items-start gap-6 lg:grid-cols-2">
      <div className="min-w-0 space-y-6">
        <PhotoCard user={user} />
        <SecurityCard />
      </div>
      <div className="min-w-0 space-y-6">
        <Card className="student-card student-rise">
          <CardHeader>
            <CardTitle>
              <h2>{t("detailsTitle")}</h2>
            </CardTitle>
            {user.role === "INSTRUCTOR" ? <CardDescription>{t("keptByAdministrators")}</CardDescription> : null}
          </CardHeader>
          <CardContent>
            <dl className="space-y-4">
              <Fact label={t("name")} testId="account-name" className="[overflow-wrap:anywhere]">
                {user.name}
              </Fact>
              <Fact label={t("email")} testId="account-email" className="[overflow-wrap:anywhere]">
                {user.email}
              </Fact>
              <Fact label={t("accountType")} testId="account-kind">
                {t(`kind.${user.role}`)}
              </Fact>
            </dl>
          </CardContent>
        </Card>
        {user.role === "ADMIN" ? (
          <Card className="student-card student-rise">
            <CardHeader>
              <CardTitle>
                <h2>{t("adminTools")}</h2>
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-3">
              <Button asChild>
                <Link href="/admin/students/new">
                  <UserPlus aria-hidden="true" />
                  {t("addStudent")}
                </Link>
              </Button>
              <Button asChild variant="outline">
                <Link href="/admin">
                  <LayoutDashboard aria-hidden="true" />
                  {t("openAdmin")}
                </Link>
              </Button>
            </CardContent>
          </Card>
        ) : null}
      </div>
    </div>
  );

  if (user.role === "INSTRUCTOR") {
    return (
      <TeachingShell current="account" userName={user.name}>
        <PortalPageHeader title={t("title")} description={t("instructorDescription")} />
        {cards}
      </TeachingShell>
    );
  }

  // The same frame as the other admin pages, so moving to My account does not change the look.
  return (
    <AdminShell userName={user.name}>
      <AdminPageHeader title={t("title")} description={t("adminDescription")} />
      {cards}
    </AdminShell>
  );
}
