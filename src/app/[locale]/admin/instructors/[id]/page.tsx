import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { InstructorAccount } from "@/features/catalog/components/instructor-account";
import { InstructorForm } from "@/features/catalog/components/instructor-form";
import { findInstructorAccount } from "@/features/catalog/instructor-accounts";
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
  const account = await findInstructorAccount(admin.id, id);

  return (
    <div className="mx-auto w-full max-w-xl space-y-6">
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
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>{t("account.title")}</h2>
          </CardTitle>
          <CardDescription>{t("account.description")}</CardDescription>
        </CardHeader>
        <CardContent>
          <InstructorAccount instructor={instructor} account={account} />
        </CardContent>
      </Card>
    </div>
  );
}
