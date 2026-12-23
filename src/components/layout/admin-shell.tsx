import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { UserAvatar } from "@/components/user-avatar";
import { getCurrentUser } from "@/server/session";
import { AdminNav } from "./admin-nav";
import { AdminTabBar } from "./admin-tab-bar";
import { BrandLockup } from "./brand-lockup";
import { Breadcrumbs } from "./breadcrumbs";
import { ProfileMenu } from "./profile-menu";

/**
 * The frame of every admin page: the same glass page as the other areas, the grouped menu (sidebar, icon
 * rail or bottom tab bar), a slim top bar with the breadcrumbs and the profile menu (their own page, the language, Sign out), and
 * the one <main> landmark with the skip link that points at it. It only draws the frame:
 * every admin page still checks the sign-in and the ADMIN role itself, and so does the admin layout.
 */
export async function AdminShell({ userName, children }: { userName: string; children: ReactNode }) {
  const t = await getTranslations("common");
  // Read fresh (and once per request), so a photo changed a moment ago shows here at once.
  const me = await getCurrentUser();

  return (
    <div className="student-theme admin-theme min-h-dvh overflow-x-clip bg-background text-foreground">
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

        <div className="flex min-w-0 flex-1 flex-col">
          {/* One row at every width, as in PortalShell. */}
          <header className="glass-bar sticky top-0 z-30 flex items-center gap-1.5 border-b px-4 py-2.5 sm:gap-3 md:top-2 md:mx-3 md:mt-2 md:rounded-full md:border md:px-5">
            <div className="min-w-0 flex-1 lg:hidden">
              <BrandLockup variant="bar" href="/admin" />
            </div>
            <Breadcrumbs area="admin" placement="bar" />
            <ProfileMenu name={userName} email={me?.email} profileHref="/account" avatar={<UserAvatar userId={me?.id ?? ""} name={userName} photoFile={me?.photoFile} />} />
          </header>

          <main id="main" className="min-w-0 flex-1 px-4 pt-5 pb-[calc(9rem+env(safe-area-inset-bottom))] sm:px-6 md:pt-7 md:pb-12 lg:px-8">
            <div className="mx-auto w-full max-w-6xl space-y-6">
              <Breadcrumbs area="admin" placement="page" />
              {children}
            </div>
          </main>
        </div>
      </div>
    </div>
  );
}
