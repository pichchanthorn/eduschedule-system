import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { AdminPageHeader } from "@/components/layout/admin-page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cambodiaMomentFormat, utcToCambodiaLocal } from "@/domain/timezone";
import { getAnnouncement, previewPublish } from "@/features/announcements/announcements";
import { AnnouncementActions } from "@/features/announcements/components/announcement-actions";
import { AnnouncementForm } from "@/features/announcements/components/announcement-form";
import { PRIORITY_VARIANT, STATUS_VARIANT } from "@/features/announcements/components/status";
import { listDepartments } from "@/features/students/departments";
import { Link } from "@/i18n/navigation";
import { requireAdmin } from "@/server/session";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "announcements" });
  return { title: t("title") };
}

const CHANGEABLE = ["title", "content", "priority", "expiresAt"] as const;

export default async function AnnouncementPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const admin = await requireAdmin();
  const t = await getTranslations("announcements");
  const format = await getFormatter();
  const moment = (iso: string | null) => (iso ? format.dateTime(new Date(iso), cambodiaMomentFormat(locale)) : "-");

  const announcement = await getAnnouncement(admin.id, id);
  if (!announcement) notFound();
  const departments = await listDepartments(admin.id);
  const preview = announcement.status === "DRAFT" || announcement.status === "SCHEDULED" ? await previewPublish(admin.id, id) : null;
  const editable = announcement.status !== "ARCHIVED";

  const value = (key: string, v: unknown) => {
    if (v === null || v === undefined || v === "") return "-";
    if (key === "priority") return t(`priority.${String(v)}` as never);
    if (key === "expiresAt") return moment(String(v));
    return String(v);
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader title={announcement.title} description={t("detailDescription")}>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={STATUS_VARIANT[announcement.status]}>{t(`status.${announcement.status}`)}</Badge>
          <Badge variant={PRIORITY_VARIANT[announcement.priority]}>{t(`priority.${announcement.priority}`)}</Badge>
        </div>
      </AdminPageHeader>

      <AnnouncementActions
        id={announcement.id}
        status={announcement.status}
        preview={
          preview
            ? {
                title: preview.title,
                content: preview.content,
                priority: preview.priority,
                audiences: preview.audiences.map((a) => ({ kind: a.kind, departmentName: a.departmentName })),
                publishTime: preview.publishTime,
                recipientCount: preview.recipientCount,
                ready: preview.ready,
              }
            : null
        }
      />

      <Card>
        <CardContent>
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Info label={t("info.audience")}>
              {announcement.audiences.length === 0
                ? "-"
                : announcement.audiences.map((a) => (a.kind === "DEPARTMENT" ? (a.departmentName ?? t("audience.DEPARTMENT")) : t(`audience.${a.kind}`))).join(", ")}
            </Info>
            <Info label={t("info.recipients")}>{announcement.status === "PUBLISHED" || announcement.status === "ARCHIVED" ? announcement.recipientCount : "-"}</Info>
            <Info label={t("info.createdBy")}>
              {announcement.createdBy.name} · {moment(announcement.createdAt)}
            </Info>
            {announcement.publishAt ? <Info label={t("info.scheduledFor")}>{moment(announcement.publishAt)}</Info> : null}
            {announcement.publishedAt ? (
              <Info label={t("info.publishedAt")}>
                {moment(announcement.publishedAt)}
                {announcement.publishedBy ? ` · ${announcement.publishedBy.name}` : ""}
              </Info>
            ) : null}
            {announcement.expiresAt ? <Info label={t("info.expiresAt")}>{moment(announcement.expiresAt)}</Info> : null}
            {announcement.archivedAt ? <Info label={t("info.archivedAt")}>{moment(announcement.archivedAt)}</Info> : null}
            <Info label={t("info.revisions")}>{announcement.revisionCount}</Info>
          </dl>
        </CardContent>
      </Card>

      {editable ? (
        <AnnouncementForm
          departments={departments.map((d) => ({ id: d.id, name: d.name }))}
          announcement={{
            id: announcement.id,
            title: announcement.title,
            content: announcement.content,
            priority: announcement.priority,
            expiresAtLocal: announcement.expiresAt ? utcToCambodiaLocal(new Date(announcement.expiresAt)) : "",
            published: announcement.status === "PUBLISHED",
            kinds: announcement.audiences.filter((a) => a.kind !== "DEPARTMENT").map((a) => a.kind as "ALL" | "BBU" | "EXTERNAL"),
            departmentIds: announcement.audiences.flatMap((a) => (a.departmentId ? [a.departmentId] : [])),
          }}
        />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>{t("archivedContent")}</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{announcement.content}</p>
          </CardContent>
        </Card>
      )}

      <section aria-labelledby="revisions" className="space-y-3">
        <h2 id="revisions" className="text-lg font-semibold">
          {t("revisions.title")}
        </h2>
        {announcement.revisions.length === 0 ? (
          <p className="rounded-lg border bg-card px-4 py-6 text-center text-muted-foreground" data-testid="no-revisions">
            {t("revisions.none")}
          </p>
        ) : (
          <Table stackOnMobile data-testid="revisions-table">
            <TableHeader>
              <TableRow>
                <TableHead>{t("revisions.number")}</TableHead>
                <TableHead>{t("revisions.when")}</TableHead>
                <TableHead>{t("revisions.admin")}</TableHead>
                <TableHead>{t("revisions.changes")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {announcement.revisions.map((r) => (
                <TableRow key={r.revision}>
                  <TableCell label={t("revisions.number")} className="font-medium">#{r.revision}</TableCell>
                  <TableCell label={t("revisions.when")} className="text-sm">{moment(r.at)}</TableCell>
                  <TableCell label={t("revisions.admin")}>{r.admin.name}</TableCell>
                  <TableCell label={t("revisions.changes")}>
                    <ul className="space-y-1 text-sm">
                      {CHANGEABLE.filter((key) => JSON.stringify(r.before[key]) !== JSON.stringify(r.after[key])).map((key) => (
                        <li key={key} className="[overflow-wrap:anywhere]">
                          <span className="font-medium">{t(`revisions.fields.${key}`)}:</span> <span className="text-muted-foreground line-through">{value(key, r.before[key])}</span> → {value(key, r.after[key])}
                        </li>
                      ))}
                    </ul>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>

      <p>
        <Link href="/admin/announcements" className="text-sm font-medium text-primary underline-offset-4 hover:underline">
          {t("back")}
        </Link>
      </p>
    </div>
  );
}

function Info({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="font-medium [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}
