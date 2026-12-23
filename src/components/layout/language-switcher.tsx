"use client";

import { Globe } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { usePathname, useRouter } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { cn } from "@/lib/utils";

const LABELS: Record<string, string> = { km: "ខ្មែរ", en: "English" };
/** What fits in the phone's small button. */
const SHORT_LABELS: Record<string, string> = { km: "ខ្មែរ", en: "EN" };

const BAR = "min-[390px]:px-3 md:inline-flex md:h-auto md:min-h-9 md:min-w-0 md:border-0 md:px-3";
const BAR_CURRENT = "hidden bg-card text-foreground shadow-sm";
const BAR_OTHER =
  "inline-flex h-11 min-w-11 border border-border-strong bg-card px-2 text-foreground hover:bg-secondary md:bg-transparent md:text-muted-foreground md:hover:bg-transparent md:hover:text-foreground";

/**
 * Switches the page between Khmer and English. From 768px it shows both, with the current one marked. On a phone it is one small
 * button that names the language it switches to, so that it fits in the same row as the logo. `full` shows both at every width, for
 * the profile menu.
 */
export function LanguageSwitcher({ full = false }: { full?: boolean }) {
  const t = useTranslations("common");
  const locale = useLocale();
  const pathname = usePathname();
  const router = useRouter();

  return (
    <div role="group" aria-label={t("language")} className={cn("inline-flex shrink-0 rounded-full", full ? "bg-secondary p-1" : "md:bg-secondary md:p-1")}>
      {routing.locales.map((l) => {
        const current = l === locale;
        return (
          <button
            key={l}
            type="button"
            lang={l}
            aria-label={LABELS[l] ?? l}
            aria-pressed={current}
            onClick={() => router.replace(pathname, { locale: l })}
            className={cn(
              "items-center justify-center gap-1.5 rounded-full text-sm font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
              full ? cn("inline-flex min-h-10 px-3", current ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground") : cn(BAR, current ? BAR_CURRENT : BAR_OTHER),
            )}
          >
            {full ? (
              (LABELS[l] ?? l)
            ) : (
              <>
                <Globe aria-hidden="true" className="hidden size-4 min-[390px]:block md:hidden" />
                <span className="md:hidden">{SHORT_LABELS[l] ?? l}</span>
                <span className="hidden md:inline">{LABELS[l] ?? l}</span>
              </>
            )}
          </button>
        );
      })}
    </div>
  );
}
