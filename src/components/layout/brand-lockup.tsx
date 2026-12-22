import Image from "next/image";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";

// "sidebar" is the desktop menu column (224px of room); "bar" is the top bar, beside the avatar and Sign out;
// "page" is the header of the pages without a menu (sign-in, not found).
const VARIANTS = {
  sidebar: { logo: "h-12", name: "text-lg", university: "text-xs" },
  bar: { logo: "h-10 sm:h-11", name: "text-base sm:text-lg", university: "text-[0.6875rem] sm:text-xs" },
  page: { logo: "h-11 sm:h-12", name: "text-lg sm:text-xl", university: "text-xs sm:text-sm" },
} as const;

/**
 * Whose system this is, as one block: the Build Bright University crest, the system's name, and the university's name
 * under it in the visitor's language. The crest is the only logo, and it has no alt text because the university's name
 * is written beside it. It is sized by height with an automatic width, so its proportions cannot change.
 */
export async function BrandLockup({ variant, href = "/account" }: { variant: keyof typeof VARIANTS; href?: string }) {
  const t = await getTranslations("common");
  const v = VARIANTS[variant];

  return (
    <Link href={href} className="flex min-w-0 items-center gap-2.5 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring sm:gap-3" data-testid="brand">
      <Image src="/brand/bbu-logo.png" alt="" width={148} height={200} priority={variant === "page"} className={`w-auto shrink-0 ${v.logo}`} />
      <span className="min-w-0">
        <span className={`block leading-tight font-semibold ${v.name}`}>{t("appName")}</span>{" "}
        {/* On the narrowest phones the name takes two lines rather than being cut off. */}
        <span className={`block leading-snug text-muted-foreground ${v.university}`}>{t("universityName")}</span>
      </span>
    </Link>
  );
}
