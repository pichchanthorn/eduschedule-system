import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { AdminPageHeader } from "@/components/layout/admin-page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { DepartmentManager } from "@/features/students/components/department-manager";
import { listDepartments } from "@/features/students/departments";
import { Link } from "@/i18n/navigation";
import { requireAdmin } from "@/server/session";

type SearchParams = Record<string, string | string[] | undefined>;
const first = (value: string | string[] | undefined) => (Array.isArray(value) ? (value[0] ?? "") : (value ?? "")).trim();

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "departments" });
  return { title: t("title") };
}

export default async function DepartmentsPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<SearchParams> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const admin = await requireAdmin();
  const t = await getTranslations("departments");

  const raw = await searchParams;
  const q = first(raw.q).slice(0, 100);
  const status = first(raw.status) === "active" ? "active" : first(raw.status) === "inactive" ? "inactive" : null;
  const departments = await listDepartments(admin.id, { q, status });
  const filtered = Boolean(q || status);

  return (
    <div className="space-y-6">
      <AdminPageHeader title={t("title")} description={t("description")} />

      <form method="get" action={`/${locale}/admin/departments`} role="search" aria-label={t("searchLabel")} className="grid gap-3 rounded-lg border bg-card p-4 sm:grid-cols-[minmax(0,1fr)_12rem_auto]">
        <div className="space-y-1.5">
          <label htmlFor="d-q" className="text-sm font-medium">
            {t("searchLabel")}
          </label>
          <Input id="d-q" name="q" defaultValue={q} placeholder={t("searchPlaceholder")} maxLength={100} />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="d-status" className="text-sm font-medium">
            {t("filterStatus")}
          </label>
          <Select id="d-status" name="status" defaultValue={status ?? ""}>
            <option value="">{t("all")}</option>
            <option value="active">{t("active")}</option>
            <option value="inactive">{t("inactive")}</option>
          </Select>
        </div>
        <div className="flex items-end gap-3">
          <Button type="submit">{t("apply")}</Button>
          {filtered ? (
            <Button asChild variant="outline">
              <Link href="/admin/departments">{t("clear")}</Link>
            </Button>
          ) : null}
        </div>
      </form>

      <DepartmentManager departments={departments.map((d) => ({ id: d.id, name: d.name, active: d.active, studentCount: d.studentCount }))} />
    </div>
  );
}
