import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { countMyUnread } from "@/features/notifications/center";
import { NotificationBell } from "@/features/notifications/components/notification-bell";
import { StudentNav, type StudentNavItem } from "@/features/registration/components/student-nav";
import { getCurrentUser } from "@/server/session";
import { BrandLockup } from "./brand-lockup";
import { LanguageSwitcher } from "./language-switcher";
import { SignOutButton } from "./sign-out-button";

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** The first letter of the first and last word of a name ("Sok Dara" -> "SD"). Whole characters, so Khmer marks stay attached. */
function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const firstLetter = (word: string | undefined) => (word ? [...graphemes.segment(word)][0]?.segment ?? "" : "");
  const letters = words.length > 1 ? firstLetter(words[0]) + firstLetter(words[words.length - 1]) : firstLetter(words[0]);
  return letters.toLocaleUpperCase() || "?";
}

interface StudentShellProps {
  /** Which menu item is the current page ("notifications" is the bell, which is not a menu item). */
  current: StudentNavItem | "notifications";
  /** The signed-in student's name. Omitted by loading screens, which do not know it yet (the avatar and Sign out are then left out). */
  userName?: string | undefined;
  children: ReactNode;
}

/**
 * The frame of every student page: soft-blue background, the menu (sidebar, icon rail or bottom tab bar), a top
 * bar with the language switcher, the student's initials and Sign out, and the <main> landmark. Its theme is
 * scoped to `.student-theme`, so it cannot restyle the admin, login or change-password pages. It restyles
 * only; sign-in checks stay in each page.
 */
export async function StudentShell({ current, userName, children }: StudentShellProps) {
  const t = await getTranslations("common");

  // The bell's number. A failure here must never break the page, so it reads as zero.
  let unread = 0;
  if (userName) {
    try {
      const me = await getCurrentUser();
      if (me && me.role === "STUDENT") unread = await countMyUnread(me.id);
    } catch {
      unread = 0;
    }
  }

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
        <StudentNav current={current === "notifications" ? undefined : current} brand={<BrandLockup variant="sidebar" />} />

        <div className="flex min-w-0 flex-1 flex-col">
          {/* Phone (under 768px): two rows, not sticky (the tab bar already keeps the menu in reach).
              Row 1: the brand lockup, then the avatar and Sign out. Row 2: the language switcher, on the right.
              Tablet and desktop: one row. The brand lockup shows here only below 1024px; from there the sidebar carries it.
              The language switcher is rendered twice, once per layout, and CSS shows only one (the other is display:none,
              so it is neither focusable nor read out). That is what lets the keyboard order match the drawing order in both:
              phone: lockup, Sign out, language (row 2); tablet and desktop: lockup, language, Sign out. */}
          <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border bg-white/80 px-4 py-3 backdrop-blur md:flex-nowrap md:border-b-0 md:bg-transparent md:px-6 md:py-4 md:backdrop-blur-none lg:px-8">
            <div className="min-w-0 lg:hidden">
              <BrandLockup variant="bar" />
            </div>

            <div className="hidden md:ms-auto md:flex">
              <LanguageSwitcher />
            </div>

            {userName ? (
              <div className="ms-auto flex shrink-0 items-center gap-2 sm:gap-3 md:ms-0 [&_button]:h-11 [&_button]:min-w-11 md:[&_button]:h-10">
                <NotificationBell unread={unread} current={current === "notifications"} />
                <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-full bg-accent text-sm font-semibold text-accent-foreground ring-2 ring-white">
                  {initialsOf(userName)}
                </span>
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

/** The title block at the top of a student page: one <h1>, an optional lead sentence, and optional extra content. */
export function StudentPageHeader({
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
