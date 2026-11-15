import type { Metadata } from "next";
import { Plus } from "lucide-react";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { AdminPageHeader } from "@/components/layout/admin-page-header";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { localizedTitle } from "@/domain/catalog";
import { cambodiaMomentFormat, parseDateOnly } from "@/domain/timezone";
import { listTerms } from "@/features/catalog/terms";
import { Link } from "@/i18n/navigation";
import { requireAdmin } from "@/server/session";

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
  const terms = await listTerms(admin.id);

  // Term days have no time and no zone, so they are formatted in UTC, where they are anchored: no zone
  // conversion can move them to another day. Registration times are instants, shown in Cambodia time.
  const day = (value: string) => format.dateTime(parseDateOnly(value) ?? new Date(value), { dateStyle: "medium", timeZone: "UTC" });
  const moment = (iso: string) => format.dateTime(new Date(iso), cambodiaMomentFormat(locale));

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title={t("title")}
        description={t("description")}
        action={
          <Button asChild>
            <Link href="/admin/terms/new">
              <Plus aria-hidden="true" />
              {t("new")}
            </Link>
          </Button>
        }
      >
        <p className="text-sm text-muted-foreground">{tcat("fields.timeZoneHint")}</p>
      </AdminPageHeader>

      {terms.length === 0 ? (
        <p data-testid="terms-empty" className="rounded-lg border bg-card px-4 py-8 text-center text-muted-foreground">
          {t("empty")}
        </p>
      ) : (
        <>
        {/* Wide screens (1280px and up): a table. */}
        <div className="hidden xl:block">
        <Table data-testid="terms-table">
          <TableCaption className="sr-only">{t("listLabel")}</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead>{tcat("fields.code")}</TableHead>
              <TableHead>{t("nameColumn")}</TableHead>
              <TableHead>{t("datesColumn")}</TableHead>
              <TableHead>{t("registrationColumn")}</TableHead>
              <TableHead>
                <span className="sr-only">{tcat("list.actionsColumn")}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {terms.map((term) => (
              <TableRow key={term.id}>
                <TableCell className="font-medium">{term.code}</TableCell>
                <TableCell>{localizedTitle(term.nameEn, term.nameKm, locale)}</TableCell>
                <TableCell className="whitespace-nowrap">
                  {day(term.startDate)} – {day(term.endDate)}
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  {moment(term.registrationOpensAt)} – {moment(term.registrationClosesAt)}
                </TableCell>
                <TableCell className="text-end">
                  <Button asChild variant="outline">
                    <Link href={`/admin/terms/${term.id}`}>
                      {tcat("actions.edit")}
                      <span className="sr-only"> {term.code}</span>
                    </Link>
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        </div>

        {/* Everything narrower: one card per term, so the dates and Edit are visible without scrolling sideways. */}
        <ul className="space-y-3 xl:hidden" data-testid="terms-cards" aria-label={t("listLabel")}>
          {terms.map((term) => (
            <li key={term.id} className="rounded-xl border bg-card p-4 shadow-sm" data-testid="term-card">
              <p className="min-w-0 font-medium [overflow-wrap:anywhere]">
                {term.code} <span className="font-normal text-muted-foreground">{localizedTitle(term.nameEn, term.nameKm, locale)}</span>
              </p>
              <dl className="mt-3 space-y-3 text-sm">
                <div>
                  <dt className="text-muted-foreground">{t("datesColumn")}</dt>
                  <dd className="font-medium">
                    {day(term.startDate)} – {day(term.endDate)}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">{t("registrationColumn")}</dt>
                  <dd className="font-medium">
                    {moment(term.registrationOpensAt)} – {moment(term.registrationClosesAt)}
                  </dd>
                </div>
              </dl>
              <Button asChild variant="outline" className="mt-4 w-full">
                <Link href={`/admin/terms/${term.id}`}>
                  {tcat("actions.edit")}
                  <span className="sr-only"> {term.code}</span>
                </Link>
              </Button>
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
