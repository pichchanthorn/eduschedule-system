import type { Metadata } from "next";
import { Eye, Pencil, Plus } from "lucide-react";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { AdminPageHeader } from "@/components/layout/admin-page-header";
import { PeopleTabs } from "@/components/layout/people-tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Pagination } from "@/components/ui/pagination";
import { Select } from "@/components/ui/select";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { UserAvatar } from "@/components/user-avatar";
import { CAMBODIA_TIME_ZONE } from "@/domain/timezone";
import { AccountStatusBadge, StudentTypeBadge } from "@/features/students/components/badges";
import { StudentActions } from "@/features/students/components/student-actions";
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

      <PeopleTabs current="students" />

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
              <TableHead className={cn("w-[1%]", COLUMN.studentId)}>{t("columns.studentId")}</TableHead>
              <TableHead className={cn("w-[30%]", COLUMN.email)}>{t("columns.email")}</TableHead>
              <TableHead className={cn("w-[1%]", COLUMN.type)}>{t("columns.type")}</TableHead>
              <TableHead className={COLUMN.department}>{t("columns.department")}</TableHead>
              <TableHead className={cn("w-[1%]", COLUMN.status)}>{t("columns.status")}</TableHead>
              <TableHead className="w-[1%] text-end">
                <span className="sr-only">{t("columns.actions")}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {result.rows.map((s) => (
              <TableRow key={s.id} data-testid={`student-row-${s.id}`} className="max-md:grid! max-md:grid-cols-[auto_minmax(0,1fr)] max-md:gap-x-3 md:[&>td]:py-2.5">
                <TableCell className="w-12 pe-0">
                  <UserAvatar userId={s.id} name={s.name} photoFile={s.photoFile} />
                </TableCell>
                <TableCell className="min-w-0 [overflow-wrap:break-word] md:min-w-44">
                  <span className="font-medium leading-snug">{s.name}</span>
                  {/* What has its own column on a wide screen is shown here on a narrower one. */}
                  <span className="mt-0.5 block space-y-0.5 text-xs text-muted-foreground">
                    <span className="block lg:hidden">
                      <span className="font-mono tabular-nums">{s.systemStudentId ?? "-"}</span>
                      {s.universityStudentId ? <span className="block">{t("universityIdLine", { id: s.universityStudentId })}</span> : null}
                    </span>
                    <span className="block max-w-[16rem] truncate max-md:max-w-none max-md:whitespace-normal max-md:[overflow-wrap:anywhere] xl:hidden" title={s.email}>
                      {s.email}
                    </span>
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 2xl:hidden">
                      <span>
                        <span className="whitespace-nowrap">{s.studentType ? t(`type.${s.studentType}`) : "-"}</span> · {s.departmentName ?? t("noDepartment")}
                      </span>
                      <span className="xl:hidden">
                        <AccountStatusBadge status={s.accountStatus} />
                      </span>
                    </span>
                    <span className="block">{t("createdOn", { date: format.dateTime(new Date(s.createdAt), { dateStyle: "medium", timeZone: CAMBODIA_TIME_ZONE }) })}</span>
                  </span>
                </TableCell>
                <TableCell className={cn("whitespace-nowrap", COLUMN.studentId)}>
                  <span className="font-mono text-[0.8125rem] font-medium tabular-nums" data-testid="student-system-id">
                    {s.systemStudentId ?? "-"}
                  </span>
                  {s.universityStudentId ? (
                    <span className="mt-0.5 block max-w-[12rem] truncate text-xs text-muted-foreground" title={t("universityIdLine", { id: s.universityStudentId })}>
                      {t("universityIdLine", { id: s.universityStudentId })}
                    </span>
                  ) : null}
                </TableCell>
                <TableCell className={cn("max-w-0 truncate", COLUMN.email)} title={s.email}>
                  {s.email}
                </TableCell>
                <TableCell className={cn("whitespace-nowrap", COLUMN.type)}>
                  <StudentTypeBadge type={s.studentType} />
                </TableCell>
                <TableCell className={cn("min-w-32 leading-snug [overflow-wrap:break-word]", COLUMN.department)}>
                  {s.departmentName ?? <span className="text-muted-foreground">-</span>}
                </TableCell>
                <TableCell className={cn("whitespace-nowrap", COLUMN.status)}>
                  <AccountStatusBadge status={s.accountStatus} />
                </TableCell>
                <TableCell className="max-md:col-span-2 max-md:pt-2">
                  {/* Four actions in one row: icon buttons of one size from 768px (the words are for screen readers and the tooltip), labelled buttons on a phone card. */}
                  <div className="flex flex-nowrap justify-end gap-1.5 max-md:justify-start">
                    <Button asChild size="sm" variant="outline" title={t("actions.view")} className="md:w-9 md:px-0">
                      <Link href={`/admin/students/${encodeURIComponent(s.id)}`}>
                        <Eye aria-hidden="true" />
                        <span className="sr-only max-md:not-sr-only">{t("actions.view")}</span>
                        <span className="sr-only"> {s.name}</span>
                      </Link>
                    </Button>
                    <Button asChild size="sm" variant="outline" title={t("actions.edit")} className="md:w-9 md:px-0">
                      <Link href={`/admin/students/${encodeURIComponent(s.id)}/edit`}>
                        <Pencil aria-hidden="true" />
                        <span className="sr-only max-md:not-sr-only">{t("actions.edit")}</span>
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
