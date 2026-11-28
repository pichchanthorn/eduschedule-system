import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { AdminPageHeader } from "@/components/layout/admin-page-header";
import { StudentForm } from "@/features/students/components/student-form";
import { listSelectableDepartments } from "@/features/students/departments";
import { getStudentProfile } from "@/features/students/students";
import { requireAdmin } from "@/server/session";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "students.form" });
  return { title: t("editTitle") };
}

export default async function EditStudentPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const admin = await requireAdmin();
  const t = await getTranslations("students.form");

  const student = await getStudentProfile(admin.id, id);
  if (!student || !student.studentType) notFound();
  const departments = await listSelectableDepartments(admin.id, student.department?.id ?? null);

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6">
      <AdminPageHeader title={t("editTitle")} description={student.name} />
      <StudentForm
        departments={departments}
        student={{
          id: student.id,
          type: student.studentType,
          name: student.name,
          email: student.email,
          phone: student.phone,
          gender: student.gender,
          dateOfBirth: student.dateOfBirth,
          address: student.address,
          universityStudentId: student.universityStudentId,
          departmentId: student.department?.id ?? null,
          systemStudentId: student.systemStudentId,
        }}
      />
    </div>
  );
}
