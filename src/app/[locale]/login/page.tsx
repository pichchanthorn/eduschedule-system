import { BookOpen, CalendarDays, ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import Image from "next/image";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { CSSProperties } from "react";
import { LoginTabs, SignInCard } from "@/features/auth/components/login-tabs";
import { LanguageSwitcher } from "@/components/layout/language-switcher";
import { homePathFor } from "@/domain/account";
import { redirect } from "@/i18n/navigation";
import { getEnv } from "@/lib/env";
import { getCurrentUser } from "@/server/session";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "signIn" });
  return { title: t("submit") };
}

/** What the system does, beside the form on a wide screen. */
const FEATURES = [
  { key: "browse", icon: BookOpen, tone: "bg-tone-1" },
  { key: "conflict", icon: ShieldCheck, tone: "bg-tone-3" },
  { key: "timetable", icon: CalendarDays, tone: "bg-tone-2" },
] as const;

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

  return (
    <div className="student-theme student-bg min-h-dvh overflow-x-clip">
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-card px-3 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        {tc("skipToContent")}
      </a>

      <header className="mx-auto flex w-full max-w-5xl justify-end px-4 pt-4 sm:px-6">
        <LanguageSwitcher />
      </header>

      {/* One column up to 1024px: whose system this is, then the form. From there the two sit side by side, centred on the screen. */}
      <main
        id="main"
        className="mx-auto grid w-full max-w-lg gap-6 px-4 pt-2 pb-12 sm:gap-8 lg:min-h-[calc(100dvh-8rem)] lg:max-w-5xl lg:grid-cols-[1fr_28rem] lg:items-center lg:gap-14 lg:px-6"
      >
        <div className="student-rise text-center lg:text-start">
          {/* The names are written beside the crest, so it needs no alt text. */}
          <div className="flex flex-col items-center gap-3 lg:flex-row lg:gap-4" data-testid="login-brand">
            <Image src="/brand/bbu-logo.png" alt="" width={148} height={200} priority className="h-20 w-auto shrink-0 drop-shadow-md sm:h-24" />
            <p className="min-w-0">
              <span className="block text-xl leading-snug font-semibold">{tc("appName")}</span>{" "}
              <span className="block text-sm text-muted-foreground">{tc("universityName")}</span>
            </p>
          </div>
          <h1 className="mt-4 text-2xl leading-normal font-semibold text-balance sm:text-3xl lg:mt-8">{t("title")}</h1>
          <p className="mt-1 leading-relaxed text-pretty text-muted-foreground lg:mt-3 lg:text-lg">{signUpOpen ? t("subtitle") : t("subtitleSignInOnly")}</p>
          <ul className="mt-8 hidden space-y-4 lg:block">
            {FEATURES.map(({ key, icon: Icon, tone }, index) => (
              <li key={key} className="student-rise flex items-center gap-3" style={{ "--i": index + 1 } as CSSProperties}>
                <span aria-hidden="true" className={`grid size-11 shrink-0 place-items-center rounded-2xl shadow-xs ${tone}`}>
                  <Icon className="size-5" />
                </span>
                <span className="min-w-0 text-pretty">{t(`features.${key}`)}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="student-rise min-w-0" style={{ "--i": 2 } as CSSProperties}>
          {signUpOpen ? <LoginTabs defaultTab={mode === "signup" ? "signup" : "signin"} /> : <SignInCard signUpOpen={false} />}
        </div>
      </main>
    </div>
  );
}
