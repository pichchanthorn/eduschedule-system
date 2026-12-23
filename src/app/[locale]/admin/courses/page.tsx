import type { Metadata } from "next";
import { BookOpen, GraduationCap, Layers, Pencil, Plus } from "lucide-react";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { FilterItem, ListFilter } from "@/components/admin/list-filter";
import { EmptyState } from "@/components/empty-state";
import { AdminPageHeader } from "@/components/layout/admin-page-header";
import { Button } from "@/components/ui/button";
import { localizedTitle } from "@/domain/catalog";
import { CoursePoster } from "@/features/catalog/components/course-poster";
import { listCourses } from "@/features/catalog/courses";
import { listSectionUsage } from "@/features/catalog/usage";
import { Link } from "@/i18n/navigation";
import { requireAdmin } from "@/server/session";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "courses" });
  return { title: t("title") };
}

export default async function CoursesPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const admin = await requireAdmin();

  const t = await getTranslations("courses");
  const tcat = await getTranslations("catalog");
  const format = await getFormatter();
  const [courses, usageOf] = await Promise.all([listCourses(admin.id), listSectionUsage(admin.id, "courseId")]);

  const newCourse = (
    <Button asChild>
      <Link href="/admin/courses/new">
        <Plus aria-hidden="true" />
        {t("new")}
      </Link>
    </Button>
  );

  return (
    <div className="space-y-6">
      <AdminPageHeader
        icon={BookOpen}
        title={t("title")}
        count={courses.length > 0 ? format.number(courses.length) : undefined}
        description={t("description")}
        action={courses.length > 0 ? newCourse : null}
      />

      {courses.length === 0 ? (
        <EmptyState icon={BookOpen} testId="courses-empty" action={newCourse}>
          {t("empty")}
        </EmptyState>
      ) : (
        <ListFilter
          placeholder={t("searchPlaceholder")}
          chips={[
            { value: "offered", label: t("filters.offered") },
            { value: "unused", label: t("filters.unused") },
          ]}
          entries={courses.map((course) => ({
            id: course.id,
            text: [course.code, course.titleEn, course.titleKm].filter(Boolean).join(" "),
            group: usageOf(course.id).total > 0 ? "offered" : "unused",
          }))}
        >
          <ul className="grid gap-4 sm:grid-cols-2 sm:gap-5 xl:grid-cols-3" aria-label={t("listLabel")} data-testid="courses-list">
            {courses.map((course, index) => {
              const title = localizedTitle(course.titleEn, course.titleKm, locale);
              const otherTitle = [course.titleEn, course.titleKm].find((name) => name && name !== title);
              const sections = usageOf(course.id).total;
              return (
                <FilterItem key={course.id} id={course.id}>
                  <li className="min-w-0" data-testid="course-card">
                    {/* On a phone the photo is a square at the side, so four courses fit a screen; from 640px it is the top of a card. */}
                    <article className="student-card student-lift group relative flex h-full min-w-0 overflow-hidden border sm:flex-col">
                      <div className="relative w-28 shrink-0 overflow-hidden sm:w-auto">
                        <CoursePoster
                          posterUploadId={course.posterUploadId}
                          posterKey={course.imageKey}
                          courseCode={course.code}
                          alt={title}
                          priority={index < 3}
                          className="max-sm:aspect-auto max-sm:h-full sm:aspect-[2/1] motion-safe:transition-transform motion-safe:duration-500 motion-safe:group-hover:scale-[1.04]"
                        />
                        <span className="absolute start-3 top-3 rounded-full bg-white/90 px-3 py-1 text-sm font-semibold shadow-sm backdrop-blur-md max-sm:hidden">{course.code}</span>
                      </div>
                      <div className="flex min-w-0 flex-1 flex-col gap-2.5 p-4 sm:gap-3 sm:p-5">
                        <div className="min-w-0 space-y-1">
                          <p className="text-xs font-semibold text-muted-foreground sm:hidden">{course.code}</p>
                          <h2 className="text-base leading-snug font-semibold [overflow-wrap:anywhere] sm:text-lg">{title}</h2>
                          {otherTitle ? <p className="line-clamp-1 text-sm text-muted-foreground">{otherTitle}</p> : null}
                        </div>
                        <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
                          <span className="inline-flex items-center gap-1.5">
                            <GraduationCap aria-hidden="true" className="size-4" />
                            {t("creditsValue", { count: course.credits })}
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            <Layers aria-hidden="true" className="size-4" />
                            {t("sectionsValue", { count: sections })}
                          </span>
                          {/* The link covers the whole card. */}
                          <Link
                            href={`/admin/courses/${course.id}`}
                            className="ms-auto inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 font-medium text-foreground outline-none after:absolute after:inset-0 after:rounded-[inherit] group-hover:bg-foreground/[0.06] focus-visible:ring-2 focus-visible:ring-ring max-sm:sr-only"
                          >
                            <Pencil aria-hidden="true" className="size-4" />
                            {tcat("actions.edit")}
                            <span className="sr-only"> {course.code}</span>
                          </Link>
                        </div>
                      </div>
                    </article>
                  </li>
                </FilterItem>
              );
            })}
          </ul>
        </ListFilter>
      )}
    </div>
  );
}
