import type { Metadata } from "next";
import { Info, Lock } from "lucide-react";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { AdminPageHeader } from "@/components/layout/admin-page-header";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { cambodiaMomentFormat } from "@/domain/timezone";
import { listClassrooms } from "@/features/catalog/classrooms";
import { listCourses } from "@/features/catalog/courses";
import { listInstructors } from "@/features/catalog/instructors";
import { SectionForm } from "@/features/catalog/components/section-form";
import { SectionStatusActions } from "@/features/catalog/components/section-status-actions";
import { SECTION_STATUS_VARIANT } from "@/features/catalog/section-status";
import { classroomOptions, courseOptions, coursePhotos, instructorOptions, termOptions } from "@/features/catalog/section-options";
import { findSection } from "@/features/catalog/sections";
import { listTerms } from "@/features/catalog/terms";
import { MaterialsManager } from "@/features/materials/components/materials-manager";
import { listSectionMaterials } from "@/features/materials/materials";
import { Link } from "@/i18n/navigation";
import { getCurrentUser, requireAdmin } from "@/server/session";

export async function generateMetadata({ params }: { params: Promise<{ locale: string; id: string }> }): Promise<Metadata> {
  const { locale, id } = await params;
  const t = await getTranslations({ locale, namespace: "sections" });
  // The tab title follows the page: "Section details" for a cancelled (read-only) section, "Edit section" otherwise.
  // Anyone who is not a signed-in admin simply gets the default; the page itself enforces access.
  const user = await getCurrentUser();
  const section = user?.role === "ADMIN" ? await findSection(user.id, id).catch(() => null) : null;
  return { title: section?.status === "CANCELLED" ? t("viewTitle") : t("editTitle") };
}

export default async function EditSectionPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const admin = await requireAdmin();

  const t = await getTranslations("sections");
  const tsch = await getTranslations("schedule");
  const troom = await getTranslations("classrooms");
  const tinst = await getTranslations("instructors");
  const tcat = await getTranslations("catalog");
  const troster = await getTranslations("roster");
  const tm = await getTranslations("materials");
  const format = await getFormatter();

  // findSection re-checks the ADMIN role itself. A missing section is a real 404, not an empty form.
  const section = await findSection(admin.id, id);
  if (!section) notFound();

  const [courses, terms, classrooms, instructors, materials] = await Promise.all([
    listCourses(admin.id),
    listTerms(admin.id),
    listClassrooms(admin.id),
    listInstructors(admin.id),
    listSectionMaterials(admin.id, section.id),
  ]);
  const classroomChoices = classroomOptions(classrooms, section.meetings.map((m) => m.classroomId), {
    building: (building) => tsch("buildingValue", { building }),
    room: (room) => tsch("roomValue", { room }),
    seats: (seats) => troom("seatsValue", { seats }),
    inactive: troom("inactive"),
  });
  const instructorChoices = instructorOptions(instructors, section.instructorId, { inactive: tinst("inactive") });
  const courseChoices = courseOptions(courses, locale);
  const termChoices = termOptions(terms, locale);
  const courseLabel = courseChoices.find((c) => c.id === section.courseId)?.label ?? section.course.code;
  const termLabel = termChoices.find((x) => x.id === section.termId)?.label ?? section.term.code;
  const published = section.publishedAt ? format.dateTime(new Date(section.publishedAt), cambodiaMomentFormat(locale)) : null;
  // A cancelled section is shown, not edited: its heading and description say so.
  const readOnly = section.status === "CANCELLED";

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title={readOnly ? t("viewTitle") : t("editTitle")}
        description={readOnly ? t("viewDescription") : t("editDescription")}
        action={
          <Button asChild variant="outline">
            <Link href={`/admin/sections/${section.id}/roster`} data-testid="section-view-roster">
              {troster("viewRoster")}
            </Link>
          </Button>
        }
      >
        <Badge data-testid="section-status" variant={SECTION_STATUS_VARIANT[section.status]}>
          {tcat(`status.${section.status}`)}
        </Badge>
      </AdminPageHeader>
      {readOnly ? (
        <Card>
          <CardContent>
            {/* Cancelled is final: a read-only summary, no form and no buttons. */}
            <div className="space-y-4">
              <Alert variant="info" role="status">
                <Lock aria-hidden="true" />
                <AlertDescription>{t("cancelledNotice")}</AlertDescription>
              </Alert>
              <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-[10rem_1fr]" data-testid="section-summary">
                <dt className="text-sm text-muted-foreground">{tcat("fields.course")}</dt>
                <dd className="font-medium">{courseLabel}</dd>
                <dt className="text-sm text-muted-foreground">{tcat("fields.term")}</dt>
                <dd className="font-medium">{termLabel}</dd>
                <dt className="text-sm text-muted-foreground">{tcat("fields.sectionCode")}</dt>
                <dd className="font-medium">{section.sectionCode}</dd>
                <dt className="text-sm text-muted-foreground">{tcat("fields.capacity")}</dt>
                <dd className="font-medium">{section.capacity}</dd>
                {published ? (
                  <>
                    <dt className="text-sm text-muted-foreground">{tcat("fields.publishedAt")}</dt>
                    <dd className="font-medium">{published}</dd>
                  </>
                ) : null}
              </dl>
              <Button asChild variant="outline">
                <Link href="/admin/sections">{t("backToList")}</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Keyed by status: when a section is published, the form restarts from the saved record. Without
              this it would keep any unsaved text from the draft stage and send it with the next save. */}
          <SectionForm
            key={section.status}
            section={section}
            courses={courseChoices}
            photos={coursePhotos(courses)}
            terms={termChoices}
            classrooms={classroomChoices}
            instructors={instructorChoices}
          />
          {materials ? (
            <MaterialsManager sectionId={section.id} materials={materials} />
          ) : (
            <Alert variant="info" data-testid="materials-not-ready">
              <Info aria-hidden="true" />
              <AlertDescription>{tm("notReady")}</AlertDescription>
            </Alert>
          )}
          <SectionStatusActions section={section} />
        </>
      )}
    </div>
  );
}
