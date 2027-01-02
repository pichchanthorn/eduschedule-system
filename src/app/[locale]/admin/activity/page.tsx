import type { Metadata } from "next";
import { Download, History } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { FilterBar, FilterField } from "@/components/admin/filter-bar";
import { EmptyState } from "@/components/empty-state";
import { AdminPageHeader } from "@/components/layout/admin-page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Pagination } from "@/components/ui/pagination";
import { Select } from "@/components/ui/select";
import { listActivities, listActivityFilterOptions } from "@/features/students/activity-log";
import { ACTIVITY_PAGE_SIZES, ACTIVITY_TYPES, activityQueryToParams, parseActivityQuery } from "@/features/students/activity-query";
import { ActivityTable } from "@/features/students/components/activity-table";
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
        icon={History}
        tone="bg-tone-5"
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

      <FilterBar
        action={`/${locale}/admin/activity`}
        search={{ id: "a-q", label: t("searchLabel"), placeholder: t("searchPlaceholder"), value: query.q }}
        applyLabel={t("filters.apply")}
        clear={filtered ? { href: "/admin/activity", label: t("filters.clear") } : null}
        active={[query.type, query.admin, query.from, query.to].filter(Boolean).length}
        className="md:grid-cols-3 xl:grid-cols-5"
        testId="activity-filters"
      >
        <FilterField id="a-type" label={t("filters.type")}>
          <Select id="a-type" name="type" defaultValue={query.type ?? ""}>
            <option value="">{t("filters.all")}</option>
            {ACTIVITY_TYPES.map((type) => (
              <option key={type} value={type}>
                {t(`types.${type}`)}
              </option>
            ))}
          </Select>
        </FilterField>
        <FilterField id="a-admin" label={t("filters.performedBy")}>
          <Select id="a-admin" name="admin" defaultValue={query.admin ?? ""}>
            <option value="">{t("filters.all")}</option>
            {options.actors.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({t(`roles.${a.role}`)})
              </option>
            ))}
          </Select>
        </FilterField>
        <FilterField id="a-from" label={t("filters.from")}>
          <Input id="a-from" name="from" type="date" defaultValue={query.from ?? ""} />
        </FilterField>
        <FilterField id="a-to" label={t("filters.to")}>
          <Input id="a-to" name="to" type="date" defaultValue={query.to ?? ""} />
        </FilterField>
        <FilterField id="a-size" label={t("filters.pageSize")}>
          <Select id="a-size" name="pageSize" defaultValue={String(query.pageSize)}>
            {ACTIVITY_PAGE_SIZES.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </Select>
        </FilterField>
        {query.student ? <input type="hidden" name="student" value={query.student} /> : null}
      </FilterBar>

      <p role="status" className="text-sm text-muted-foreground" data-testid="activity-total">
        {t("total", { count: result.total })}
      </p>

      {result.rows.length === 0 ? (
        <EmptyState icon={History} testId="activity-empty">
          {filtered ? t("emptyFiltered") : t("empty")}
        </EmptyState>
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
