import type { Metadata } from "next";
import { Info } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ChangePasswordForm } from "@/features/auth/components/change-password-form";
import { SiteHeader } from "@/components/layout/site-header";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/server/session";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "changePassword" });
  return { title: t("title") };
}

export default async function ChangePasswordPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser({ allowPasswordChangePending: true });
  const t = await getTranslations("changePassword");

  return (
    <>
      <SiteHeader userName={user.name} />
      <main id="main" className="mx-auto w-full max-w-xl px-4 py-8 sm:py-12">
        <Card>
          <CardHeader>
            <CardTitle>
              <h1>{t("title")}</h1>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            {user.mustChangePassword ? (
              <Alert variant="info">
                <Info aria-hidden="true" />
                <AlertDescription>{t("requiredNotice")}</AlertDescription>
              </Alert>
            ) : null}
            <ChangePasswordForm temporary={user.mustChangePassword} />
          </CardContent>
        </Card>
      </main>
    </>
  );
}
