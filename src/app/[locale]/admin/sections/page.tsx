import type { Metadata } from "next";
import { Plus } from "lucide-react";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { AdminPageHeader } from "@/components/layout/admin-page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { localizedTitle, parseIdFilter } from "@/domain/catalog";
import { cambodiaMomentFormat } from "@/domain/timezone";
import { ScheduleSummary } from "@/features/catalog/components/schedule-summary";
import { SECTION_STATUS_VARIANT } from "@/features/catalog/section-status";
import { termOptions } from "@/features/catalog/section-options";
import { listSections } from "@/features/catalog/sections";
import { listTerms } from "@/features/catalog/terms";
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
  const [sections, terms] = await Promise.all([listSections(admin.id, { termId }), listTerms(admin.id)]);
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
      {troster("openRoster")}
      <span className="sr-only">
        {" "}
        {section.course.code} {section.sectionCode} {section.term.code}
      </span>
    </>
  );

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title={t("title")}
        description={t("description")}
        action={
          <Button asChild>
            <Link href={termId ? `/admin/sections/new?term=${encodeURIComponent(termId)}` : "/admin/sections/new"}>
              <Plus aria-hidden="true" />
              {t("new")}
            </Link>
          </Button>
        }
      />

      {/* A plain GET form: it works without JavaScript and keeps the filter in the URL. */}
      <form method="get" className="flex flex-wrap items-end gap-3" data-testid="section-filter">
        <div className="min-w-60 flex-1 space-y-2 sm:max-w-md">
          <label htmlFor="filter-term" className="text-sm font-medium">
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
        <p data-testid="sections-empty" className="rounded-lg border bg-card px-4 py-8 text-center text-muted-foreground">
          {termId ? t("emptyFiltered") : t("empty")}
        </p>
      ) : (
        <>
          {/* Wide screens (1280px and up, where the table fits beside the sidebar): a table. */}
          <div className="hidden xl:block">
            <Table data-testid="sections-table">
              <TableCaption className="sr-only">{t("listLabel")}</TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead>{tcat("fields.course")}</TableHead>
                  <TableHead>{tcat("fields.term")}</TableHead>
                  <TableHead>{tcat("fields.sectionCode")}</TableHead>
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
                  <TableRow key={section.id}>
                    <TableCell>
                      <span className="font-medium">{section.course.code}</span>{" "}
                      <span className="text-muted-foreground">
                        {localizedTitle(section.course.titleEn, section.course.titleKm, locale)}
                      </span>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{section.term.code}</TableCell>
                    <TableCell className="font-medium">{section.sectionCode}</TableCell>
                    <TableCell className="text-sm">
                      <ScheduleSummary meetings={section.meetings} instructorName={section.instructorName} />
                    </TableCell>
                    <TableCell>{section.capacity}</TableCell>
                    <TableCell>
                      <Badge variant={SECTION_STATUS_VARIANT[section.status]}>{tcat(`status.${section.status}`)}</Badge>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{publishedCell(section.publishedAt)}</TableCell>
                    <TableCell className="text-end">
                      <div className="flex justify-end gap-2">
                        <Button asChild variant="outline">
                          <Link href={`/admin/sections/${section.id}/roster`} data-testid="section-roster-link">
                            {rosterLabel(section)}
                          </Link>
                        </Button>
                        <Button asChild variant="outline">
                          <Link href={`/admin/sections/${section.id}`}>{editLabel(section)}</Link>
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {/* Everything narrower: one card per section, so status, publish time and Edit are visible without scrolling sideways. */}
          <ul className="space-y-3 xl:hidden" data-testid="sections-cards" aria-label={t("listLabel")}>
            {sections.map((section) => (
              <li key={section.id} className="rounded-xl border bg-card p-4 shadow-sm" data-testid="section-card">
                <div className="flex items-start justify-between gap-3">
                  <p className="min-w-0 font-medium">
                    {section.course.code}{" "}
                    <span className="font-normal text-muted-foreground">
                      {localizedTitle(section.course.titleEn, section.course.titleKm, locale)}
                    </span>
                  </p>
                  <Badge variant={SECTION_STATUS_VARIANT[section.status]}>{tcat(`status.${section.status}`)}</Badge>
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                  <div>
                    <dt className="text-muted-foreground">{tcat("fields.term")}</dt>
                    <dd className="font-medium whitespace-nowrap" data-testid="section-term-code">
                      {section.term.code}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">{tcat("fields.sectionCode")}</dt>
                    <dd className="font-medium">{section.sectionCode}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">{tcat("fields.capacity")}</dt>
                    <dd className="font-medium">{section.capacity}</dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="text-muted-foreground">{tsch("column")}</dt>
                    <dd className="font-medium">
                      <ScheduleSummary meetings={section.meetings} instructorName={section.instructorName} />
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">{tcat("fields.publishedAt")}</dt>
                    <dd className="font-medium">{publishedCell(section.publishedAt)}</dd>
                  </div>
                </dl>
                <div className="mt-4 grid grid-cols-2 gap-2">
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
            ))}
          </ul>
        </>
      )}

      <Button asChild variant="outline">
        <Link href="/admin">{t("backToAdmin")}</Link>
      </Button>
    </div>
  );
}
