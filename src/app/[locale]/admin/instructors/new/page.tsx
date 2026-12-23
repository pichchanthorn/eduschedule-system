import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { AdminPageHeader } from "@/components/layout/admin-page-header";
import { InstructorForm } from "@/features/catalog/components/instructor-form";
import { requireAdmin } from "@/server/session";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "instructors" });
  return { title: t("createTitle") };
}

export default async function NewInstructorPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requireAdmin();
  const t = await getTranslations("instructors");

  return (
    <div className="space-y-6">
      <AdminPageHeader title={t("createTitle")} description={t("createDescription")} />
      <InstructorForm />
    </div>
  );
}
