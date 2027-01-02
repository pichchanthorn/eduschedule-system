import type { Metadata } from "next";
import { Layers, Pencil, Plus, Users } from "lucide-react";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { FilterItem, ListFilter } from "@/components/admin/list-filter";
import { EmptyState } from "@/components/empty-state";
import { AdminPageHeader } from "@/components/layout/admin-page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { localizedTitle, parseIdFilter } from "@/domain/catalog";
import { cambodiaMomentFormat } from "@/domain/timezone";
import { CoursePoster } from "@/features/catalog/components/course-poster";
import { ScheduleSummary } from "@/features/catalog/components/schedule-summary";
import { listCourses } from "@/features/catalog/courses";
import { SECTION_STATUS_VARIANT } from "@/features/catalog/section-status";
import { termOptions } from "@/features/catalog/section-options";
import { listSections } from "@/features/catalog/sections";
import { listTerms } from "@/features/catalog/terms";
import { SectionChip } from "@/features/registration/components/section-chip";
import { Link } from "@/i18n/navigation";
import { requireAdmin } from "@/server/session";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "sections" });
  return { title: t("title") };
}

export default async function SectionsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const admin = await requireAdmin();

  // The term filter comes from the URL, so it is untrusted: it is only ever used as a query value.
  const termId = parseIdFilter((await searchParams).term);

  const t = await getTranslations("sections");
  const tcat = await getTranslations("catalog");
  const tsch = await getTranslations("schedule");
  const troster = await getTranslations("roster");
  const format = await getFormatter();
  const [sections, terms, courses] = await Promise.all([listSections(admin.id, { termId }), listTerms(admin.id), listCourses(admin.id)]);
  const courseById = new Map(courses.map((course) => [course.id, course]));
  const termChoices = termOptions(terms, locale);

  const published = (iso: string) => format.dateTime(new Date(iso), cambodiaMomentFormat(locale));

  /** The publish time, or a dash that screen readers read as "Not published" instead of a punctuation mark. */
  const publishedCell = (iso: string | null) =>
    iso ? (
      published(iso)
    ) : (
      <>
        <span aria-hidden="true">—</span>
        <span className="sr-only">{t("notPublished")}</span>
      </>
    );

  /** The edit link's name includes course, section code and term: the same course and code can exist in several terms. */
  const editLabel = (section: (typeof sections)[number]) => (
    <>
      <Pencil aria-hidden="true" />
      {tcat("actions.edit")}
      <span className="sr-only">
        {" "}
        {section.course.code} {section.sectionCode} {section.term.code}
      </span>
    </>
  );

  /** Same idea as the edit link: the name says which section, because the same course and code can exist in several terms. */
  const rosterLabel = (section: (typeof sections)[number]) => (
    <>
      <Users aria-hidden="true" />
      {troster("openRoster")}
      <span className="sr-only">
        {" "}
        {section.course.code} {section.sectionCode} {section.term.code}
      </span>
    </>
  );

  const photo = (section: (typeof sections)[number], className: string) => {
    const course = courseById.get(section.courseId);
    return <CoursePoster variant="thumb" posterUploadId={course?.posterUploadId} posterKey={course?.imageKey} courseCode={section.course.code} className={className} />;
  };

  const newSection = (
    <Button asChild>
      <Link href={termId ? `/admin/sections/new?term=${encodeURIComponent(termId)}` : "/admin/sections/new"}>
        <Plus aria-hidden="true" />
        {t("new")}
      </Link>
    </Button>
  );

  return (
    <div className="space-y-6">
      <AdminPageHeader
        icon={Layers}
        tone="bg-tone-4"
        title={t("title")}
        count={sections.length > 0 ? format.number(sections.length) : undefined}
        description={t("description")}
        action={sections.length > 0 ? newSection : null}
      />

      {/* A plain GET form: it works without JavaScript and keeps the filter in the URL. */}
      <form method="get" className="flex flex-wrap items-center gap-3 rounded-lg border bg-card p-3 sm:ps-5" data-testid="section-filter">
        <div className="flex min-w-0 flex-1 basis-60 flex-wrap items-center gap-x-3 gap-y-1.5 sm:max-w-xl sm:flex-nowrap">
          <label htmlFor="filter-term" className="text-sm font-medium sm:shrink-0">
            {t("filterLabel")}
          </label>
          <Select id="filter-term" name="term" defaultValue={termId ?? ""}>
            <option value="">{t("filterAll")}</option>
            {termChoices.map((term) => (
              <option key={term.id} value={term.id}>
                {term.label}
              </option>
            ))}
          </Select>
        </div>
        <Button type="submit" variant="outline">
          {t("filterApply")}
        </Button>
      </form>

      {sections.length === 0 ? (
        <EmptyState icon={Layers} testId="sections-empty" action={newSection}>
          {termId ? t("emptyFiltered") : t("empty")}
        </EmptyState>
      ) : (
        <ListFilter
          placeholder={t("searchPlaceholder")}
          chips={(["DRAFT", "PUBLISHED", "CANCELLED"] as const).map((value) => ({ value, label: tcat(`status.${value}`) }))}
          entries={sections.map((section) => ({
            id: section.id,
            text: [section.course.code, section.course.titleEn, section.course.titleKm, section.sectionCode, section.term.code, section.instructorName].filter(Boolean).join(" "),
            group: section.status,
          }))}
        >
          {/* Wide screens (1280px and up, where the table fits beside the sidebar): a table. */}
          <div className="hidden xl:block">
            <Table data-testid="sections-table">
              <TableCaption className="sr-only">{t("listLabel")}</TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead>{tcat("fields.course")}</TableHead>
                  <TableHead>{tcat("fields.term")}</TableHead>
                  <TableHead>{tsch("column")}</TableHead>
                  <TableHead>{tcat("fields.capacity")}</TableHead>
                  <TableHead>{tcat("fields.status")}</TableHead>
                  <TableHead>{tcat("fields.publishedAt")}</TableHead>
                  <TableHead>
                    <span className="sr-only">{tcat("list.actionsColumn")}</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sections.map((section) => (
                  <FilterItem key={section.id} id={section.id}>
                    <TableRow>
                      <TableCell>
                        <div className="flex items-center gap-3.5">
                          {photo(section, "w-20 shrink-0 rounded-[0.8rem]")}
                          <div className="min-w-0 space-y-1">
                            <p className="flex flex-wrap items-center gap-2 font-semibold">
                              {section.course.code}
                              <SectionChip code={section.sectionCode} className="text-xs" />
                            </p>
                            <p className="leading-snug text-muted-foreground">{localizedTitle(section.course.titleEn, section.course.titleKm, locale)}</p>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">{section.term.code}</TableCell>
                      <TableCell className="min-w-44 text-sm">
                        <ScheduleSummary meetings={section.meetings} instructorName={section.instructorName} />
                      </TableCell>
                      <TableCell className="tabular-nums">{section.capacity}</TableCell>
                      <TableCell>
                        <Badge variant={SECTION_STATUS_VARIANT[section.status]}>{tcat(`status.${section.status}`)}</Badge>
                      </TableCell>
                      <TableCell className="min-w-28 text-muted-foreground">{publishedCell(section.publishedAt)}</TableCell>
                      <TableCell>
                        <div className="flex flex-col items-stretch gap-2">
                          <Button asChild variant="outline" size="sm">
                            <Link href={`/admin/sections/${section.id}/roster`} data-testid="section-roster-link">
                              {rosterLabel(section)}
                            </Link>
                          </Button>
                          <Button asChild variant="outline" size="sm">
                            <Link href={`/admin/sections/${section.id}`}>{editLabel(section)}</Link>
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  </FilterItem>
                ))}
              </TableBody>
            </Table>
          </div>

          {/* Everything narrower: one card per section, so status, publish time and Edit are visible without scrolling sideways. */}
          <ul className="grid gap-4 md:grid-cols-2 xl:hidden" data-testid="sections-cards" aria-label={t("listLabel")}>
            {sections.map((section) => (
              <FilterItem key={section.id} id={section.id}>
                <li className="student-card flex min-w-0 flex-col gap-4 rounded-2xl border bg-card p-4 sm:p-5" data-testid="section-card">
                  <div className="flex items-start gap-3.5">
                    {photo(section, "w-24 shrink-0 rounded-[0.8rem]")}
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="flex flex-wrap items-center gap-2 font-semibold">
                        {section.course.code}
                        <SectionChip code={section.sectionCode} className="text-xs" />
                      </p>
                      <p className="text-sm leading-snug text-muted-foreground">{localizedTitle(section.course.titleEn, section.course.titleKm, locale)}</p>
                    </div>
                  </div>
                  <dl className="grid grid-cols-[auto_auto_minmax(0,1fr)] gap-x-4 gap-y-3 text-sm">
                    <div>
                      <dt className="text-muted-foreground">{tcat("fields.status")}</dt>
                      <dd className="mt-0.5">
                        <Badge variant={SECTION_STATUS_VARIANT[section.status]}>{tcat(`status.${section.status}`)}</Badge>
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">{tcat("fields.term")}</dt>
                      <dd className="font-medium whitespace-nowrap" data-testid="section-term-code">
                        {section.term.code}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">{tcat("fields.capacity")}</dt>
                      <dd className="font-medium">{section.capacity}</dd>
                    </div>
                    <div className="col-span-full">
                      <dt className="text-muted-foreground">{tsch("column")}</dt>
                      <dd className="font-medium">
                        <ScheduleSummary meetings={section.meetings} instructorName={section.instructorName} />
                      </dd>
                    </div>
                    <div className="col-span-full">
                      <dt className="text-muted-foreground">{tcat("fields.publishedAt")}</dt>
                      <dd className="font-medium">{publishedCell(section.publishedAt)}</dd>
                    </div>
                  </dl>
                  <div className="mt-auto grid grid-cols-2 gap-2">
                    <Button asChild variant="outline">
                      <Link href={`/admin/sections/${section.id}/roster`} data-testid="section-roster-link">
                        {rosterLabel(section)}
                      </Link>
                    </Button>
                    <Button asChild variant="outline">
                      <Link href={`/admin/sections/${section.id}`}>{editLabel(section)}</Link>
                    </Button>
                  </div>
                </li>
              </FilterItem>
            ))}
          </ul>
        </ListFilter>
      )}
    </div>
  );
}
