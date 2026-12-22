import Image from "next/image";
import { getTranslations } from "next-intl/server";
import { Fragment } from "react";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

// "sidebar" is the desktop menu column (224px of room); "bar" is the top bar, beside the avatar and Sign out;
// "page" is the header of the pages without a menu (sign-in, not found).
const VARIANTS = {
  sidebar: { logo: "h-12", name: "text-lg", university: "text-xs" },
  bar: { logo: "h-10 sm:h-11", name: "text-sm min-[390px]:text-base sm:text-lg", university: "text-[0.6875rem] sm:text-xs" },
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
    <Link href={href} className="flex min-w-0 items-center gap-2 rounded-xl min-[390px]:gap-2.5 outline-none focus-visible:ring-2 focus-visible:ring-ring sm:gap-3" data-testid="brand">
      <Image src="/brand/bbu-logo.png" alt="" width={148} height={200} priority={variant === "page"} className={`w-auto shrink-0 ${v.logo}`} />
      {/* The narrowest phones (under 360px) have room for the crest only; the names are still read out. */}
      <span className={cn("min-w-0", variant === "bar" && "max-[359px]:sr-only")}>
        <span className={`block leading-tight font-semibold ${v.name}`}>{t("appName")}</span>{" "}
        {/* On a narrow phone the name takes two lines rather than being cut off. It breaks only at a space: a browser may
            otherwise break a Khmer name inside a word. */}
        <span className={`block leading-snug text-muted-foreground ${v.university}`}>
          {t("universityName")
            .split(" ")
            .map((word, i) => (
              <Fragment key={i}>
                {i > 0 ? " " : null}
                <span className="whitespace-nowrap">{word}</span>
              </Fragment>
            ))}
        </span>
      </span>
    </Link>
  );
}
