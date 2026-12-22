import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { LoginTabs, SignInCard } from "@/features/auth/components/login-tabs";
import { AuthHeader } from "@/components/layout/auth-header";
import { homePathFor } from "@/domain/account";
import { redirect } from "@/i18n/navigation";
import { getEnv } from "@/lib/env";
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
  if (user) redirect({ href: homePathFor(user), locale });

  const signUpOpen = getEnv().PUBLIC_SIGN_UP === "on";
  const t = await getTranslations("login");
  const tc = await getTranslations("common");

  // The soft-blue theme is scoped to this wrapper (`.student-theme`), so no other page is restyled.
  return (
    <div className="student-theme student-bg relative isolate min-h-dvh overflow-x-clip">
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-card px-3 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        {tc("skipToContent")}
      </a>

      {/* Decoration only, hidden from assistive technology. */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 hidden overflow-hidden lg:block">
        <div className="absolute start-[3%] top-32 size-64 rounded-full border-[24px] border-blue-300/40" />
        <div className="student-dots absolute end-[8%] top-48 h-40 w-28 opacity-50" />
      </div>

      <AuthHeader />
      <main id="main" className="mx-auto w-full max-w-lg px-4 pt-8 pb-12 sm:pt-12">
        <div className="mb-6 space-y-3 text-center sm:mb-8">
          <h1 className="text-2xl leading-normal font-semibold text-balance sm:text-3xl">{t("title")}</h1>
          <p className="leading-relaxed text-pretty text-muted-foreground">{signUpOpen ? t("subtitle") : t("subtitleSignInOnly")}</p>
        </div>
        {signUpOpen ? <LoginTabs defaultTab={mode === "signup" ? "signup" : "signin"} /> : <SignInCard />}
      </main>
    </div>
  );
}
