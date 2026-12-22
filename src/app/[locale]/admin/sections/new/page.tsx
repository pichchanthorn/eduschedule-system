import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { parseIdFilter } from "@/domain/catalog";
import { listClassrooms } from "@/features/catalog/classrooms";
import { listCourses } from "@/features/catalog/courses";
import { listInstructors } from "@/features/catalog/instructors";
import { SectionForm } from "@/features/catalog/components/section-form";
import { classroomOptions, courseOptions, instructorOptions, termOptions } from "@/features/catalog/section-options";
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
    <div className="mx-auto w-full max-w-3xl">
      <Card>
        <CardHeader>
          <CardTitle>
            <h1>{t("createTitle")}</h1>
          </CardTitle>
          <CardDescription>{t("createDescription")}</CardDescription>
        </CardHeader>
        <CardContent>
          {courses.length === 0 || terms.length === 0 ? (
            <div className="space-y-4" data-testid="section-prerequisites">
              <p>{t("needCourseAndTerm")}</p>
              <div className="flex flex-wrap gap-3">
                <Button asChild>
                  <Link href="/admin/courses">{t("goToCourses")}</Link>
                </Button>
                <Button asChild variant="outline">
                  <Link href="/admin/terms">{t("goToTerms")}</Link>
                </Button>
              </div>
            </div>
          ) : (
            <SectionForm
              courses={courseOptions(courses, locale)}
              terms={termOptions(terms, locale)}
              classrooms={classroomChoices}
              instructors={instructorChoices}
              {...(defaultTermId ? { defaultTermId } : {})}
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
