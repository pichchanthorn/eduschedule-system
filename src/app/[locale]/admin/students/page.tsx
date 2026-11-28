import type { Metadata } from "next";
import { Eye, Pencil, Plus } from "lucide-react";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { AdminPageHeader } from "@/components/layout/admin-page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Pagination } from "@/components/ui/pagination";
import { Select } from "@/components/ui/select";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CAMBODIA_TIME_ZONE } from "@/domain/timezone";
import { AccountStatusBadge, StudentTypeBadge } from "@/features/students/components/badges";
import { StudentActions } from "@/features/students/components/student-actions";
import { StudentAvatar } from "@/features/students/components/student-avatar";
import { listDepartments } from "@/features/students/departments";
import { ACCOUNT_STATUSES, PAGE_SIZES, parseStudentListQuery, SORT_KEYS, STUDENT_TYPES, type StudentListQuery } from "@/features/students/schemas";
import { listStudents } from "@/features/students/students";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { requireAdmin } from "@/server/session";

type SearchParams = Record<string, string | string[] | undefined>;

/**
 * The directory's columns appear as the screen gets wider, so the actions are always fully visible and the table never needs
 * to scroll sideways: Student ID from 1024px, Email and Status from 1280px, Type and Department from 1536px. Below those
 * widths the same facts are shown under the student's name.
 */
const COLUMN = {
  studentId: "hidden lg:table-cell max-md:hidden!",
  email: "hidden xl:table-cell max-md:hidden!",
  status: "hidden xl:table-cell max-md:hidden!",
  type: "hidden 2xl:table-cell max-md:hidden!",
  department: "hidden 2xl:table-cell max-md:hidden!",
} as const;

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "students" });
  return { title: t("title") };
}

/** The address of a page of the directory, keeping every filter. */
function hrefFor(query: StudentListQuery, page: number): string {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.type) params.set("type", query.type);
  if (query.status) params.set("status", query.status);
  if (query.department) params.set("department", query.department);
  if (query.sort !== "name") params.set("sort", query.sort);
  if (query.dir !== "asc") params.set("dir", query.dir);
  if (query.pageSize !== 10) params.set("pageSize", String(query.pageSize));
  if (page > 1) params.set("page", String(page));
  const text = params.toString();
  return text ? `/admin/students?${text}` : "/admin/students";
}

export default async function StudentsPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<SearchParams> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const admin = await requireAdmin();

  const t = await getTranslations("students");
  const format = await getFormatter();
  const query = parseStudentListQuery(await searchParams);
  const [result, departments] = await Promise.all([listStudents(admin.id, query), listDepartments(admin.id)]);
  const filtered = Boolean(query.q || query.type || query.status || query.department);

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title={t("title")}
        description={t("description")}
        action={
          <Button asChild>
            <Link href="/admin/students/new" data-testid="add-student">
              <Plus aria-hidden="true" />
              {t("add")}
            </Link>
          </Button>
        }
      />

      {/* A plain GET form: the search and the filters live in the address, so a page can be shared and the back button works. */}
      <form method="get" action={`/${locale}/admin/students`} role="search" aria-label={t("searchLabel")} className="grid grid-cols-2 gap-3 rounded-lg border bg-card p-4 lg:grid-cols-4" data-testid="student-filters">
        <div className="col-span-2 space-y-1.5">
          <label htmlFor="f-q" className="text-sm font-medium">
            {t("searchLabel")}
          </label>
          <Input id="f-q" name="q" defaultValue={query.q} placeholder={t("searchPlaceholder")} maxLength={100} />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="f-type" className="text-sm font-medium">
            {t("filters.type")}
          </label>
          <Select id="f-type" name="type" defaultValue={query.type ?? ""}>
            <option value="">{t("filters.all")}</option>
            {STUDENT_TYPES.map((v) => (
              <option key={v} value={v}>
                {t(`type.${v}`)}
              </option>
            ))}
          </Select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="f-status" className="text-sm font-medium">
            {t("filters.status")}
          </label>
          <Select id="f-status" name="status" defaultValue={query.status ?? ""}>
            <option value="">{t("filters.all")}</option>
            {ACCOUNT_STATUSES.map((v) => (
              <option key={v} value={v}>
                {t(`status.${v}`)}
              </option>
            ))}
          </Select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="f-department" className="text-sm font-medium">
            {t("filters.department")}
          </label>
          <Select id="f-department" name="department" defaultValue={query.department ?? ""}>
            <option value="">{t("filters.all")}</option>
            <option value="none">{t("noDepartment")}</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="f-sort" className="text-sm font-medium">
            {t("filters.sort")}
          </label>
          <Select id="f-sort" name="sort" defaultValue={query.sort}>
            {SORT_KEYS.map((v) => (
              <option key={v} value={v}>
                {t(`sort.${v}`)}
              </option>
            ))}
          </Select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="f-dir" className="text-sm font-medium">
            {t("filters.direction")}
          </label>
          <Select id="f-dir" name="dir" defaultValue={query.dir}>
            <option value="asc">{t("direction.asc")}</option>
            <option value="desc">{t("direction.desc")}</option>
          </Select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="f-size" className="text-sm font-medium">
            {t("filters.pageSize")}
          </label>
          <Select id="f-size" name="pageSize" defaultValue={String(query.pageSize)}>
            {PAGE_SIZES.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </Select>
        </div>
        <div className="col-span-2 flex items-end gap-3 lg:col-span-1">
          <Button type="submit">{t("filters.apply")}</Button>
          {filtered ? (
            <Button asChild variant="outline">
              <Link href="/admin/students" data-testid="clear-filters">
                {t("filters.clear")}
              </Link>
            </Button>
          ) : null}
        </div>
      </form>

      <p role="status" className="text-sm text-muted-foreground" data-testid="student-total">
        {t("total", { count: result.total })}
      </p>

      {result.rows.length === 0 ? (
        <p data-testid="students-empty" className="rounded-lg border bg-card px-4 py-8 text-center text-muted-foreground">
          {filtered ? t("emptyFiltered") : t("empty")}
        </p>
      ) : (
        <Table stackOnMobile data-testid="students-table">
          <TableCaption className="sr-only">{t("listLabel")}</TableCaption>
          <TableHeader>
            {/* Columns appear as the screen gets wider (see COLUMN below); what is hidden is shown under the name instead. */}
            <TableRow>
              <TableHead className="w-12 pe-0">
                <span className="sr-only">{t("columns.photo")}</span>
              </TableHead>
              <TableHead>{t("columns.name")}</TableHead>
              <TableHead className={COLUMN.studentId}>{t("columns.studentId")}</TableHead>
              <TableHead className={COLUMN.email}>{t("columns.email")}</TableHead>
              <TableHead className={COLUMN.type}>{t("columns.type")}</TableHead>
              <TableHead className={COLUMN.department}>{t("columns.department")}</TableHead>
              <TableHead className={COLUMN.status}>{t("columns.status")}</TableHead>
              <TableHead className="text-end">
                <span className="sr-only">{t("columns.actions")}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {result.rows.map((s) => (
              <TableRow key={s.id} data-testid={`student-row-${s.id}`} className="max-md:grid! max-md:grid-cols-[auto_minmax(0,1fr)] max-md:gap-x-3">
                <TableCell className="w-12 pe-0">
                  <StudentAvatar studentId={s.id} name={s.name} hasPhoto={Boolean(s.photoFile)} />
                </TableCell>
                <TableCell className="min-w-0 [overflow-wrap:anywhere]">
                  <span className="font-medium">{s.name}</span>
                  {/* What has its own column on a wide screen is shown here on a narrower one. */}
                  <span className="mt-0.5 block space-y-0.5 text-xs text-muted-foreground">
                    <span className="block lg:hidden">{s.systemStudentId ?? "-"}</span>
                    <span className="block xl:hidden">{s.email}</span>
                    <span className="block 2xl:hidden">
                      {s.studentType ? t(`type.${s.studentType}`) : "-"} · {s.departmentName ?? t("noDepartment")}
                    </span>
                    <span className="block xl:hidden">
                      <AccountStatusBadge status={s.accountStatus} />
                    </span>
                    <span className="block">{t("createdOn", { date: format.dateTime(new Date(s.createdAt), { dateStyle: "medium", timeZone: CAMBODIA_TIME_ZONE }) })}</span>
                  </span>
                </TableCell>
                <TableCell className={cn("whitespace-nowrap", COLUMN.studentId)}>
                  <span data-testid="student-system-id">{s.systemStudentId ?? "-"}</span>
                  {s.universityStudentId ? <span className="block text-xs text-muted-foreground">{t("universityIdLine", { id: s.universityStudentId })}</span> : null}
                </TableCell>
                <TableCell className={cn("min-w-44 [overflow-wrap:anywhere]", COLUMN.email)}>{s.email}</TableCell>
                <TableCell className={COLUMN.type}>
                  <StudentTypeBadge type={s.studentType} />
                </TableCell>
                <TableCell className={COLUMN.department}>{s.departmentName ?? <span className="text-muted-foreground">-</span>}</TableCell>
                <TableCell className={COLUMN.status}>
                  <AccountStatusBadge status={s.accountStatus} />
                </TableCell>
                <TableCell className="max-md:col-span-2 max-md:pt-2">
                  {/* Four actions in one row (a card's own line on a phone). */}
                  <div className="flex flex-nowrap justify-end gap-1.5 max-md:justify-start">
                    <Button asChild size="sm" variant="outline" title={t("actions.view")}>
                      <Link href={`/admin/students/${encodeURIComponent(s.id)}`}>
                        <Eye aria-hidden="true" />
                        {t("actions.view")}
                        <span className="sr-only"> {s.name}</span>
                      </Link>
                    </Button>
                    <Button asChild size="sm" variant="outline" title={t("actions.edit")}>
                      <Link href={`/admin/students/${encodeURIComponent(s.id)}/edit`}>
                        <Pencil aria-hidden="true" />
                        {t("actions.edit")}
                        <span className="sr-only"> {s.name}</span>
                      </Link>
                    </Button>
                    <StudentActions student={{ id: s.id, name: s.name, status: s.accountStatus }} compact />
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <Pagination
        page={result.page}
        pageCount={result.pageCount}
        hrefFor={(page) => hrefFor(query, page)}
        labels={{ navigation: t("pagination.label"), previous: t("pagination.previous"), next: t("pagination.next"), position: t("pagination.position", { page: result.page, count: result.pageCount }) }}
      />
    </div>
  );
}
