import type { Metadata } from "next";
import { Plus } from "lucide-react";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { SiteHeader } from "@/components/layout/site-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { localizedTitle, parseIdFilter } from "@/domain/catalog";
import { cambodiaMomentFormat } from "@/domain/timezone";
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
  const tc = await getTranslations("common");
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

  return (
    <>
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-card px-3 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        {tc("skipToContent")}
      </a>
      <SiteHeader userName={admin.name} />
      <main id="main" className="mx-auto w-full max-w-5xl space-y-6 px-4 py-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <h1 className="text-2xl font-semibold sm:text-3xl">{t("title")}</h1>
            <p className="text-muted-foreground">{t("description")}</p>
          </div>
          <Button asChild>
            <Link href={termId ? `/admin/sections/new?term=${encodeURIComponent(termId)}` : "/admin/sections/new"}>
              <Plus aria-hidden="true" />
              {t("new")}
            </Link>
          </Button>
        </div>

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
            {/* Wide screens: a table. */}
            <div className="hidden md:block">
              <Table data-testid="sections-table">
                <TableCaption className="sr-only">{t("listLabel")}</TableCaption>
                <TableHeader>
                  <TableRow>
                    <TableHead>{tcat("fields.course")}</TableHead>
                    <TableHead>{tcat("fields.term")}</TableHead>
                    <TableHead>{tcat("fields.sectionCode")}</TableHead>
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
                      <TableCell>{section.capacity}</TableCell>
                      <TableCell>
                        <Badge variant={SECTION_STATUS_VARIANT[section.status]}>{tcat(`status.${section.status}`)}</Badge>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">{publishedCell(section.publishedAt)}</TableCell>
                      <TableCell className="text-end">
                        <Button asChild variant="outline">
                          <Link href={`/admin/sections/${section.id}`}>{editLabel(section)}</Link>
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>

            {/* Phones: one card per section, so status and publish time are visible without scrolling sideways. */}
            <ul className="space-y-3 md:hidden" data-testid="sections-cards" aria-label={t("listLabel")}>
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
                    <div>
                      <dt className="text-muted-foreground">{tcat("fields.publishedAt")}</dt>
                      <dd className="font-medium">{publishedCell(section.publishedAt)}</dd>
                    </div>
                  </dl>
                  <Button asChild variant="outline" className="mt-4 w-full">
                    <Link href={`/admin/sections/${section.id}`}>{editLabel(section)}</Link>
                  </Button>
                </li>
              ))}
            </ul>
          </>
        )}

        <Button asChild variant="outline">
          <Link href="/admin">{t("backToAdmin")}</Link>
        </Button>
      </main>
    </>
  );
}
