import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { SiteHeader } from "@/components/layout/site-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { TermForm } from "@/features/catalog/components/term-form";
import { findTerm } from "@/features/catalog/terms";
import { requireAdmin } from "@/server/session";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "terms" });
  return { title: t("editTitle") };
}

export default async function EditTermPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const admin = await requireAdmin();
  const t = await getTranslations("terms");

  // findTerm re-checks the ADMIN role itself. A missing term is a real 404, not an empty form.
  const term = await findTerm(admin.id, id);
  if (!term) notFound();

  return (
    <>
      <SiteHeader userName={admin.name} />
      <main id="main" className="mx-auto w-full max-w-2xl px-4 py-8 sm:py-12">
        <Card>
          <CardHeader>
            <CardTitle>
              <h1>{t("editTitle")}</h1>
            </CardTitle>
            <CardDescription>{t("editDescription")}</CardDescription>
          </CardHeader>
          <CardContent>
            <TermForm term={term} />
          </CardContent>
        </Card>
      </main>
    </>
  );
}
