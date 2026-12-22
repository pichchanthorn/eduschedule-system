import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { UserAvatar } from "@/components/user-avatar";
import { Link } from "@/i18n/navigation";
import { getCurrentUser } from "@/server/session";
import { BrandLockup } from "./brand-lockup";
import { LanguageSwitcher } from "./language-switcher";
import { SignOutButton } from "./sign-out-button";

interface PortalShellProps {
  /** The menu of this area. */
  nav: ReactNode;
  /** Where the logo in the top bar leads (the menu has its own logo on a wide screen). */
  homeHref: string;
  /** Shown in the top bar before the avatar (the students' bell). */
  topBar?: ReactNode;
  /** The signed-in person's name. Omitted by loading screens, which do not know it yet (the avatar and Sign out are then left out). */
  userName?: string | undefined;
  children: ReactNode;
}

/**
 * The frame of every page that is not an administrator's (student-shell.tsx and teaching-shell.tsx fill it in): soft-blue background, the menu (sidebar, icon rail or bottom tab bar), a top
 * bar with the language switcher, the person's photo (or initials) and Sign out, and the <main> landmark. Its theme is
 * scoped to `.student-theme`, so it cannot restyle the admin, login or change-password pages. It restyles
 * only; sign-in checks stay in each page.
 */
export async function PortalShell({ nav, homeHref, topBar, userName, children }: PortalShellProps) {
  const t = await getTranslations("common");

  // The signed-in user, read fresh (and once per request), so a photo changed a moment ago shows here at once. A failure here must
  // never break the page: the initials show instead.
  const me = userName ? await getCurrentUser().catch(() => null) : null;

  return (
    <div className="student-theme student-bg relative isolate min-h-dvh overflow-x-clip">
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-card px-3 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        {t("skipToContent")}
      </a>

      {/* Decoration only: a ring and a dot grid, like the reference. Hidden from assistive technology. */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 hidden overflow-hidden lg:block">
        <div className="absolute -top-28 start-[28%] size-72 rounded-full border-[28px] border-blue-300/40" />
        <div className="student-dots absolute start-72 top-44 h-40 w-28 opacity-50" />
      </div>

      <div className="mx-auto flex min-h-dvh w-full max-w-[1440px]">
        {/* The brand sits in the sidebar from 1024px up; below that it moves to the top bar (see the header). */}
        {nav}

        <div className="flex min-w-0 flex-1 flex-col">
          {/* Phone (under 768px): two rows, not sticky (the tab bar already keeps the menu in reach).
              Row 1: the brand lockup, then the avatar and Sign out. Row 2: the language switcher, on the right.
              Tablet and desktop: one row. The brand lockup shows here only below 1024px; from there the sidebar carries it.
              The language switcher is rendered twice, once per layout, and CSS shows only one (the other is display:none,
              so it is neither focusable nor read out). That is what lets the keyboard order match the drawing order in both:
              phone: lockup, Sign out, language (row 2); tablet and desktop: lockup, language, Sign out. */}
          <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border bg-white/80 px-4 py-3 backdrop-blur md:flex-nowrap md:border-b-0 md:bg-transparent md:px-6 md:py-4 md:backdrop-blur-none lg:px-8">
            <div className="min-w-0 lg:hidden">
              <BrandLockup variant="bar" href={homeHref} />
            </div>

            <div className="hidden md:ms-auto md:flex">
              <LanguageSwitcher />
            </div>

            {userName ? (
              <div className="ms-auto flex shrink-0 items-center gap-2 sm:gap-3 md:ms-0 [&_button]:h-11 [&_button]:min-w-11 md:[&_button]:h-10">
                {topBar}
                <Link
                  href="/account"
                  title={t("myAccount")}
                  aria-label={t("myAccount")}
                  className="shrink-0 rounded-full ring-2 ring-white outline-none focus-visible:ring-ring"
                  data-testid="topbar-avatar"
                >
                  <UserAvatar userId={me?.id ?? ""} name={userName} photoFile={me?.photoFile} />
                </Link>
                {/* The full "Signed in as {name}" is always there for screen readers; sighted users see the name alone, wider than before, with the full name on hover. */}
                <span className="sr-only">{t("signedInAs", { name: userName })}</span>
                <span aria-hidden="true" title={userName} className="hidden lg:block lg:max-w-56 lg:truncate lg:text-sm lg:font-medium">
                  {userName}
                </span>
                <SignOutButton />
              </div>
            ) : null}

            {/* Phone only (row 2). Last in the page order, so the keyboard reaches it after Sign out, as it is drawn. */}
            <div className="flex w-full justify-end md:hidden">
              <LanguageSwitcher />
            </div>
          </header>

          <main id="main" className="min-w-0 flex-1 px-4 pb-28 pt-2 sm:px-6 md:pb-12 lg:px-8">
            <div className="mx-auto w-full max-w-6xl space-y-6">{children}</div>
          </main>
        </div>
      </div>
    </div>
  );
}

/** The title block at the top of a page in this frame: one <h1>, an optional lead sentence, and optional extra content. */
export function PortalPageHeader({
  title,
  description,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="student-rise space-y-2 pb-2">
      <h1 className="text-2xl font-semibold text-balance [overflow-wrap:anywhere] sm:text-3xl">{title}</h1>
      {description ? <p className="max-w-2xl text-muted-foreground">{description}</p> : null}
      {children}
    </header>
  );
}
