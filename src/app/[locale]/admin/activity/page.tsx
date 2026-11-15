import type { Metadata } from "next";
import { Download } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { AdminPageHeader } from "@/components/layout/admin-page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Pagination } from "@/components/ui/pagination";
import { Select } from "@/components/ui/select";
import { listActivities, listActivityFilterOptions } from "@/features/students/activity-log";
import { ACTIVITY_PAGE_SIZES, ACTIVITY_TYPES, activityQueryToParams, parseActivityQuery } from "@/features/students/activity-query";
import { ActivityTable } from "@/features/students/components/activity-table";
import { Link } from "@/i18n/navigation";
import { requireAdmin } from "@/server/session";

type SearchParams = Record<string, string | string[] | undefined>;

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "activityLog" });
  return { title: t("title") };
}

export default async function ActivityPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<SearchParams> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const admin = await requireAdmin();
  const t = await getTranslations("activityLog");

  const query = parseActivityQuery(await searchParams);
  const [result, options] = await Promise.all([listActivities(admin.id, query), listActivityFilterOptions(admin.id)]);
  const filters = activityQueryToParams(query);
  const filtered = filters.size > 0;

  const pageHref = (page: number) => {
    const params = new URLSearchParams(filters);
    if (query.pageSize !== 25) params.set("pageSize", String(query.pageSize));
    if (page > 1) params.set("page", String(page));
    const text = params.toString();
    return text ? `/admin/activity?${text}` : "/admin/activity";
  };
  // The export always takes exactly the filters in the address (never one page): the file is the whole filtered log.
  const exportHref = `/api/admin/activity/export${filtered ? `?${filters.toString()}` : ""}`;

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title={t("title")}
        description={t("description")}
        action={
          <Button asChild variant="outline">
            <a href={exportHref} data-testid="export-csv" download>
              <Download aria-hidden="true" />
              {t("export")}
            </a>
          </Button>
        }
      />

      <form method="get" action={`/${locale}/admin/activity`} role="search" aria-label={t("searchLabel")} className="grid grid-cols-2 gap-3 rounded-lg border bg-card p-4 lg:grid-cols-4" data-testid="activity-filters">
        <div className="col-span-2 space-y-1.5">
          <label htmlFor="a-q" className="text-sm font-medium">
            {t("searchLabel")}
          </label>
          <Input id="a-q" name="q" defaultValue={query.q} placeholder={t("searchPlaceholder")} maxLength={100} />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="a-type" className="text-sm font-medium">
            {t("filters.type")}
          </label>
          <Select id="a-type" name="type" defaultValue={query.type ?? ""}>
            <option value="">{t("filters.all")}</option>
            {ACTIVITY_TYPES.map((type) => (
              <option key={type} value={type}>
                {t(`types.${type}`)}
              </option>
            ))}
          </Select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="a-admin" className="text-sm font-medium">
            {t("filters.admin")}
          </label>
          <Select id="a-admin" name="admin" defaultValue={query.admin ?? ""}>
            <option value="">{t("filters.all")}</option>
            {options.admins.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="a-from" className="text-sm font-medium">
            {t("filters.from")}
          </label>
          <Input id="a-from" name="from" type="date" defaultValue={query.from ?? ""} />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="a-to" className="text-sm font-medium">
            {t("filters.to")}
          </label>
          <Input id="a-to" name="to" type="date" defaultValue={query.to ?? ""} />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="a-size" className="text-sm font-medium">
            {t("filters.pageSize")}
          </label>
          <Select id="a-size" name="pageSize" defaultValue={String(query.pageSize)}>
            {ACTIVITY_PAGE_SIZES.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </Select>
        </div>
        {query.student ? <input type="hidden" name="student" value={query.student} /> : null}
        <div className="flex items-end gap-3">
          <Button type="submit">{t("filters.apply")}</Button>
          {filtered ? (
            <Button asChild variant="outline">
              <Link href="/admin/activity">{t("filters.clear")}</Link>
            </Button>
          ) : null}
        </div>
      </form>

      <p role="status" className="text-sm text-muted-foreground" data-testid="activity-total">
        {t("total", { count: result.total })}
      </p>

      {result.rows.length === 0 ? (
        <p data-testid="activity-empty" className="rounded-lg border bg-card px-4 py-8 text-center text-muted-foreground">
          {filtered ? t("emptyFiltered") : t("empty")}
        </p>
      ) : (
        <ActivityTable rows={result.rows} showStudent />
      )}

      <Pagination
        page={result.page}
        pageCount={result.pageCount}
        hrefFor={pageHref}
        labels={{ navigation: t("pagination.label"), previous: t("pagination.previous"), next: t("pagination.next"), position: t("pagination.position", { page: result.page, count: result.pageCount }) }}
      />
    </div>
  );
}
