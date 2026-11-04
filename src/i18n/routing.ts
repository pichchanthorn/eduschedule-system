import { defineRouting } from "next-intl/routing";

export const routing = defineRouting({
  locales: ["km", "en"],
  // Owner decision: Khmer is the default for ALL visitors, whatever their browser language.
  // English stays available through the language switcher (/en/...).
  defaultLocale: "km",
  localePrefix: "always",
  localeDetection: false,
});

export type Locale = (typeof routing.locales)[number];
