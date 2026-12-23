import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { AdminPageHeader } from "@/components/layout/admin-page-header";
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
  await requireAdmin();
  const t = await getTranslations("terms");

  return (
    <div className="space-y-6">
      <AdminPageHeader title={t("createTitle")} description={t("createDescription")} />
      <TermForm />
    </div>
  );
}
