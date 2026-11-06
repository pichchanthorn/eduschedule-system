import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { SiteHeader } from "@/components/layout/site-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { TermForm } from "@/features/catalog/components/term-form";
import { requireAdmin } from "@/server/session";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "terms" });
  return { title: t("createTitle") };
}

export default async function NewTermPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const admin = await requireAdmin();
  const t = await getTranslations("terms");

  return (
    <>
      <SiteHeader userName={admin.name} />
      <main id="main" className="mx-auto w-full max-w-2xl px-4 py-8 sm:py-12">
        <Card>
          <CardHeader>
            <CardTitle>
              <h1>{t("createTitle")}</h1>
            </CardTitle>
            <CardDescription>{t("createDescription")}</CardDescription>
          </CardHeader>
          <CardContent>
            <TermForm />
          </CardContent>
        </Card>
      </main>
    </>
  );
}
