import type { Metadata } from "next";
import { Layers } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { EmptyState } from "@/components/empty-state";
import { AdminPageHeader } from "@/components/layout/admin-page-header";
import { Button } from "@/components/ui/button";
import { parseIdFilter } from "@/domain/catalog";
import { listClassrooms } from "@/features/catalog/classrooms";
import { listCourses } from "@/features/catalog/courses";
import { listInstructors } from "@/features/catalog/instructors";
import { SectionForm } from "@/features/catalog/components/section-form";
import { classroomOptions, courseOptions, coursePhotos, instructorOptions, termOptions } from "@/features/catalog/section-options";
import { listTerms } from "@/features/catalog/terms";
import { Link } from "@/i18n/navigation";
import { requireAdmin } from "@/server/session";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "sections" });
  return { title: t("createTitle") };
}

export default async function NewSectionPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const admin = await requireAdmin();
  const t = await getTranslations("sections");
  const tsch = await getTranslations("schedule");
  const troom = await getTranslations("classrooms");
  const tinst = await getTranslations("instructors");

  const [courses, terms, classrooms, instructors] = await Promise.all([listCourses(admin.id), listTerms(admin.id), listClassrooms(admin.id), listInstructors(admin.id)]);
  const classroomChoices = classroomOptions(classrooms, [], {
    building: (building) => tsch("buildingValue", { building }),
    room: (room) => tsch("roomValue", { room }),
    seats: (seats) => troom("seatsValue", { seats }),
    inactive: troom("inactive"),
  });
  const instructorChoices = instructorOptions(instructors, null, { inactive: tinst("inactive") });
  // A pre-selected term must be one that exists; anything else in the URL is ignored.
  const requestedTerm = parseIdFilter((await searchParams).term);
  const defaultTermId = terms.find((term) => term.id === requestedTerm)?.id;

  return (
    <div className="space-y-6">
      <AdminPageHeader title={t("createTitle")} description={t("createDescription")} />
      {courses.length === 0 || terms.length === 0 ? (
        <EmptyState
          icon={Layers}
          testId="section-prerequisites"
          action={
            <div className="flex flex-wrap justify-center gap-3">
              <Button asChild>
                <Link href="/admin/courses">{t("goToCourses")}</Link>
              </Button>
              <Button asChild variant="outline">
                <Link href="/admin/terms">{t("goToTerms")}</Link>
              </Button>
            </div>
          }
        >
          {t("needCourseAndTerm")}
        </EmptyState>
      ) : (
        <SectionForm
          courses={courseOptions(courses, locale)}
          photos={coursePhotos(courses)}
          terms={termOptions(terms, locale)}
          classrooms={classroomChoices}
          instructors={instructorChoices}
          {...(defaultTermId ? { defaultTermId } : {})}
        />
      )}
    </div>
  );
}
