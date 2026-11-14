import { CalendarDays } from "lucide-react";
import Image from "next/image";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { LanguageSwitcher } from "./language-switcher";

/**
 * The header of the sign-in page: the university's identity (the BBU logo) beside the system's own name
 * (EduSchedule), and the language switcher. Both identities stay visible: the logo does not replace the wordmark.
 *
 * The logo is the 443 x 600 transparent PNG, shown by height with an automatic width so its proportions can never
 * change. On a phone the small EduSchedule icon is left out (the wordmark stays) so the logo, the wordmark and
 * the language switcher fit on one row down to 320px.
 */
export async function AuthHeader() {
  const t = await getTranslations("common");

  return (
    <header className="border-b border-border bg-white/80 backdrop-blur">
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <Link
          href="/"
          className="flex min-w-0 items-center gap-3 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {/* Width and height only describe the file's shape (the browser reserves space before it loads); CSS sets the real height. */}
          <Image src="/brand/bbu-logo.png" alt={t("bbuLogoAlt")} width={148} height={200} priority className="h-10 w-auto shrink-0 sm:h-12" />
          <span aria-hidden="true" className="h-8 w-px shrink-0 bg-border" />
          <span className="flex min-w-0 items-center gap-2">
            <span aria-hidden="true" className="hidden size-9 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground shadow-sm sm:grid">
              <CalendarDays className="size-5" />
            </span>
            <span className="text-lg font-semibold sm:text-xl">{t("appName")}</span>
          </span>
        </Link>
        <LanguageSwitcher />
      </div>
    </header>
  );
}
