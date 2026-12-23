import type { Metadata } from "next";
import { CalendarDays, CalendarRange, ClipboardList, Pencil, Plus } from "lucide-react";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { IconTile } from "@/components/admin/icon-tile";
import { FilterItem, ListFilter } from "@/components/admin/list-filter";
import { EmptyState } from "@/components/empty-state";
import { AdminPageHeader } from "@/components/layout/admin-page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { localizedTitle } from "@/domain/catalog";
import { registrationWindowState, systemClock, type RegistrationWindowState } from "@/domain/registration";
import { cambodiaMomentFormat, parseDateOnly } from "@/domain/timezone";
import { listTerms, type TermDto } from "@/features/catalog/terms";
import { listSectionUsage } from "@/features/catalog/usage";
import { Link } from "@/i18n/navigation";
import { requireAdmin } from "@/server/session";

const WINDOW_BADGE = { OPEN: "success", NOT_OPEN_YET: "info", CLOSED: "secondary" } as const satisfies Record<RegistrationWindowState, string>;
const WINDOW_TONE = { OPEN: "bg-tone-3", NOT_OPEN_YET: "bg-tone-1", CLOSED: "bg-secondary" } as const satisfies Record<RegistrationWindowState, string>;

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "terms" });
  return { title: t("title") };
}

export default async function TermsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const admin = await requireAdmin();

  const t = await getTranslations("terms");
  const tcat = await getTranslations("catalog");
  const format = await getFormatter();
  const [terms, usageOf] = await Promise.all([listTerms(admin.id), listSectionUsage(admin.id, "termId")]);
  const now = systemClock();
  const windowOf = (term: TermDto) => registrationWindowState({ opensAt: new Date(term.registrationOpensAt), closesAt: new Date(term.registrationClosesAt) }, now);

  // Term days have no time and no zone, so they are formatted in UTC, where they are anchored: no zone
  // conversion can move them to another day. Registration times are instants, shown in Cambodia time.
  const day = (value: string) => format.dateTime(parseDateOnly(value) ?? new Date(value), { dateStyle: "medium", timeZone: "UTC" });
  const moment = (iso: string) => format.dateTime(new Date(iso), cambodiaMomentFormat(locale));

  const newTerm = (
    <Button asChild>
      <Link href="/admin/terms/new">
        <Plus aria-hidden="true" />
        {t("new")}
      </Link>
    </Button>
  );

  return (
    <div className="space-y-6">
      <AdminPageHeader icon={CalendarRange} title={t("title")} count={terms.length > 0 ? format.number(terms.length) : undefined} description={t("description")} action={terms.length > 0 ? newTerm : null}>
        <p className="text-sm text-muted-foreground">{tcat("fields.timeZoneHint")}</p>
      </AdminPageHeader>

      {terms.length === 0 ? (
        <EmptyState icon={CalendarRange} testId="terms-empty" action={newTerm}>
          {t("empty")}
        </EmptyState>
      ) : (
        <ListFilter
          placeholder={t("searchPlaceholder")}
          chips={(["OPEN", "NOT_OPEN_YET", "CLOSED"] as const).map((value) => ({ value, label: t(`window.${value}`) }))}
          entries={terms.map((term) => ({ id: term.id, text: [term.code, term.nameEn, term.nameKm].filter(Boolean).join(" "), group: windowOf(term) }))}
        >
          {/* Wide screens (1280px and up): a table. */}
          <div className="hidden xl:block">
            <Table data-testid="terms-table">
              <TableCaption className="sr-only">{t("listLabel")}</TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead>{tcat("fields.term")}</TableHead>
                  <TableHead>{t("datesColumn")}</TableHead>
                  <TableHead>{t("registrationColumn")}</TableHead>
                  <TableHead>
                    <span className="sr-only">{tcat("list.actionsColumn")}</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {terms.map((term) => {
                  const state = windowOf(term);
                  return (
                    <FilterItem key={term.id} id={term.id}>
                      <TableRow>
                        <TableCell>
                          <div className="flex items-center gap-3.5">
                            <IconTile icon={CalendarRange} tone={WINDOW_TONE[state]} />
                            <div className="min-w-0">
                              <p className="font-semibold [overflow-wrap:anywhere]">{localizedTitle(term.nameEn, term.nameKm, locale)}</p>
                              <p className="text-muted-foreground">
                                {term.code} · {t("sectionsValue", { count: usageOf(term.id).total })}
                              </p>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          {day(term.startDate)} – {day(term.endDate)}
                        </TableCell>
                        <TableCell className="space-y-1.5 whitespace-nowrap">
                          <Badge variant={WINDOW_BADGE[state]}>{t(`window.${state}`)}</Badge>
                          <p className="text-muted-foreground">
                            {moment(term.registrationOpensAt)} – {moment(term.registrationClosesAt)}
                          </p>
                        </TableCell>
                        <TableCell className="text-end">
                          <Button asChild variant="outline" size="sm">
                            <Link href={`/admin/terms/${term.id}`}>
                              <Pencil aria-hidden="true" />
                              {tcat("actions.edit")}
                              <span className="sr-only"> {term.code}</span>
                            </Link>
                          </Button>
                        </TableCell>
                      </TableRow>
                    </FilterItem>
                  );
                })}
              </TableBody>
            </Table>
          </div>

          {/* Everything narrower: one card per term, so the dates and Edit are visible without scrolling sideways. */}
          <ul className="grid gap-4 md:grid-cols-2 xl:hidden" data-testid="terms-cards" aria-label={t("listLabel")}>
            {terms.map((term) => {
              const state = windowOf(term);
              return (
                <FilterItem key={term.id} id={term.id}>
                  <li className="student-card flex min-w-0 flex-col gap-4 rounded-2xl border bg-card p-4 sm:p-5" data-testid="term-card">
                    <div className="flex items-start gap-3.5">
                      <IconTile icon={CalendarRange} tone={WINDOW_TONE[state]} />
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold [overflow-wrap:anywhere]">{localizedTitle(term.nameEn, term.nameKm, locale)}</p>
                        <p className="text-sm text-muted-foreground">
                          {term.code} · {t("sectionsValue", { count: usageOf(term.id).total })}
                        </p>
                      </div>
                      <Badge variant={WINDOW_BADGE[state]}>{t(`window.${state}`)}</Badge>
                    </div>
                    <dl className="space-y-3 text-sm">
                      <div className="flex gap-2.5">
                        <CalendarDays aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                        <div className="min-w-0">
                          <dt className="text-muted-foreground">{t("datesColumn")}</dt>
                          <dd className="font-medium">
                            {day(term.startDate)} – {day(term.endDate)}
                          </dd>
                        </div>
                      </div>
                      <div className="flex gap-2.5">
                        <ClipboardList aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                        <div className="min-w-0">
                          <dt className="text-muted-foreground">{t("registrationColumn")}</dt>
                          <dd className="font-medium">
                            {moment(term.registrationOpensAt)} – {moment(term.registrationClosesAt)}
                          </dd>
                        </div>
                      </div>
                    </dl>
                    <Button asChild variant="outline" className="mt-auto w-full">
                      <Link href={`/admin/terms/${term.id}`}>
                        <Pencil aria-hidden="true" />
                        {tcat("actions.edit")}
                        <span className="sr-only"> {term.code}</span>
                      </Link>
                    </Button>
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
