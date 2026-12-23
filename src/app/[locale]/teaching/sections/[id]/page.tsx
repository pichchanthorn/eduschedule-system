import type { Metadata } from "next";
import { ChevronLeft } from "lucide-react";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PortalPageHeader } from "@/components/layout/portal-shell";
import { TeachingShell } from "@/components/layout/teaching-shell";
import { Button } from "@/components/ui/button";
import { localizedTitle } from "@/domain/catalog";
import { SectionTabs } from "@/features/gradebook/components/section-tabs";
import { MaterialsManager } from "@/features/materials/components/materials-manager";
import { listSectionMaterials } from "@/features/materials/materials";
import { ReportTable, type ReportColumn } from "@/features/reports/components/report-table";
import { getMyClassList, TeachingError, type ClassListRow } from "@/features/teaching/teaching";
import { Link } from "@/i18n/navigation";
import { requireInstructor } from "@/server/session";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "teaching" });
  return { title: t("classListTitle") };
}

// Rendered on every request: it lists who is registered right now, so it must never come from a cache.
export default async function ClassListPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const instructor = await requireInstructor();
  const t = await getTranslations("teaching");
  const tr = await getTranslations("roster");
  const tt = await getTranslations("timetable");

  // Someone else's section and one that does not exist are the same 404, so an address reveals nothing.
  const { section, students } = await getMyClassList(instructor.id, id).catch((error: unknown) => {
    if (error instanceof TeachingError && error.code === "NOT_FOUND") notFound();
    throw error;
  });
  const materials = await listSectionMaterials(instructor.id, section.id);

  const columns: ReportColumn<ClassListRow>[] = [
    { key: "name", header: tr("columns.name"), label: tr("columns.name"), strong: true, cell: (row) => <span className="[overflow-wrap:anywhere]">{row.name}</span> },
    { key: "id", header: tr("columns.studentId"), label: tr("columns.studentId"), cell: (row) => <span className="font-mono text-sm">{row.systemStudentId ?? "—"}</span> },
    { key: "department", header: tr("columns.department"), label: tr("columns.department"), cell: (row) => row.department ?? <span className="text-muted-foreground">{tr("noDepartment")}</span> },
  ];

  return (
    <TeachingShell current="teaching" userName={instructor.name}>
      <PortalPageHeader
        title={`${section.course.code} ${localizedTitle(section.course.titleEn, section.course.titleKm, locale)}`}
        description={`${tt("section", { code: section.sectionCode })} · ${section.term.code} — ${localizedTitle(section.term.nameEn, section.term.nameKm, locale)}`}
      />
      <SectionTabs area="teaching" sectionId={section.id} current="students" />
      {materials ? <MaterialsManager sectionId={section.id} materials={materials} /> : null}
      <section aria-labelledby="class-list" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="class-list" className="text-lg font-semibold">
            {t("classListTitle")}
          </h2>
          <p className="text-sm text-muted-foreground" data-testid="class-list-count">
            {t("studentsOf", { count: section.studentCount, capacity: section.capacity })}
          </p>
        </div>
        <ReportTable caption={t("classListTitle")} columns={columns} rows={students} rowKey={(row) => row.registrationId} testId="class-list" empty={t("noStudents")} />
      </section>
      <Button asChild variant="outline">
        <Link href="/teaching">
          <ChevronLeft aria-hidden="true" />
          {t("back")}
        </Link>
      </Button>
    </TeachingShell>
  );
}
