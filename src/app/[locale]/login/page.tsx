import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { LoginTabs } from "@/features/auth/components/login-tabs";
import { SiteHeader } from "@/components/layout/site-header";
import { redirect } from "@/i18n/navigation";
import { getCurrentUser } from "@/server/session";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "signIn" });
  return { title: t("submit") };
}

export default async function LoginPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ mode?: string }>;
}) {
  const { locale } = await params;
  const { mode } = await searchParams;
  setRequestLocale(locale);

  const user = await getCurrentUser();
  if (user) redirect({ href: user.mustChangePassword ? "/change-password" : "/account", locale });

  const t = await getTranslations("login");
  const tc = await getTranslations("common");

  return (
    <>
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-card px-3 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        {tc("skipToContent")}
      </a>
      <SiteHeader />
      <main id="main" className="mx-auto w-full max-w-xl px-4 py-8 sm:py-12">
        <div className="mb-6 space-y-2 text-center">
          <h1 className="text-2xl font-semibold sm:text-3xl">{t("title")}</h1>
          <p className="text-muted-foreground">{t("subtitle")}</p>
        </div>
        <LoginTabs defaultTab={mode === "signup" ? "signup" : "signin"} />
      </main>
    </>
  );
}
