import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { StudentPageHeader, StudentShell } from "@/components/layout/student-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cambodiaMomentFormat } from "@/domain/timezone";
import { getMyNotification } from "@/features/notifications/center";
import { MarkReadButton } from "@/features/notifications/components/mark-read-buttons";
import { Link } from "@/i18n/navigation";
import { requireStudent } from "@/server/session";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "notifications" });
  return { title: t("title") };
}

const PRIORITY_VARIANT = { HIGH: "destructive", MEDIUM: "warning", LOW: "secondary" } as const;

type Snapshot = { courseCode?: unknown; courseTitleEn?: unknown; courseTitleKm?: unknown; sectionCode?: unknown; termCode?: unknown };
const asText = (value: unknown) => (typeof value === "string" ? value : null);

/** One section as it was when the notification was sent, from what the notification kept. Null when it holds nothing usable. */
function describeSection(value: unknown, km: boolean): string | null {
  if (value === null || typeof value !== "object") return null;
  const s = value as Snapshot;
  const code = asText(s.courseCode);
  if (!code) return null;
  const title = (km ? asText(s.courseTitleKm) : null) ?? asText(s.courseTitleEn) ?? "";
  return [`${code} ${title}`.trim(), asText(s.sectionCode), asText(s.termCode)].filter(Boolean).join(" · ");
}

export default async function NotificationPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const user = await requireStudent();
  const t = await getTranslations("notifications");
  const format = await getFormatter();
  const km = locale === "km";

  // Opening a notification never marks it as read. Marking is its own button.
  const notification = await getMyNotification(user.id, id);
  if (!notification) notFound();

  const snapshot = notification.snapshot as { from?: unknown; to?: unknown } | null;
  const lines: { label: string; text: string }[] = [];
  const single = describeSection(notification.snapshot, km);
  if (single) lines.push({ label: t("snapshot.section"), text: single });
  const from = describeSection(snapshot?.from, km);
  const to = describeSection(snapshot?.to, km);
  if (from) lines.push({ label: t("snapshot.from"), text: from });
  if (to) lines.push({ label: t("snapshot.to"), text: to });

  const link = notification.link;
  const unread = notification.readAt === null;

  return (
    <StudentShell current="notifications" userName={user.name}>
      <StudentPageHeader title={km ? notification.titleKm : notification.titleEn}>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={PRIORITY_VARIANT[notification.priority]}>{t(`priority.${notification.priority}`)}</Badge>
          <Badge variant="outline">{t(`category.${notification.category}`)}</Badge>
          <span className="text-sm text-muted-foreground">{format.dateTime(new Date(notification.createdAt), cambodiaMomentFormat(locale))}</span>
        </div>
      </StudentPageHeader>

      <Card className="student-card rounded-2xl border-border/60">
        <CardContent className="space-y-5">
          <p className="whitespace-pre-wrap [overflow-wrap:anywhere]" data-testid="notification-message">
            {km ? notification.messageKm : notification.messageEn}
          </p>

          {lines.length > 0 ? (
            <div className="space-y-2 rounded-lg bg-secondary p-4">
              <p className="text-sm font-medium">{t("snapshot.title")}</p>
              <dl className="space-y-1 text-sm">
                {lines.map((line) => (
                  <div key={line.label} className="grid gap-1 sm:grid-cols-[8rem_minmax(0,1fr)]">
                    <dt className="text-muted-foreground">{line.label}</dt>
                    <dd className="[overflow-wrap:anywhere]">{line.text}</dd>
                  </div>
                ))}
              </dl>
              {!link ? <p className="text-sm text-muted-foreground">{t("snapshot.gone")}</p> : null}
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-3">
            {link?.kind === "registrations" ? (
              <Button asChild>
                <Link href="/registrations">{t("go.registrations")}</Link>
              </Button>
            ) : null}
            {link?.kind === "section" && link.sectionId ? (
              <Button asChild>
                <Link href={`/sections/${encodeURIComponent(link.sectionId)}`}>{t("go.section")}</Link>
              </Button>
            ) : null}
            {link?.kind === "account" ? (
              <Button asChild>
                <Link href="/account">{t("go.account")}</Link>
              </Button>
            ) : null}
            {unread ? <MarkReadButton id={notification.id} /> : null}
            <Button asChild variant="outline">
              <Link href="/notifications">{t("back")}</Link>
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card className="student-card rounded-2xl border-border/60">
        <CardHeader>
          <CardTitle className="text-base">
            <h2>{t("status")}</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground" data-testid="notification-read-state">
            {unread ? t("stateUnread") : t("stateRead", { date: format.dateTime(new Date(notification.readAt as string), cambodiaMomentFormat(locale)) })}
          </p>
        </CardContent>
      </Card>
    </StudentShell>
  );
}
