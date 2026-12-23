import type { Metadata } from "next";
import { BellOff } from "lucide-react";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { EmptyState } from "@/components/empty-state";
import { StudentPageHeader, StudentShell } from "@/components/layout/student-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Pagination } from "@/components/ui/pagination";
import { Select } from "@/components/ui/select";
import { cambodiaMomentFormat } from "@/domain/timezone";
import { listMyNotifications } from "@/features/notifications/center";
import { MarkAllReadButton, MarkReadButton } from "@/features/notifications/components/mark-read-buttons";
import { NOTIFICATION_CATEGORIES, NOTIFICATION_PRIORITIES, parseNotificationQuery, RETENTION_DAYS, type NotificationQuery } from "@/features/notifications/query";
import { Link } from "@/i18n/navigation";
import { requireStudent } from "@/server/session";

type SearchParams = Record<string, string | string[] | undefined>;

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "notifications" });
  return { title: t("title") };
}

const PRIORITY_VARIANT = { HIGH: "destructive", MEDIUM: "warning", LOW: "secondary" } as const;

function hrefFor(query: NotificationQuery, page: number): string {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.category) params.set("category", query.category);
  if (query.priority) params.set("priority", query.priority);
  if (page > 1) params.set("page", String(page));
  const text = params.toString();
  return text ? `/notifications?${text}` : "/notifications";
}

export default async function NotificationsPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<SearchParams> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireStudent();
  const t = await getTranslations("notifications");
  const format = await getFormatter();

  const query = parseNotificationQuery(await searchParams);
  const result = await listMyNotifications(user.id, query);
  const filtered = Boolean(query.q || query.category || query.priority);
  const km = locale === "km";

  return (
    <StudentShell current="notifications" userName={user.name}>
      <StudentPageHeader title={t("title")} description={t("description", { days: RETENTION_DAYS })} />

      <form method="get" action={`/${locale}/notifications`} role="search" aria-label={t("searchLabel")} className="student-card grid gap-3 rounded-2xl border border-border/60 bg-card p-4 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_12rem_12rem_auto]" data-testid="notification-filters">
        <div className="space-y-1.5">
          <label htmlFor="q" className="text-sm font-medium">
            {t("searchLabel")}
          </label>
          <Input id="q" name="q" defaultValue={query.q} placeholder={t("searchPlaceholder")} maxLength={100} />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="category" className="text-sm font-medium">
            {t("filters.category")}
          </label>
          <Select id="category" name="category" defaultValue={query.category ?? ""}>
            <option value="">{t("filters.all")}</option>
            {NOTIFICATION_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {t(`category.${c}`)}
              </option>
            ))}
          </Select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="priority" className="text-sm font-medium">
            {t("filters.priority")}
          </label>
          <Select id="priority" name="priority" defaultValue={query.priority ?? ""}>
            <option value="">{t("filters.all")}</option>
            {NOTIFICATION_PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {t(`priority.${p}`)}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex items-end gap-3">
          <Button type="submit">{t("filters.apply")}</Button>
          {filtered ? (
            <Button asChild variant="outline">
              <Link href="/notifications">{t("filters.clear")}</Link>
            </Button>
          ) : null}
        </div>
      </form>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p role="status" className="text-sm text-muted-foreground" data-testid="notification-summary">
          {t("summary", { total: result.total, unread: result.unread })}
        </p>
        <MarkAllReadButton disabled={result.unread === 0} />
      </div>

      {result.rows.length === 0 ? (
        <EmptyState icon={BellOff} testId="notifications-empty">
          {filtered ? t("emptyFiltered") : t("empty")}
        </EmptyState>
      ) : (
        <ul className="space-y-3" data-testid="notification-list">
          {result.rows.map((n) => {
            const title = km ? n.titleKm : n.titleEn;
            const message = km ? n.messageKm : n.messageEn;
            const unread = n.readAt === null;
            return (
              <li key={n.id}>
                <Card className="student-card rounded-2xl border-border/60 py-4" data-testid={`notification-${n.id}`} data-unread={unread ? "true" : "false"}>
                  <CardContent className="flex flex-wrap items-start justify-between gap-3">
                    {/* basis-64: on a phone the buttons wrap under the text instead of squeezing it into a narrow column. */}
                    <div className="min-w-0 flex-1 basis-64 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        {unread ? (
                          <Badge variant="info">{t("unread")}</Badge>
                        ) : null}
                        <Badge variant={PRIORITY_VARIANT[n.priority]}>{t(`priority.${n.priority}`)}</Badge>
                        <Badge variant="outline">{t(`category.${n.category}`)}</Badge>
                        <span className="text-xs text-muted-foreground">{format.dateTime(new Date(n.createdAt), cambodiaMomentFormat(locale))}</span>
                      </div>
                      <h2 className={unread ? "text-base font-semibold [overflow-wrap:anywhere]" : "text-base font-medium [overflow-wrap:anywhere]"}>
                        <Link href={`/notifications/${encodeURIComponent(n.id)}`} className="outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
                          {title}
                        </Link>
                      </h2>
                      <p className="line-clamp-2 text-sm text-muted-foreground [overflow-wrap:anywhere]">{message}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button asChild size="sm" variant="ghost">
                        <Link href={`/notifications/${encodeURIComponent(n.id)}`}>
                          {t("open")}
                          <span className="sr-only"> {title}</span>
                        </Link>
                      </Button>
                      {unread ? <MarkReadButton id={n.id} /> : null}
                    </div>
                  </CardContent>
                </Card>
              </li>
            );
          })}
        </ul>
      )}

      <Pagination
        page={result.page}
        pageCount={result.pageCount}
        hrefFor={(page) => hrefFor(query, page)}
        labels={{ navigation: t("pagination.label"), previous: t("pagination.previous"), next: t("pagination.next"), position: t("pagination.position", { page: result.page, count: result.pageCount }) }}
      />
    </StudentShell>
  );
}
