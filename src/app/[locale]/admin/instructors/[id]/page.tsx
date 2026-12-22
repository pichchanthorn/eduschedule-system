import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { InstructorForm } from "@/features/catalog/components/instructor-form";
import { findInstructor } from "@/features/catalog/instructors";
import { requireAdmin } from "@/server/session";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "instructors" });
  return { title: t("editTitle") };
}

export default async function EditInstructorPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const admin = await requireAdmin();
  const t = await getTranslations("instructors");

  // findInstructor re-checks the ADMIN role itself. A missing instructor is a real 404, not an empty form.
  const instructor = await findInstructor(admin.id, id);
  if (!instructor) notFound();

  return (
    <div className="mx-auto w-full max-w-xl">
      <Card>
        <CardHeader>
          <CardTitle>
            <h1>{t("editTitle")}</h1>
          </CardTitle>
          <CardDescription>{t("editDescription")}</CardDescription>
        </CardHeader>
        <CardContent>
          <InstructorForm instructor={instructor} />
        </CardContent>
      </Card>
    </div>
  );
}
