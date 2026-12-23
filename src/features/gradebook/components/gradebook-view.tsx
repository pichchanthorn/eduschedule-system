import { DatabaseZap, Download, Users } from "lucide-react";
import { notFound } from "next/navigation";
import { useTranslations } from "next-intl";
import { getFormatter, getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { EmptyState } from "@/components/empty-state";
import { AdminPageHeader } from "@/components/layout/admin-page-header";
import { Button } from "@/components/ui/button";
import { localizedTitle } from "@/domain/catalog";
import { systemClock } from "@/domain/registration";
import { cambodiaToday, parseDateOnly } from "@/domain/timezone";
import { GradebookError } from "../errors";
import { getGradebook } from "../gradebook";
import { AttendanceEditor } from "./attendance-editor";
import { RulesForm } from "./rules-form";
import { ScoresEditor } from "./scores-editor";
import { SectionTabs } from "./section-tabs";

/** What these pages show until the database has their tables. */
function GradebookNotReady({ title }: { title: string }) {
  const t = useTranslations("gradebook.errors");
  return (
    <>
      <AdminPageHeader title={title} />
      <EmptyState icon={DatabaseZap} testId="gradebook-not-ready">
        {t("NOT_READY")}
      </EmptyState>
    </>
  );
}

interface GradebookViewProps {
  /** Whose pages these are. The content is the same; the links stay in the reader's own area. */
  area: "teaching" | "admin";
  view: "attendance" | "grades";
  actorId: string;
  sectionId: string;
  locale: string;
}

/** The attendance page and the scores page of one section, for its instructor and for administrators. */
export async function GradebookView({ area, view, actorId, sectionId, locale }: GradebookViewProps): Promise<ReactNode> {
  const t = await getTranslations("gradebook");
  const tt = await getTranslations("timetable");
  const format = await getFormatter();

  // Someone else's section and one that does not exist are the same 404, so an address reveals nothing.
  const book = await getGradebook(actorId, sectionId).catch((error: unknown) => {
    if (error instanceof GradebookError && error.code === "NOT_FOUND") notFound();
    if (error instanceof GradebookError && error.code === "NOT_READY") return null;
    throw error;
  });
  if (!book) return <GradebookNotReady title={t(`tabs.${view}`)} />;
  const { section, rules, sessions, students } = book;

  const day = (value: string) => format.dateTime(parseDateOnly(value)!, { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const today = cambodiaToday(systemClock());
  const back = {
    backHref: area === "admin" ? `/admin/sections/${section.id}/roster` : `/teaching/sections/${section.id}`,
    backLabel: t("back"),
  };

  return (
    <>
      <AdminPageHeader
        eyebrow={`${section.course.code} · ${tt("section", { code: section.sectionCode })} · ${section.term.code}`}
        title={t(`tabs.${view}`)}
        description={localizedTitle(section.course.titleEn, section.course.titleKm, locale)}
        action={
          students.length > 0 ? (
            <Button asChild variant="outline">
              {/* A plain link: the file comes from an API address, not from a page of the application. */}
              <a href={`/api/gradebook/${encodeURIComponent(section.id)}/export`} download data-testid="gradebook-export">
                <Download aria-hidden="true" />
                {t("export")}
              </a>
            </Button>
          ) : null
        }
      />
      <SectionTabs area={area} sectionId={section.id} current={view} />

      {students.length === 0 ? (
        <EmptyState icon={Users} testId="gradebook-empty">
          {t("noStudents")}
        </EmptyState>
      ) : view === "attendance" ? (
        <AttendanceEditor
          sectionId={section.id}
          sessions={sessions.map((session) => ({ ...session, label: day(session.date) }))}
          students={students}
          rules={rules}
          dates={{ min: section.term.startDate, max: today < section.term.endDate ? today : section.term.endDate }}
          {...back}
        />
      ) : (
        <>
          <ScoresEditor sectionId={section.id} sessions={sessions} students={students} rules={rules} {...back} />
          <RulesForm sectionId={section.id} rules={rules} />
        </>
      )}
    </>
  );
}
