import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { Link } from "@/i18n/navigation";
import { AdminNav } from "./admin-nav";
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

/**
 * The frame of every admin page: a white and soft-blue theme (scoped to `.admin-theme`, so no other area is restyled),
 * the grouped menu (sidebar, icon rail or bottom tab bar), a slim top bar with the language switcher, the admin's
 * initials and Sign out, and the one <main> landmark with the skip link that points at it. It only draws the frame:
 * every admin page still checks the sign-in and the ADMIN role itself, and so does the admin layout.
 */
export async function AdminShell({ userName, children }: { userName: string; children: ReactNode }) {
  const t = await getTranslations("common");
  const tn = await getTranslations("adminNav");

  return (
    <div className="admin-theme min-h-dvh bg-background text-foreground">
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-card px-3 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        {t("skipToContent")}
      </a>

      <div className="mx-auto flex min-h-dvh w-full max-w-[1600px]">
        {/* The brand sits in the sidebar from 1024px up; below that it moves to the top bar. */}
        <AdminNav brand={<BrandLockup variant="sidebar" href="/admin" />} />

        <div className="flex min-w-0 flex-1 flex-col">
          {/* Phone: two rows (brand and account, then the language switcher). From 768px: one slim row. The language
              switcher is rendered twice and CSS shows one, so the keyboard order matches the drawing order in both. */}
          <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border bg-card px-4 py-2.5 md:flex-nowrap md:px-6 lg:px-8">
            <div className="min-w-0 lg:hidden">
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
                className="grid size-10 shrink-0 place-items-center rounded-full bg-accent text-sm font-semibold text-accent-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span aria-hidden="true">{initialsOf(userName)}</span>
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
