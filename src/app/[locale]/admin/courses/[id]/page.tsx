import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { AdminPageHeader } from "@/components/layout/admin-page-header";
import { CourseForm } from "@/features/catalog/components/course-form";
import { findCourse } from "@/features/catalog/courses";
import { listSectionUsage } from "@/features/catalog/usage";
import { requireAdmin } from "@/server/session";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "courses" });
  return { title: t("editTitle") };
}

export default async function EditCoursePage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const admin = await requireAdmin();
  const t = await getTranslations("courses");

  // findCourse re-checks the ADMIN role itself. A missing course is a real 404, not an empty form.
  const course = await findCourse(admin.id, id);
  if (!course) notFound();
  const usageOf = await listSectionUsage(admin.id, "courseId");

  return (
    <div className="space-y-6">
      <AdminPageHeader title={t("editTitle")} description={t("editDescription")} />
      <CourseForm course={course} usage={usageOf(course.id)} />
    </div>
  );
}
