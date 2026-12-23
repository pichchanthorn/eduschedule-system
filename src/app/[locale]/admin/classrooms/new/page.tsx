import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { AdminPageHeader } from "@/components/layout/admin-page-header";
import { ClassroomForm } from "@/features/catalog/components/classroom-form";
import { requireAdmin } from "@/server/session";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "classrooms" });
  return { title: t("createTitle") };
}

export default async function NewClassroomPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requireAdmin();
  const t = await getTranslations("classrooms");

  return (
    <div className="space-y-6">
      <AdminPageHeader title={t("createTitle")} description={t("createDescription")} />
      <ClassroomForm />
    </div>
  );
}
