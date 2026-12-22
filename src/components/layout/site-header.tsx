import { getTranslations } from "next-intl/server";
import { BrandLockup } from "./brand-lockup";
import { LanguageSwitcher } from "./language-switcher";
import { SignOutButton } from "./sign-out-button";

interface SiteHeaderProps {
  userName?: string | undefined;
}

export async function SiteHeader({ userName }: SiteHeaderProps) {
  const t = await getTranslations("common");
  return (
    <header className="border-b bg-card">
      <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-3 px-4 py-3">
        <BrandLockup variant="bar" href="/" />
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-3 max-md:[&_button]:h-11 max-md:[&_button]:min-w-11">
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
