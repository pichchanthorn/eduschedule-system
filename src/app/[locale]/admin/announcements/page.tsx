import type { Metadata } from "next";
import { Plus } from "lucide-react";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { AdminPageHeader } from "@/components/layout/admin-page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Pagination } from "@/components/ui/pagination";
import { Select } from "@/components/ui/select";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { listAnnouncements, type AnnouncementStatusName } from "@/features/announcements/announcements";
import { STATUS_VARIANT } from "@/features/announcements/components/status";
import { ANNOUNCEMENT_STATUSES } from "@/features/announcements/schemas";
import { cambodiaMomentFormat } from "@/domain/timezone";
import { Link } from "@/i18n/navigation";
import { requireAdmin } from "@/server/session";

type SearchParams = Record<string, string | string[] | undefined>;
const first = (value: string | string[] | undefined) => (Array.isArray(value) ? (value[0] ?? "") : (value ?? "")).trim();

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "announcements" });
  return { title: t("title") };
}

export default async function AnnouncementsPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<SearchParams> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const admin = await requireAdmin();
  const t = await getTranslations("announcements");
  const format = await getFormatter();

  const raw = await searchParams;
  const q = first(raw.q).slice(0, 100);
  const statusText = first(raw.status);
  const status = (ANNOUNCEMENT_STATUSES as readonly string[]).includes(statusText) ? (statusText as AnnouncementStatusName) : null;
  const page = Math.max(1, Number.parseInt(first(raw.page), 10) || 1);
  const result = await listAnnouncements(admin.id, { q, status, page, pageSize: 10 });
  const filtered = Boolean(q || status);

  const hrefFor = (target: number) => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (status) params.set("status", status);
    if (target > 1) params.set("page", String(target));
    const text = params.toString();
    return text ? `/admin/announcements?${text}` : "/admin/announcements";
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title={t("title")}
        description={t("description")}
        action={
          <Button asChild>
            <Link href="/admin/announcements/new" data-testid="add-announcement">
              <Plus aria-hidden="true" />
              {t("add")}
            </Link>
          </Button>
        }
      />

      <form method="get" action={`/${locale}/admin/announcements`} role="search" aria-label={t("searchLabel")} className="grid gap-3 rounded-lg border bg-card p-4 sm:grid-cols-[minmax(0,1fr)_12rem_auto]">
        <div className="space-y-1.5">
          <label htmlFor="n-q" className="text-sm font-medium">
            {t("searchLabel")}
          </label>
          <Input id="n-q" name="q" defaultValue={q} placeholder={t("searchPlaceholder")} maxLength={100} />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="n-status" className="text-sm font-medium">
            {t("filterStatus")}
          </label>
          <Select id="n-status" name="status" defaultValue={status ?? ""}>
            <option value="">{t("all")}</option>
            {ANNOUNCEMENT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`status.${s}`)}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex items-end gap-3">
          <Button type="submit">{t("apply")}</Button>
          {filtered ? (
            <Button asChild variant="outline">
              <Link href="/admin/announcements">{t("clear")}</Link>
            </Button>
          ) : null}
        </div>
      </form>

      {result.rows.length === 0 ? (
        <p data-testid="announcements-empty" className="rounded-lg border bg-card px-4 py-8 text-center text-muted-foreground">
          {filtered ? t("emptyFiltered") : t("empty")}
        </p>
      ) : (
        <Table stackOnMobile data-testid="announcements-table">
          <TableCaption className="sr-only">{t("listLabel")}</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead>{t("columns.title")}</TableHead>
              <TableHead>{t("columns.status")}</TableHead>
              <TableHead className="hidden lg:table-cell">{t("columns.priority")}</TableHead>
              <TableHead className="hidden xl:table-cell">{t("columns.audience")}</TableHead>
              <TableHead>{t("columns.when")}</TableHead>
              <TableHead>
                <span className="sr-only">{t("columns.actions")}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {result.rows.map((a) => {
              const when = a.status === "PUBLISHED" ? a.publishedAt : a.status === "SCHEDULED" ? a.publishAt : a.status === "ARCHIVED" ? a.archivedAt : null;
              return (
                <TableRow key={a.id}>
                  <TableCell label={t("columns.title")} className="font-medium [overflow-wrap:anywhere]">
                    {a.title}
                    {/* Shown under the title where the column is hidden (768px to 1279px). */}
                    <span className="mt-0.5 block text-xs font-normal text-muted-foreground max-md:hidden xl:hidden">
                      {t(`priority.${a.priority}`)} · {a.audiences.length === 0 ? "-" : a.audiences.map((x) => (x.kind === "DEPARTMENT" ? (x.departmentName ?? t("audience.DEPARTMENT")) : t(`audience.${x.kind}`))).join(", ")}
                    </span>
                  </TableCell>
                  <TableCell label={t("columns.status")}>
                    <Badge variant={STATUS_VARIANT[a.status]}>{t(`status.${a.status}`)}</Badge>
                  </TableCell>
                  <TableCell label={t("columns.priority")} className="hidden lg:table-cell">
                    {t(`priority.${a.priority}`)}
                  </TableCell>
                  <TableCell label={t("columns.audience")} className="hidden text-sm xl:table-cell">
                    {a.audiences.length === 0
                      ? "-"
                      : a.audiences.map((x) => (x.kind === "DEPARTMENT" ? (x.departmentName ?? t("audience.DEPARTMENT")) : t(`audience.${x.kind}`))).join(", ")}
                  </TableCell>
                  <TableCell label={t("columns.when")} className="text-sm">
                    {when ? format.dateTime(new Date(when), cambodiaMomentFormat(locale)) : "-"}
                  </TableCell>
                  <TableCell className="text-end max-md:pt-2 max-md:text-start">
                    <Button asChild size="sm" variant="outline">
                      <Link href={`/admin/announcements/${encodeURIComponent(a.id)}`}>
                        {t("open")}
                        <span className="sr-only"> {a.title}</span>
                      </Link>
                    </Button>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}

      <Pagination
        page={result.page}
        pageCount={result.pageCount}
        hrefFor={hrefFor}
        labels={{ navigation: t("pagination.label"), previous: t("pagination.previous"), next: t("pagination.next"), position: t("pagination.position", { page: result.page, count: result.pageCount }) }}
      />
    </div>
  );
}
