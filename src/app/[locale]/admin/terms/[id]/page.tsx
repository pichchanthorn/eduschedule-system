import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { AdminPageHeader } from "@/components/layout/admin-page-header";
import { TermForm } from "@/features/catalog/components/term-form";
import { findTerm } from "@/features/catalog/terms";
import { listSectionUsage } from "@/features/catalog/usage";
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
  const usageOf = await listSectionUsage(admin.id, "termId");

  return (
    <div className="space-y-6">
      <AdminPageHeader title={t("editTitle")} description={t("editDescription")} />
      <TermForm term={term} usage={usageOf(term.id)} />
    </div>
  );
}
