import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { AdminPageHeader } from "@/components/layout/admin-page-header";
import { AnnouncementForm } from "@/features/announcements/components/announcement-form";
import { listDepartments } from "@/features/students/departments";
import { requireAdmin } from "@/server/session";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "announcements.form" });
  return { title: t("createTitle") };
}

export default async function NewAnnouncementPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const admin = await requireAdmin();
  const t = await getTranslations("announcements.form");
  const departments = await listDepartments(admin.id);

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6">
      <AdminPageHeader title={t("createTitle")} description={t("createDescription")} />
      <AnnouncementForm departments={departments.map((d) => ({ id: d.id, name: d.name }))} />
    </div>
  );
}
