import type { Metadata } from "next";
import {
  BookOpen,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  LayoutDashboard,
  ListChecks,
  MinusCircle,
  UserPlus,
} from "lucide-react";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import type { CSSProperties, ReactNode } from "react";
import { AdminShell } from "@/components/layout/admin-shell";
import { PortalPageHeader } from "@/components/layout/portal-shell";
import { StudentPageHeader, StudentShell } from "@/components/layout/student-shell";
import { TeachingShell } from "@/components/layout/teaching-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getAccountKind, isBbuDiscountEligible } from "@/domain/account";
import { localizedTitle } from "@/domain/catalog";
import { CourseCode } from "@/features/catalog/components/course-code";
import { CoursePoster } from "@/features/catalog/components/course-poster";
import { systemClock } from "@/domain/registration";
import { cambodiaMomentFormat } from "@/domain/timezone";
import { groupSectionsByTerm, sectionAvailability, termWindowState } from "@/features/registration/browse";
import { OverviewStat } from "@/features/registration/components/overview-stat";
import { listBrowsableSections, listMyRegistrations } from "@/features/registration/registrations";
import { MyProfileCard } from "@/features/students/components/my-profile-card";
import { PhotoUploader } from "@/features/students/components/photo-uploader";
import { getMyProfile } from "@/features/students/students";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { requireUser, type CurrentUser } from "@/server/session";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "account" });
  return { title: t("title") };
}

/** How many rows each preview list on the student overview shows. The full lists are one click away. */
const PREVIEW_LIMIT = 3;

/** The account facts, as one description list. Shared by the student overview and the administrator's page. */
async function AccountFacts({ user }: { user: CurrentUser }) {
  const t = await getTranslations("account");
  const format = await getFormatter();
  const kind = getAccountKind(user);
  const eligible = isBbuDiscountEligible(user);

  // The layout follows the width of the card holding the list (a container query), not the width of the
  // screen: a wide card (the administrator's page, or the overview when it stacks) shows label and value
  // side by side, and a narrow one (the overview's side card) stacks each label above its value.
  return (
    <div className="@container">
      <dl className="space-y-4">
        <Fact label={t("accountType")} testId="account-kind">
          {t(`kind.${kind}`)}
        </Fact>

        {user.systemStudentId ? (
          <Fact label={t("studentId")} testId="account-student-id" className="[overflow-wrap:anywhere]">
            {user.systemStudentId}
          </Fact>
        ) : null}

        {user.universityStudentId ? (
          <Fact label={t("universityStudentId")} testId="account-university-id" className="[overflow-wrap:anywhere]">
            {user.universityStudentId}
          </Fact>
        ) : null}

        <Fact label={t("bbuStatus")} testId="bbu-status" className="text-pretty">
          {user.bbuVerifiedAt
            ? t("verified", {
                date: format.dateTime(user.bbuVerifiedAt, { dateStyle: "long", timeZone: "Asia/Phnom_Penh" }),
              })
            : t("notVerified")}
        </Fact>

        <Fact label={t("discount")} testId="discount-eligibility" className="space-y-1 font-normal">
          <span
            className={
              eligible
                ? "inline-flex items-center gap-1.5 font-medium text-success"
                : "inline-flex items-center gap-1.5 font-medium text-muted-foreground"
            }
          >
            {eligible ? <CheckCircle2 aria-hidden="true" className="size-4" /> : <MinusCircle aria-hidden="true" className="size-4" />}
            {eligible ? t("eligible") : t("notEligible")}
          </span>
          <p className="text-sm text-pretty text-muted-foreground">{t("discountNote")}</p>
        </Fact>
      </dl>
    </div>
  );
}

/** One label and its value. Stacked while the card is narrow; label column plus value column once it is wide. */
function Fact({
  label,
  testId,
  className,
  children,
}: {
  label: string;
  testId?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className="grid min-w-0 gap-1 @md:grid-cols-[14rem_minmax(0,1fr)] @md:gap-x-6">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd data-testid={testId} className={cn("min-w-0 font-medium", className)}>
        {children}
      </dd>
    </div>
  );
}

/**
 * The student's overview. Everything on it comes from what already exists: the student's own registrations,
 * the published sections and the domain's own availability and window rules (the same ones the browse and
 * detail pages use). It decides and changes nothing.
 */
async function StudentOverview({ user, locale }: { user: CurrentUser; locale: string }) {
  const t = await getTranslations("account");
  const tr = await getTranslations("myRegistrations");
  const tb = await getTranslations("browse");
  const tn = await getTranslations("studentNav");
  const format = await getFormatter();

  const now = systemClock();
  const [registrations, sections, profile] = await Promise.all([listMyRegistrations(user.id), listBrowsableSections(user.id), getMyProfile(user.id)]);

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
    "flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl px-3 py-3 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring";

  return (
    <StudentShell current="account" userName={user.name}>
      <StudentPageHeader title={t("welcome", { name: user.name })} description={t("overviewDescription")}>
        <Badge variant="info">{t(`kind.${kind}`)}</Badge>
      </StudentPageHeader>

      <section aria-label={t("stats.label")}>
        <dl className="grid gap-4 sm:grid-cols-3">
          <OverviewStat index={0} testId="stat-active-registrations" icon={ListChecks} label={t("stats.activeRegistrations")} value={String(active.length)} />
          <OverviewStat index={1} testId="stat-available-sections" icon={BookOpen} label={t("stats.available")} value={String(available.length)} />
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

      {/* Two columns only where the page is wide enough for both (the menu takes 16rem on desktop): below xl the
          cards stack, so the account details are never squeezed into a few words per line. */}
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_26rem]">
        <div className="min-w-0 space-y-6">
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
                  {active.slice(0, PREVIEW_LIMIT).map((r) => (
                    <li key={r.id} className={rowClass}>
                      <div className="flex min-w-0 items-center gap-3">
                        {/* A small 16:9 poster from 640px up; hidden on phones, where the row has no room for it. */}
                        <CoursePoster posterUploadId={r.section.course.posterUploadId} posterKey={r.section.course.imageKey} courseCode={r.section.course.code} alt={localizedTitle(r.section.course.titleEn, r.section.course.titleKm, locale)} variant="thumb" className="hidden w-24 shrink-0 rounded-lg sm:block" />
                        <span className="min-w-0 [overflow-wrap:anywhere]">
                          <CourseCode code={r.section.course.code} />{" "}
                          {localizedTitle(r.section.course.titleEn, r.section.course.titleKm, locale)}
                          <span className="block text-sm text-muted-foreground">
                            {tb("fields.term")}: {r.section.term.code} · {tb("fields.section")}: {r.section.sectionCode}
                          </span>
                        </span>
                      </div>
                      <Badge variant="success">{tr("status.ACTIVE")}</Badge>
                    </li>
                  ))}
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
                      <Link href={`/sections/${encodeURIComponent(s.id)}`} className={`${rowClass} hover:bg-secondary`}>
                        <div className="flex min-w-0 items-center gap-3">
                          <CoursePoster posterUploadId={s.course.posterUploadId} posterKey={s.course.imageKey} courseCode={s.course.code} alt={localizedTitle(s.course.titleEn, s.course.titleKm, locale)} variant="thumb" className="hidden w-24 shrink-0 rounded-lg sm:block" />
                          <span className="min-w-0 [overflow-wrap:anywhere]">
                            <CourseCode code={s.course.code} />{" "}
                            {localizedTitle(s.course.titleEn, s.course.titleKm, locale)}
                            <span className="block text-sm text-muted-foreground">
                              {tb("fields.term")}: {s.term.code} · {tb("fields.section")}: {s.sectionCode}
                            </span>
                          </span>
                        </div>
                        <span className="text-sm font-medium">
                          {tb("fields.seats")}: {tb("seatsValue", { remaining: s.seatsRemaining, capacity: s.capacity })}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="min-w-0 space-y-6">
          <Card className="student-card student-rise rounded-2xl border-border/60" style={{ "--i": 2 } as CSSProperties} data-testid="profile-photo-card">
            <CardHeader>
              <CardTitle>
                <h2>{t("photoTitle")}</h2>
              </CardTitle>
              <CardDescription>{t("photoDescription")}</CardDescription>
            </CardHeader>
            <CardContent>
              <PhotoUploader mode="own" userId={user.id} name={user.name} photoFile={user.photoFile} />
            </CardContent>
          </Card>
          {profile ? <MyProfileCard profile={profile} locale={locale} /> : null}
          <Card className="student-card student-rise rounded-2xl border-border/60" style={{ "--i": 3 } as CSSProperties}>
            <CardHeader>
              <CardTitle>
                <h2>{t("detailsTitle")}</h2>
              </CardTitle>
              <CardDescription className="[overflow-wrap:anywhere]">
                {user.name} · {user.email}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <AccountFacts user={user} />
            </CardContent>
          </Card>

          <Card className="student-card student-rise rounded-2xl border-border/60" style={{ "--i": 4 } as CSSProperties} data-testid="student-registration-card">
            <CardHeader>
              <CardTitle>
                <h2>{t("registrationTitle")}</h2>
              </CardTitle>
              <CardDescription>{t("registrationDescription")}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-3">
              <Button asChild>
                <Link href="/sections">
                  <BookOpen aria-hidden="true" />
                  {tn("browse")}
                </Link>
              </Button>
              <Button asChild variant="outline">
                <Link href="/registrations">
                  <ClipboardList aria-hidden="true" />
                  {tn("registrations")}
                </Link>
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </StudentShell>
  );
}

export default async function AccountPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser();

  // Students get the new overview. Administrators keep the page they had, in the original layout.
  if (user.role === "STUDENT") return <StudentOverview user={user} locale={locale} />;

  const t = await getTranslations("account");
  if (user.role === "INSTRUCTOR") {
    // Read-only: an administrator keeps an instructor's name and email address.
    return (
      <TeachingShell current="account" userName={user.name}>
        <PortalPageHeader title={t("title")} description={t("keptByAdministrators")} />
        <Card className="student-card max-w-xl rounded-2xl border-border/60">
          <CardContent>
            <dl className="space-y-4">
              <Fact label={t("accountType")} testId="account-kind">
                {t(`kind.${user.role}`)}
              </Fact>
              <Fact label={t("name")} testId="account-name" className="[overflow-wrap:anywhere]">
                {user.name}
              </Fact>
              <Fact label={t("email")} testId="account-email" className="[overflow-wrap:anywhere]">
                {user.email}
              </Fact>
            </dl>
          </CardContent>
        </Card>
      </TeachingShell>
    );
  }

  // The same frame as the other admin pages, so moving to My account does not change the look.
  return (
    <AdminShell userName={user.name}>
      <div className="w-full max-w-3xl space-y-6">
        <h1 className="text-2xl font-semibold sm:text-3xl">{t("title")}</h1>

        <Card>
          <CardHeader>
            <CardTitle>
              <h2>{user.name}</h2>
            </CardTitle>
            <CardDescription>{user.email}</CardDescription>
          </CardHeader>
          <CardContent>
            <AccountFacts user={user} />
          </CardContent>
        </Card>

        <Card data-testid="profile-photo-card">
          <CardHeader>
            <CardTitle>
              <h2>{t("photoTitle")}</h2>
            </CardTitle>
            <CardDescription>{t("photoDescription")}</CardDescription>
          </CardHeader>
          <CardContent>
            <PhotoUploader mode="own" userId={user.id} name={user.name} photoFile={user.photoFile} />
          </CardContent>
        </Card>

        <Card>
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
      </div>
    </AdminShell>
  );
}
