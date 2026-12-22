import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { UserAvatar } from "@/components/user-avatar";
import { Link } from "@/i18n/navigation";
import { getCurrentUser } from "@/server/session";
import { AdminNav } from "./admin-nav";
import { AdminTabBar } from "./admin-tab-bar";
import { BrandLockup } from "./brand-lockup";
import { LanguageSwitcher } from "./language-switcher";
import { SignOutButton } from "./sign-out-button";

/**
 * The frame of every admin page: the same grey page and white sheet as the other areas, the grouped menu (sidebar, icon
 * rail or bottom tab bar), a slim top bar with the language switcher, the admin's photo (or initials) and Sign out, and
 * the one <main> landmark with the skip link that points at it. It only draws the frame:
 * every admin page still checks the sign-in and the ADMIN role itself, and so does the admin layout.
 */
export async function AdminShell({ userName, children }: { userName: string; children: ReactNode }) {
  const t = await getTranslations("common");
  const tn = await getTranslations("adminNav");
  // Read fresh (and once per request), so a photo changed a moment ago shows here at once.
  const me = await getCurrentUser();

  return (
    <div className="min-h-dvh bg-background text-foreground">
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-card px-3 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        {t("skipToContent")}
      </a>

      <div className="mx-auto flex min-h-dvh w-full max-w-[1600px]">
        {/* The brand sits in the sidebar from 1024px up; below that it moves to the top bar. */}
        <AdminNav brand={<BrandLockup variant="sidebar" href="/admin" />} />
        <AdminTabBar />

        {/* From 768px the page is one white sheet on the grey background, beside the menu (as in PortalShell). */}
        <div className="flex min-w-0 flex-1 flex-col md:my-2 md:me-2 md:rounded-3xl md:border md:border-border md:bg-card">
          {/* Phone: two rows (brand and account, then the language switcher). From 768px: one slim row. The language
              switcher is rendered twice and CSS shows one, so the keyboard order matches the drawing order in both. */}
          <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border bg-card px-4 py-2.5 md:flex-nowrap md:rounded-t-3xl md:px-6 lg:px-8">
            <div className="min-w-0 flex-1 md:flex-none lg:hidden">
              <BrandLockup variant="bar" href="/admin" />
            </div>
            <p className="hidden text-sm font-medium text-muted-foreground lg:block">{tn("area")}</p>

            <div className="hidden md:ms-auto md:flex">
              <LanguageSwitcher />
            </div>

            <div className="ms-auto flex shrink-0 items-center gap-2 sm:gap-3 md:ms-0">
              <Link
                href="/account"
                title={tn("account")}
                aria-label={tn("account")}
                className="shrink-0 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
                data-testid="topbar-avatar"
              >
                <UserAvatar userId={me?.id ?? ""} name={userName} photoFile={me?.photoFile} />
              </Link>
              {/* The full "Signed in as {name}" is there for screen readers; sighted users see the name alone. */}
              <span className="sr-only">{t("signedInAs", { name: userName })}</span>
              <span aria-hidden="true" title={userName} className="hidden lg:block lg:max-w-56 lg:truncate lg:text-sm lg:font-medium">
                {userName}
              </span>
              {/* A phone has no sidebar foot, so Sign out is here; from 768px it is in the sidebar or rail. */}
              <div className="md:hidden [&_button]:h-11 [&_button]:min-w-11">
                <SignOutButton />
              </div>
            </div>

            <div className="flex w-full justify-end md:hidden">
              <LanguageSwitcher />
            </div>
          </header>

          <main id="main" className="min-w-0 flex-1 px-4 pt-6 pb-28 sm:px-6 md:pb-12 lg:px-8">
            <div className="mx-auto w-full max-w-6xl space-y-6">{children}</div>
          </main>
        </div>
      </div>
    </div>
  );
}
