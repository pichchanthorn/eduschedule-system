import type { Metadata } from "next";
import { ArrowLeft, Info } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ChangePasswordForm } from "@/features/auth/components/change-password-form";
import { SiteHeader } from "@/components/layout/site-header";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Link } from "@/i18n/navigation";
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
  const tc = await getTranslations("common");

  return (
    <div className="student-theme student-bg min-h-dvh">
      <SiteHeader userName={user.name} />
      <main id="main" className="mx-auto w-full max-w-xl px-4 py-8 sm:py-12">
        {!user.mustChangePassword ? (
          <Link
            href={user.role === "STUDENT" ? "/profile" : "/account"}
            className="mb-3 inline-flex min-h-11 items-center gap-2 rounded-md text-sm font-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ArrowLeft aria-hidden="true" className="size-4" />
            {user.role === "STUDENT" ? tc("myProfile") : tc("myAccount")}
          </Link>
        ) : null}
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
    </div>
  );
}
