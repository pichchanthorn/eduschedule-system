import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { SiteHeader } from "@/components/layout/site-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CourseForm } from "@/features/catalog/components/course-form";
import { findCourse } from "@/features/catalog/courses";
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

  return (
    <>
      <SiteHeader userName={admin.name} />
      <main id="main" className="mx-auto w-full max-w-xl px-4 py-8 sm:py-12">
        <Card>
          <CardHeader>
            <CardTitle>
              <h1>{t("editTitle")}</h1>
            </CardTitle>
            <CardDescription>{t("editDescription")}</CardDescription>
          </CardHeader>
          <CardContent>
            <CourseForm course={course} />
          </CardContent>
        </Card>
      </main>
    </>
  );
}
