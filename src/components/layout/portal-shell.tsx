import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { UserAvatar } from "@/components/user-avatar";
import { getCurrentUser } from "@/server/session";
import { BrandLockup } from "./brand-lockup";
import type { BreadcrumbArea } from "./breadcrumb-trail";
import { Breadcrumbs } from "./breadcrumbs";
import { ProfileMenu } from "./profile-menu";

interface PortalShellProps {
  /** Whose pages these are, for the breadcrumbs. */
  area: BreadcrumbArea;
  /** The menu of this area. */
  nav: ReactNode;
  /** Where the logo in the top bar leads (the menu has its own logo on a wide screen). */
  homeHref: string;
  /** Shown in the top bar before the avatar (the students' bell). */
  topBar?: ReactNode;
  /** Where the profile menu's first link leads. */
  profileHref?: string;
  /** The signed-in person's name. Omitted by loading screens, which do not know it yet (the profile menu is then left out). */
  userName?: string | undefined;
  children: ReactNode;
}

/**
 * The frame of every page that is not an administrator's (student-shell.tsx and teaching-shell.tsx fill it in): the softly
 * coloured page, the menu (sidebar, icon rail or bottom tab bar), a top bar with the breadcrumbs and the profile
 * menu (their own page, the language, Sign out), and the <main> landmark. It only draws the frame; sign-in checks stay in each page.
 */
export async function PortalShell({ area, nav, homeHref, profileHref = "/account", topBar, userName, children }: PortalShellProps) {
  const t = await getTranslations("common");

  // The signed-in user, read fresh (and once per request), so a photo changed a moment ago shows here at once. A failure here must
  // never break the page: the initials show instead.
  const me = userName ? await getCurrentUser().catch(() => null) : null;

  return (
    <div className="student-theme min-h-dvh overflow-x-clip bg-background text-foreground">
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-card px-3 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        {t("skipToContent")}
      </a>

      <div className="mx-auto flex min-h-dvh w-full max-w-[1440px]">
        {/* The brand sits in the sidebar from 1024px up; below that it moves to the top bar (see the header). */}
        {nav}

        <div className="flex min-w-0 flex-1 flex-col">
          {/* One row at every width: the brand lockup (below 1024px; from there the sidebar carries it, and the breadcrumbs take
              its place), then the bell and the profile menu. It stays at the top, as a pane of glass the page scrolls under. */}
          <header className="glass-bar sticky top-0 z-30 flex items-center gap-1 border-b px-3 py-3 min-[390px]:gap-1.5 min-[390px]:px-4 sm:gap-3 md:top-2 md:mx-3 md:mt-2 md:rounded-full md:border md:px-5">
            <div className="min-w-0 flex-1 lg:hidden">
              <BrandLockup variant="bar" href={homeHref} />
            </div>

            <Breadcrumbs area={area} placement="bar" />

            {userName ? (
              <div className="flex shrink-0 items-center gap-1 min-[390px]:gap-1.5 sm:gap-3">
                {topBar}
                <ProfileMenu name={userName} email={me?.email} profileHref={profileHref} avatar={<UserAvatar userId={me?.id ?? ""} name={userName} photoFile={me?.photoFile} />} />
              </div>
            ) : null}
          </header>

          <main id="main" className="min-w-0 flex-1 px-4 pb-[calc(9rem+env(safe-area-inset-bottom))] pt-5 sm:px-6 md:pt-7 md:pb-12 lg:px-8">
            <div className="mx-auto w-full max-w-6xl space-y-6">
              <Breadcrumbs area={area} placement="page" />
              {children}
            </div>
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
