import type { Metadata } from "next";
import { Pencil } from "lucide-react";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Pagination } from "@/components/ui/pagination";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { UserAvatar } from "@/components/user-avatar";
import { cambodiaMomentFormat } from "@/domain/timezone";
import { getVerifiedSchoolEmail } from "@/features/bbu-email/verification";
import { listSectionChoices, listStudentRegistrations } from "@/features/registration/admin";
import { getStudentSecurity } from "@/features/students/account";
import { listStudentActivities } from "@/features/students/activity-log";
import { parseActivityQuery } from "@/features/students/activity-query";
import { ActivityTable } from "@/features/students/components/activity-table";
import { AccountStatusBadge, EmailStatusBadge, StudentTypeBadge } from "@/features/students/components/badges";
import { EmailRetryButton } from "@/features/students/components/email-retry-button";
import { PhotoUploader } from "@/features/students/components/photo-uploader";
import { RegistrationPanel } from "@/features/students/components/registration-panel";
import { StudentActions } from "@/features/students/components/student-actions";
import { listEmailDeliveries } from "@/features/students/email-delivery";
import { getStudentProfile, listDepartmentHistory } from "@/features/students/students";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { getEmailStatus } from "@/server/email/status";
import { requireAdmin } from "@/server/session";

const TABS = ["overview", "personal", "academic", "registrations", "security", "activity"] as const;
type Tab = (typeof TABS)[number];
type SearchParams = Record<string, string | string[] | undefined>;

export async function generateMetadata({ params }: { params: Promise<{ locale: string; id: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "students.profile" });
  return { title: t("title") };
}

function Fact({ label, children, testId }: { label: string; children: ReactNode; testId?: string }) {
  return (
    <div className="grid min-w-0 gap-1 sm:grid-cols-[12rem_minmax(0,1fr)] sm:gap-x-6">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="min-w-0 font-medium [overflow-wrap:anywhere]" data-testid={testId}>
        {children}
      </dd>
    </div>
  );
}

export default async function StudentProfilePage({ params, searchParams }: { params: Promise<{ locale: string; id: string }>; searchParams: Promise<SearchParams> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const admin = await requireAdmin();

  const profile = await getStudentProfile(admin.id, id);
  if (!profile) notFound();

  const raw = await searchParams;
  const requested = Array.isArray(raw.tab) ? raw.tab[0] : raw.tab;
  const tab: Tab = (TABS as readonly string[]).includes(requested ?? "") ? (requested as Tab) : "overview";

  const t = await getTranslations("students");
  const tp = await getTranslations("students.profile");
  const format = await getFormatter();
  const moment = (iso: string | null) => (iso ? format.dateTime(new Date(iso), cambodiaMomentFormat(locale)) : "-");
  const suspended = profile.accountStatus === "SUSPENDED";

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-center gap-4">
          <UserAvatar userId={profile.id} name={profile.name} photoFile={profile.photoFile} size="md" />
          <div className="min-w-0 space-y-1.5">
            <h1 className="text-2xl font-semibold text-balance [overflow-wrap:anywhere] sm:text-3xl">{profile.name}</h1>
            <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <span data-testid="profile-student-code">{profile.systemStudentId ?? "-"}</span>
              <StudentTypeBadge type={profile.studentType} />
              <AccountStatusBadge status={profile.accountStatus} />
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link href={`/admin/students/${encodeURIComponent(profile.id)}/edit`}>
              <Pencil aria-hidden="true" />
              {t("actions.edit")}
            </Link>
          </Button>
          <StudentActions student={{ id: profile.id, name: profile.name, status: profile.accountStatus }} />
        </div>
      </header>

      <nav aria-label={tp("tabsLabel")}>
        <ul className="glass-bar grid grid-cols-2 gap-1 rounded-[1.6rem] border p-1.5 min-[480px]:grid-cols-3 lg:inline-flex lg:rounded-full">
          {TABS.map((key) => (
            <li key={key}>
              <Link
                href={`/admin/students/${encodeURIComponent(profile.id)}?tab=${key}`}
                aria-current={tab === key ? "page" : undefined}
                data-testid={`tab-${key}`}
                className={cn(
                  "flex h-full min-h-11 items-center justify-center rounded-full px-3 py-2 text-center text-sm leading-tight font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring sm:px-4",
                  tab === key ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:bg-white/80 hover:text-foreground",
                )}
              >
                {tp(`tabs.${key}`)}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {tab === "overview" ? (
        <div className="space-y-6">
          {suspended ? (
            <Alert variant="destructive">
              <AlertTitle>{tp("suspendedTitle")}</AlertTitle>
              <AlertDescription>{tp("suspendedSince", { date: moment(profile.suspendedAt) })}</AlertDescription>
            </Alert>
          ) : null}
          <Card>
            <CardContent>
              <dl className="space-y-4">
                <Fact label={t("columns.email")}>{profile.email}</Fact>
                <Fact label={tp("emailVerification")}>{profile.emailVerified ? tp("verified") : tp("notVerified")}</Fact>
                <Fact label={t("columns.type")}>{profile.studentType ? t(`type.${profile.studentType}`) : "-"}</Fact>
                <Fact label={t("columns.department")}>{profile.department?.name ?? t("noDepartment")}</Fact>
                <Fact label={t("columns.created")}>{moment(profile.createdAt)}</Fact>
                <Fact label={tp("updated")}>{moment(profile.updatedAt)}</Fact>
              </dl>
            </CardContent>
          </Card>
        </div>
      ) : null}

      {tab === "personal" ? (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <Card>
            <CardContent>
              <dl className="space-y-4">
                <Fact label={tp("name")}>{profile.name}</Fact>
                <Fact label={t("columns.email")}>{profile.email}</Fact>
                <Fact label={tp("phone")}>{profile.phone ?? "-"}</Fact>
                <Fact label={tp("gender")}>{profile.gender ? t(`gender.${profile.gender}`) : "-"}</Fact>
                <Fact label={tp("dateOfBirth")}>{profile.dateOfBirth ?? "-"}</Fact>
                <Fact label={tp("address")}>{profile.address ?? "-"}</Fact>
              </dl>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>{tp("photo")}</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <PhotoUploader mode="admin" userId={profile.id} name={profile.name} photoFile={profile.photoFile} />
            </CardContent>
          </Card>
        </div>
      ) : null}

      {tab === "academic" ? <AcademicTab studentId={profile.id} adminId={admin.id} profile={profile} moment={moment} /> : null}

      {tab === "registrations" ? <RegistrationsTab studentId={profile.id} adminId={admin.id} suspended={suspended} moment={moment} /> : null}

      {tab === "security" ? <SecurityTab studentId={profile.id} adminId={admin.id} profile={profile} moment={moment} /> : null}

      {tab === "activity" ? <ActivityTab studentId={profile.id} adminId={admin.id} raw={raw} /> : null}
    </div>
  );
}

type Profile = NonNullable<Awaited<ReturnType<typeof getStudentProfile>>>;

async function AcademicTab({ studentId, adminId, profile, moment }: { studentId: string; adminId: string; profile: Profile; moment: (iso: string | null) => string }) {
  const t = await getTranslations("students");
  const tp = await getTranslations("students.profile");
  const history = await listDepartmentHistory(adminId, studentId);
  const schoolEmail = await getVerifiedSchoolEmail(adminId, studentId);
  return (
    <div className="space-y-6">
      <Card>
        <CardContent>
          <dl className="space-y-4">
            <Fact label={t("columns.studentId")} testId="academic-student-id">
              {profile.systemStudentId ?? "-"}
            </Fact>
            {profile.studentType === "BBU" ? (
              <Fact label={t("columns.universityStudentId")} testId="academic-university-id">
                {profile.universityStudentId ?? <span className="text-muted-foreground">{t("noUniversityId")}</span>}
              </Fact>
            ) : null}
            {profile.legacyStudentId ? (
              <Fact label={t("columns.legacyStudentId")} testId="academic-legacy-id">
                {profile.legacyStudentId}
              </Fact>
            ) : null}
            <Fact label={t("columns.type")}>{profile.studentType ? t(`type.${profile.studentType}`) : "-"}</Fact>
            <Fact label={t("columns.department")}>
              {profile.department ? (
                <>
                  {profile.department.name} {profile.department.active ? null : <Badge variant="secondary">{tp("departmentInactive")}</Badge>}
                </>
              ) : (
                t("noDepartment")
              )}
            </Fact>
            {profile.studentType === "BBU" ? (
              <Fact label={tp("bbuVerified")}>{profile.bbuVerifiedAt ? `${moment(profile.bbuVerifiedAt)}${profile.bbuVerifiedBy ? ` · ${profile.bbuVerifiedBy.name}` : ""}` : tp("notVerified")}</Fact>
            ) : null}
            {schoolEmail ? (
              <Fact label={tp("schoolEmailVerified")} testId="academic-school-email">
                {`${schoolEmail.email} · ${moment(schoolEmail.at.toISOString())}`}
              </Fact>
            ) : null}
          </dl>
        </CardContent>
      </Card>

      <section aria-labelledby="department-history" className="space-y-3">
        <h2 id="department-history" className="text-lg font-semibold">
          {tp("departmentHistory")}
        </h2>
        {history.length === 0 ? (
          <p className="rounded-lg border bg-card px-4 py-6 text-center text-muted-foreground">{tp("noDepartmentHistory")}</p>
        ) : (
          <Table stackOnMobile data-testid="department-history">
            <TableHeader>
              <TableRow>
                <TableHead>{tp("history.when")}</TableHead>
                <TableHead>{tp("history.from")}</TableHead>
                <TableHead>{tp("history.to")}</TableHead>
                <TableHead>{tp("history.by")}</TableHead>
                <TableHead>{tp("history.reason")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {history.map((h) => (
                <TableRow key={h.id}>
                  <TableCell label={tp("history.when")} className="text-sm">{moment(h.createdAt)}</TableCell>
                  <TableCell label={tp("history.from")}>{h.from ?? "-"}</TableCell>
                  <TableCell label={tp("history.to")}>{h.to ?? "-"}</TableCell>
                  <TableCell label={tp("history.by")}>{h.changedBy}</TableCell>
                  <TableCell label={tp("history.reason")} className="[overflow-wrap:anywhere]">{h.reason === "INITIAL" ? tp("history.initial") : (h.reason ?? "-")}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>
    </div>
  );
}

async function RegistrationsTab({ studentId, adminId, suspended, moment }: { studentId: string; adminId: string; suspended: boolean; moment: (iso: string | null) => string }) {
  const [registrations, choices] = await Promise.all([listStudentRegistrations(adminId, studentId), listSectionChoices(adminId, studentId)]);
  const withText = registrations.map((r) => ({ ...r, registeredAtText: moment(r.registeredAt), cancelledAtText: r.cancelledAt ? moment(r.cancelledAt) : null }));
  return <RegistrationPanel studentId={studentId} suspended={suspended} registrations={withText} choices={choices} />;
}

async function SecurityTab({ studentId, adminId, profile, moment }: { studentId: string; adminId: string; profile: Profile; moment: (iso: string | null) => string }) {
  const t = await getTranslations("students");
  const tp = await getTranslations("students.profile");
  const te = await getTranslations("students.email");
  const tr = await getTranslations("students.reasons.suspend");
  const [security, deliveries] = await Promise.all([getStudentSecurity(adminId, studentId), listEmailDeliveries(adminId, studentId)]);
  const suspended = profile.accountStatus === "SUSPENDED";
  // Whether this server can send email at all (see getEmailStatus): when it cannot, the emails below are Failed, and the page says why.
  const emailStatus = getEmailStatus();
  // A failure is always one of a few safe codes (see safeErrorCode); an HTTP status is shown as a sentence with its number.
  const errorText = (code: string) => (code.startsWith("HTTP_") ? te("errors.HTTP", { status: code.slice(5) }) : te.has(`errors.${code}` as never) ? te(`errors.${code}` as never) : te("errors.ERROR"));

  return (
    <div className="space-y-6">
      <Card>
        <CardContent>
          <dl className="space-y-4">
            <Fact label={t("columns.status")}>
              <AccountStatusBadge status={profile.accountStatus} />
            </Fact>
            <Fact label={tp("passwordChange")}>{security.mustChangePassword ? tp("passwordChangePending") : tp("passwordChangeNone")}</Fact>
            <Fact label={tp("activeSessions")} testId="active-sessions">
              {security.activeSessions}
            </Fact>
            {profile.suspendedAt ? (
              <>
                <Fact label={tp("lastSuspension")}>
                  {moment(profile.suspendedAt)}
                  {profile.suspendedBy ? ` · ${profile.suspendedBy.name}` : ""}
                </Fact>
                <Fact label={tp("suspensionReason")}>{profile.suspensionReason ? (tr.has(profile.suspensionReason as never) ? tr(profile.suspensionReason as never) : profile.suspensionReason) : "-"}</Fact>
                {profile.suspensionNote ? <Fact label={tp("suspensionNote")}>{profile.suspensionNote}</Fact> : null}
              </>
            ) : null}
            {profile.reactivatedAt && !suspended ? (
              <Fact label={tp("lastReactivation")}>
                {moment(profile.reactivatedAt)}
                {profile.reactivatedBy ? ` · ${profile.reactivatedBy.name}` : ""}
              </Fact>
            ) : null}
          </dl>
        </CardContent>
      </Card>

      <section aria-labelledby="email-deliveries" className="space-y-3">
        <h2 id="email-deliveries" className="text-lg font-semibold">
          {te("title")}
        </h2>
        <p className="text-sm text-muted-foreground">{te("explain")}</p>
        {emailStatus.issue ? (
          <Alert variant="warning" data-testid="email-off-banner" data-issue={emailStatus.issue}>
            <AlertTitle>{te("off.title")}</AlertTitle>
            <AlertDescription>{emailStatus.issue === "DISABLED_ON_PURPOSE" ? te("off.onPurpose") : te("off.notSet")}</AlertDescription>
          </Alert>
        ) : null}
        {deliveries.length === 0 ? (
          <p className="rounded-lg border bg-card px-4 py-6 text-center text-muted-foreground" data-testid="no-emails">
            {te("none")}
          </p>
        ) : (
          <ul className="space-y-4" data-testid="email-deliveries">
            {deliveries.map((d) => (
              <li key={d.id} className="space-y-3 rounded-lg border bg-card p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium" data-testid="email-kind">{te(`kinds.${d.kind}`)}</span>
                    <EmailStatusBadge status={d.status} />
                    <span className="text-sm text-muted-foreground">{te("attempts", { count: d.attempts })}</span>
                  </div>
                  {d.canRetry ? <EmailRetryButton deliveryId={d.id} /> : null}
                </div>
                <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
                  {te("to")}: {d.toEmail}
                </p>
                <p className="text-sm text-muted-foreground" data-testid="email-last-attempt">
                  {d.lastAttemptAt ? te("lastAttempt", { date: moment(d.lastAttemptAt) }) : te("notAttempted")}
                </p>
                {d.status === "RETRYING" && d.nextAttemptAt ? <p className="text-sm">{te("nextAttempt", { date: moment(d.nextAttemptAt) })}</p> : null}
                {d.canRetry && d.retryAvailableAt ? <p className="text-sm text-muted-foreground">{te("retryFrom", { date: moment(d.retryAvailableAt) })}</p> : null}
                {d.lastError && d.status !== "SENT" ? (
                  <p className="text-sm text-destructive">
                    {te("lastError")}: {errorText(d.lastError)}
                  </p>
                ) : null}
                {d.attemptsLog.length > 0 ? (
                  <ol className="space-y-1 border-s ps-4 text-sm">
                    {d.attemptsLog.map((a) => (
                      <li key={a.attemptNo}>
                        <span className="font-medium">#{a.attemptNo}</span> · {moment(a.at)} · {a.success ? te("attemptOk") : te("attemptFailed")}
                        {a.manual ? ` · ${te("manual", { name: a.actorName ?? "-" })}` : ""}
                        {a.error ? ` · ${errorText(a.error)}` : ""}
                      </li>
                    ))}
                  </ol>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

async function ActivityTab({ studentId, adminId, raw }: { studentId: string; adminId: string; raw: SearchParams }) {
  const tp = await getTranslations("students.profile");
  const query = parseActivityQuery({ page: raw.page });
  const result = await listStudentActivities(adminId, studentId, query);
  return (
    <div className="space-y-4">
      {result.rows.length === 0 ? (
        <p className="rounded-lg border bg-card px-4 py-8 text-center text-muted-foreground">{tp("noActivity")}</p>
      ) : (
        <ActivityTable rows={result.rows} showStudent={false} />
      )}
      <Pagination
        page={result.page}
        pageCount={result.pageCount}
        hrefFor={(page) => `/admin/students/${encodeURIComponent(studentId)}?tab=activity${page > 1 ? `&page=${page}` : ""}`}
        labels={{ navigation: tp("pagination.label"), previous: tp("pagination.previous"), next: tp("pagination.next"), position: tp("pagination.position", { page: result.page, count: result.pageCount }) }}
      />
    </div>
  );
}
