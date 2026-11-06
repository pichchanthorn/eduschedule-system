import type { Metadata } from "next";
import { Plus } from "lucide-react";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { SiteHeader } from "@/components/layout/site-header";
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
  const tc = await getTranslations("common");
  const format = await getFormatter();
  const terms = await listTerms(admin.id);

  // Term days have no time and no zone, so they are formatted in UTC, where they are anchored: no zone
  // conversion can move them to another day. Registration times are instants, shown in Cambodia time.
  const day = (value: string) => format.dateTime(parseDateOnly(value) ?? new Date(value), { dateStyle: "medium", timeZone: "UTC" });
  const moment = (iso: string) => format.dateTime(new Date(iso), cambodiaMomentFormat(locale));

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
            <p className="text-sm text-muted-foreground">{tcat("fields.timeZoneHint")}</p>
          </div>
          <Button asChild>
            <Link href="/admin/terms/new">
              <Plus aria-hidden="true" />
              {t("new")}
            </Link>
          </Button>
        </div>

        {terms.length === 0 ? (
          <p data-testid="terms-empty" className="rounded-lg border bg-card px-4 py-8 text-center text-muted-foreground">
            {t("empty")}
          </p>
        ) : (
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
        )}

        <Button asChild variant="outline">
          <Link href="/admin">{t("backToAdmin")}</Link>
        </Button>
      </main>
    </>
  );
}
