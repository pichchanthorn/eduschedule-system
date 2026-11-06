import { CalendarDays } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { LanguageSwitcher } from "./language-switcher";
import { SignOutButton } from "./sign-out-button";

interface SiteHeaderProps {
  userName?: string | undefined;
}

export async function SiteHeader({ userName }: SiteHeaderProps) {
  const t = await getTranslations("common");
  return (
    <header className="border-b bg-card">
      <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-3">
        <Link href="/" className="flex items-center gap-2 rounded-md text-lg font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <CalendarDays aria-hidden="true" className="size-6 text-primary" />
          <span>{t("appName")}</span>
        </Link>
        <div className="flex items-center gap-2 sm:gap-3">
          {userName ? (
            <span className="hidden max-w-48 truncate text-sm text-muted-foreground md:inline">
              {t("signedInAs", { name: userName })}
            </span>
          ) : null}
          <LanguageSwitcher />
          {userName ? <SignOutButton /> : null}
        </div>
      </div>
    </header>
  );
}
