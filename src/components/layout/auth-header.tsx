import { BrandLockup } from "./brand-lockup";
import { LanguageSwitcher } from "./language-switcher";

/** The header of the pages without a menu (sign-in, not found): whose system this is, and the language switcher. */
export function AuthHeader() {
  return (
    <header className="border-b border-border bg-card">
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <BrandLockup variant="page" href="/" />
        <LanguageSwitcher />
      </div>
    </header>
  );
}
