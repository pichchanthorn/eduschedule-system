import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { AdminPageHeader } from "@/components/layout/admin-page-header";
import { listSelectableDepartments } from "@/features/students/departments";
import { StudentForm } from "@/features/students/components/student-form";
import { requireAdmin } from "@/server/session";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "students.form" });
  return { title: t("createTitle") };
}

export default async function NewStudentPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const admin = await requireAdmin();
  const t = await getTranslations("students.form");
  const departments = await listSelectableDepartments(admin.id);

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6">
      <AdminPageHeader title={t("createTitle")} description={t("createDescription")} />
      <StudentForm departments={departments} />
    </div>
  );
}
