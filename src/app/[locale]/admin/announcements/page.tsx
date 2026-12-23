import type { Metadata } from "next";
import { Megaphone, Plus } from "lucide-react";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { FilterBar } from "@/components/admin/filter-bar";
import { IconTile } from "@/components/admin/icon-tile";
import { EmptyState } from "@/components/empty-state";
import { AdminPageHeader } from "@/components/layout/admin-page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Pagination } from "@/components/ui/pagination";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { listAnnouncements, type AnnouncementStatusName } from "@/features/announcements/announcements";
import { PRIORITY_VARIANT, STATUS_VARIANT } from "@/features/announcements/components/status";
import { ANNOUNCEMENT_STATUSES } from "@/features/announcements/schemas";
import { cambodiaMomentFormat } from "@/domain/timezone";
import { Link } from "@/i18n/navigation";
import { requireAdmin } from "@/server/session";

type SearchParams = Record<string, string | string[] | undefined>;
const first = (value: string | string[] | undefined) => (Array.isArray(value) ? (value[0] ?? "") : (value ?? "")).trim();

const STATUS_TONE: Record<AnnouncementStatusName, string> = { DRAFT: "bg-secondary", SCHEDULED: "bg-tone-1", PUBLISHED: "bg-tone-3", ARCHIVED: "bg-secondary" };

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

  const audienceText = (a: (typeof result.rows)[number]) =>
    a.audiences.length === 0 ? "-" : a.audiences.map((x) => (x.kind === "DEPARTMENT" ? (x.departmentName ?? t("audience.DEPARTMENT")) : t(`audience.${x.kind}`))).join(", ");

  return (
    <div className="space-y-6">
      <AdminPageHeader
        icon={Megaphone}
        tone="bg-tone-6"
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

      <FilterBar
        action={`/${locale}/admin/announcements`}
        search={{ id: "n-q", label: t("searchLabel"), placeholder: t("searchPlaceholder"), value: q }}
        applyLabel={t("apply")}
        clear={filtered ? { href: "/admin/announcements", label: t("clear") } : null}
        keep={{ status }}
        chips={{
          label: t("filterStatus"),
          options: (["", ...ANNOUNCEMENT_STATUSES] as const).map((value) => ({
            value,
            label: value ? t(`status.${value}`) : t("all"),
            href: `/admin/announcements?${new URLSearchParams({ ...(q ? { q } : {}), ...(value ? { status: value } : {}) })}`,
            current: (status ?? "") === value,
          })),
        }}
      />

      {result.rows.length === 0 ? (
        <EmptyState icon={Megaphone} testId="announcements-empty">
          {filtered ? t("emptyFiltered") : t("empty")}
        </EmptyState>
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
                  <TableCell className="[overflow-wrap:anywhere]">
                    <div className="flex items-center gap-3.5">
                      <IconTile icon={Megaphone} tone={STATUS_TONE[a.status]} />
                      <div className="min-w-0">
                        <p className="font-semibold">{a.title}</p>
                        {/* Shown under the title where the column is hidden (768px to 1279px). */}
                        <p className="mt-0.5 text-xs text-muted-foreground max-md:hidden xl:hidden">
                          {t(`priority.${a.priority}`)} · {audienceText(a)}
                        </p>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell label={t("columns.status")}>
                    <Badge variant={STATUS_VARIANT[a.status]}>{t(`status.${a.status}`)}</Badge>
                  </TableCell>
                  <TableCell label={t("columns.priority")} className="hidden lg:table-cell">
                    <Badge variant={PRIORITY_VARIANT[a.priority]}>{t(`priority.${a.priority}`)}</Badge>
                  </TableCell>
                  <TableCell label={t("columns.audience")} className="hidden text-sm xl:table-cell">
                    {audienceText(a)}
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
