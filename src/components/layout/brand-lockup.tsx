import { CalendarDays } from "lucide-react";
import Image from "next/image";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";

// The two sizes of the lockup. "sidebar" is the desktop menu column (224px of room); "bar" is the top bar, where
// the small EduSchedule icon is left out on a phone so the logo and the wordmark fit beside the avatar and Sign out.
const VARIANTS = {
  sidebar: { link: "gap-3", logo: "h-11", divider: "h-8", tile: "grid", wordmark: "text-lg" },
  bar: { link: "gap-2 sm:gap-3", logo: "h-9 sm:h-11", divider: "h-7 sm:h-8", tile: "hidden sm:grid", wordmark: "text-base sm:text-lg" },
} as const;

/**
 * The two identities side by side: the Build Bright University logo (the university) and the EduSchedule icon and
 * wordmark (the system). The logo never replaces the wordmark. It is sized by height with an automatic width, so
 * its proportions cannot change; width and height here only describe the file's shape. It links to the student's
 * overview by default, which is where the existing brand link already went; the admin shell passes /admin.
 */
export async function BrandLockup({ variant, href = "/account" }: { variant: keyof typeof VARIANTS; href?: string }) {
  const t = await getTranslations("common");
  const v = VARIANTS[variant];

  return (
    <Link
      href={href}
      className={`flex min-w-0 items-center rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring ${v.link}`}
    >
      <Image src="/brand/bbu-logo.png" alt={t("bbuLogoAlt")} width={148} height={200} className={`w-auto shrink-0 ${v.logo}`} />
      <span aria-hidden="true" className={`w-px shrink-0 bg-border ${v.divider}`} />
      <span className="flex min-w-0 items-center gap-2">
        <span aria-hidden="true" className={`size-9 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground shadow-sm ${v.tile}`}>
          <CalendarDays className="size-5" />
        </span>
        <span className={`font-semibold ${v.wordmark}`}>{t("appName")}</span>
      </span>
    </Link>
  );
}
