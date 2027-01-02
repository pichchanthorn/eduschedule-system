import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { localizedTitle } from "@/domain/catalog";
import type { TermSelection } from "@/domain/reports";
import { Link } from "@/i18n/navigation";
import type { ReportFilterOptions } from "../reports";
import type { ReportQuery } from "../filters";

/**
 * The one filter row above everything it scopes (every chart and table reads the same filters). A plain GET form: it works
 * without scripts, and the choices live in the address, so a report can be bookmarked, shared and exported exactly as shown.
 */
export function ReportFilters({ options, selection, query }: { options: ReportFilterOptions; selection: TermSelection | null; query: ReportQuery }) {
  const t = useTranslations("reports.filters");
  const locale = useLocale();
  return (
    <form method="get" className="grid grid-cols-1 gap-3 sm:grid-cols-2 rounded-xl border border-border bg-card p-4 shadow-[var(--shadow-admin)] xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,1.2fr)_auto] xl:items-end" aria-label={t("label")} data-testid="report-filters">
      <div className="min-w-0 space-y-1 sm:space-y-2">
        <label htmlFor="report-term" className="text-sm font-medium">
          {t("term")}
        </label>
        <Select id="report-term" name="term" defaultValue={selection === "ALL" ? "all" : (selection ?? "")}>
          <option value="all">{t("allTerms")}</option>
          {options.terms.map((term) => (
            <option key={term.id} value={term.id}>
              {term.code} — {localizedTitle(term.nameEn, term.nameKm, locale)}
            </option>
          ))}
        </Select>
      </div>
      <div className="min-w-0 space-y-1 sm:space-y-2">
        <label htmlFor="report-type" className="text-sm font-medium">
          {t("type")}
        </label>
        <Select id="report-type" name="type" defaultValue={query.type ?? ""}>
          <option value="">{t("allTypes")}</option>
          <option value="BBU">{t("bbu")}</option>
          <option value="EXTERNAL">{t("external")}</option>
        </Select>
      </div>
      <div className="min-w-0 space-y-1 sm:space-y-2">
        <label htmlFor="report-department" className="text-sm font-medium">
          {t("department")}
        </label>
        <Select id="report-department" name="department" defaultValue={query.department ?? ""}>
          <option value="">{t("allDepartments")}</option>
          <option value="none">{t("noDepartment")}</option>
          {options.departments.map((department) => (
            <option key={department.id} value={department.id}>
              {department.name}
              {department.active ? "" : ` (${t("inactive")})`}
            </option>
          ))}
        </Select>
      </div>
      <div className="min-w-0 space-y-1 sm:space-y-2">
        <label htmlFor="report-course" className="text-sm font-medium">
          {t("course")}
        </label>
        <Select id="report-course" name="course" defaultValue={query.course ?? ""}>
          <option value="">{t("allCourses")}</option>
          {options.courses.map((course) => (
            <option key={course.id} value={course.id}>
              {course.code} — {localizedTitle(course.titleEn, course.titleKm, locale)}
            </option>
          ))}
        </Select>
      </div>
      <div className="flex flex-wrap items-center gap-2 sm:col-span-2 xl:col-span-1">
        <Button type="submit" data-testid="report-apply">
          {t("apply")}
        </Button>
        <Button asChild variant="ghost">
          <Link href="/admin/reports" data-testid="report-reset">
            {t("reset")}
          </Link>
        </Button>
      </div>
    </form>
  );
}
