import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { AdminPageHeader } from "@/components/layout/admin-page-header";
import { Card, CardContent } from "@/components/ui/card";
import { ClassroomForm } from "@/features/catalog/components/classroom-form";
import { findClassroom } from "@/features/catalog/classrooms";
import { requireAdmin } from "@/server/session";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "classrooms" });
  return { title: t("editTitle") };
}

export default async function EditClassroomPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const admin = await requireAdmin();
  const t = await getTranslations("classrooms");

  // findClassroom re-checks the ADMIN role itself. A missing classroom is a real 404, not an empty form.
  const classroom = await findClassroom(admin.id, id);
  if (!classroom) notFound();

  return (
    <div className="mx-auto w-full max-w-xl space-y-6">
      <AdminPageHeader title={t("editTitle")} description={t("editDescription")} />
      <Card>
        <CardContent>
          <ClassroomForm classroom={classroom} />
        </CardContent>
      </Card>
    </div>
  );
}
