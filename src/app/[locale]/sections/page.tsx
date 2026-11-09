import type { Metadata } from "next";
import { Info } from "lucide-react";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { SiteHeader } from "@/components/layout/site-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { localizedTitle, parseIdFilter } from "@/domain/catalog";
import { systemClock, type RegistrationWindowState } from "@/domain/registration";
import { cambodiaMomentFormat, parseDateOnly } from "@/domain/timezone";
import { ALL_TERMS, groupSectionsByTerm, selectTerms, termWindowState } from "@/features/registration/browse";
import { SectionCard } from "@/features/registration/components/section-card";
import { StudentNav } from "@/features/registration/components/student-nav";
import { listBrowsableSections } from "@/features/registration/registrations";
import { requireStudent } from "@/server/session";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "browse" });
  return { title: t("title") };
}

const WINDOW_BADGE: Record<RegistrationWindowState, "success" | "info" | "secondary"> = {
  OPEN: "success",
  NOT_OPEN_YET: "info",
  CLOSED: "secondary",
};

// Rendered on every request: it reads the signed-in student's session and cookies, the clock and the
// live seat counts, so nothing about this page may be cached or prerendered.
export default async function BrowseSectionsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const student = await requireStudent();

  const t = await getTranslations("browse");
  const tcat = await getTranslations("catalog");
  const tc = await getTranslations("common");
  const format = await getFormatter();

  // The term comes from the URL, so it is untrusted. It is only compared with the terms that exist, never
  // echoed back or put in a query: an unknown, blank, repeated or oversized value just means "no choice".
  const termParam = (await searchParams).term;

  const sections = await listBrowsableSections(student.id);
  const now = systemClock();
  const groups = groupSectionsByTerm(sections);
  const selection = selectTerms(groups, termParam, now);
  // All terms are shown without the student asking when no term is open: say why.
  const showNoOpenTermNotice = selection.mode === "all" && parseIdFilter(termParam) !== ALL_TERMS && groups.length > 0;

  // Term days have no time and no zone, so they are formatted in UTC, where they are anchored. Registration
  // times are instants, shown in Cambodia time.
  const day = (value: string) => format.dateTime(parseDateOnly(value) ?? new Date(value), { dateStyle: "medium", timeZone: "UTC" });
  const moment = (iso: string) => format.dateTime(new Date(iso), cambodiaMomentFormat(locale));
  const termLabel = (term: { code: string; nameEn: string; nameKm: string | null }) =>
    `${term.code} — ${localizedTitle(term.nameEn, term.nameKm, locale)}`;

  return (
    <>
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-card px-3 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        {tc("skipToContent")}
      </a>
      <SiteHeader userName={student.name} />
      <StudentNav current="sections" />
      <main id="main" className="mx-auto w-full max-w-5xl space-y-6 px-4 py-8">
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold sm:text-3xl">{t("title")}</h1>
          <p className="text-muted-foreground">{t("description")}</p>
          <p className="text-sm text-muted-foreground">{tcat("fields.timeZoneHint")}</p>
        </div>

        {groups.length === 0 ? (
          <p data-testid="browse-empty" className="rounded-lg border bg-card px-4 py-8 text-center text-muted-foreground">
            {t("empty")}
          </p>
        ) : (
          <>
            {/* A plain GET form: it works without JavaScript and keeps the choice in the URL. */}
            <form method="get" className="flex flex-wrap items-end gap-3" data-testid="browse-filter">
              <div className="min-w-0 flex-1 basis-60 space-y-2 sm:max-w-md">
                <label htmlFor="browse-term" className="text-sm font-medium">
                  {t("filterLabel")}
                </label>
                <Select id="browse-term" name="term" defaultValue={selection.selectedTermId ?? ALL_TERMS}>
                  <option value={ALL_TERMS}>{t("filterAll")}</option>
                  {groups.map((group) => (
                    <option key={group.term.id} value={group.term.id}>
                      {termLabel(group.term)}
                    </option>
                  ))}
                </Select>
              </div>
              <Button type="submit" variant="outline">
                {t("filterApply")}
              </Button>
            </form>

            {showNoOpenTermNotice ? (
              <p
                data-testid="browse-no-open-term"
                className="flex items-start gap-2 rounded-lg border bg-card px-4 py-3 text-sm text-muted-foreground"
              >
                <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                <span className="min-w-0">{t("noOpenTerm")}</span>
              </p>
            ) : null}

            {selection.groups.map((group) => {
              const headingId = `term-${group.term.id}`;
              const windowState = termWindowState(group, now);
              return (
                <section key={group.term.id} aria-labelledby={headingId} className="space-y-3" data-testid="term-group">
                  <header className="space-y-1">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <h2 id={headingId} className="min-w-0 text-xl font-semibold [overflow-wrap:anywhere]">
                        {termLabel(group.term)}
                      </h2>
                      <Badge variant={WINDOW_BADGE[windowState]} data-testid="term-window-state" data-state={windowState}>
                        {t(`windowState.${windowState}`)}
                      </Badge>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {t("termDates", { start: day(group.term.startDate), end: day(group.term.endDate) })}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {t("registrationWindow", {
                        opens: moment(group.registrationOpensAt),
                        closes: moment(group.registrationClosesAt),
                      })}
                    </p>
                  </header>
                  <ul aria-label={t("listLabel", { term: group.term.code })} className="grid gap-4 md:grid-cols-2">
                    {group.sections.map((section) => (
                      <li key={section.id} className="min-w-0">
                        <SectionCard section={section} now={now} locale={locale} />
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </>
        )}
      </main>
    </>
  );
}
