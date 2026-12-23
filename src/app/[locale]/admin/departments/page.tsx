import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { FilterBar } from "@/components/admin/filter-bar";
import { DepartmentManager } from "@/features/students/components/department-manager";
import { listDepartments } from "@/features/students/departments";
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
    <DepartmentManager departments={departments.map((d) => ({ id: d.id, name: d.name, active: d.active, studentCount: d.studentCount }))}>
      <FilterBar
        action={`/${locale}/admin/departments`}
        search={{ id: "d-q", label: t("searchLabel"), placeholder: t("searchPlaceholder"), value: q }}
        applyLabel={t("apply")}
        clear={filtered ? { href: "/admin/departments", label: t("clear") } : null}
        keep={{ status }}
        chips={{
          label: t("filterStatus"),
          options: (["", "active", "inactive"] as const).map((value) => ({
            value,
            label: value ? t(value) : t("all"),
            href: `/admin/departments?${new URLSearchParams({ ...(q ? { q } : {}), ...(value ? { status: value } : {}) })}`,
            current: (status ?? "") === value,
          })),
        }}
      />
    </DepartmentManager>
  );
}
