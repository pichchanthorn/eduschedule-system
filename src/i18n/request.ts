import { hasLocale } from "next-intl";
import { getRequestConfig } from "next-intl/server";
import { keepKhmerWordsIn } from "./khmer-words";
import { routing } from "./routing";

/** The Khmer texts with their long words kept whole, worked out once for the server's life. */
let khmer: Promise<typeof import("../../messages/km.json")> | undefined;

export default getRequestConfig(async ({ requestLocale }) => {
  const requested = await requestLocale;
  const locale = hasLocale(routing.locales, requested) ? requested : routing.defaultLocale;
  return {
    locale,
    messages: locale === "km" ? await (khmer ??= import("../../messages/km.json").then((file) => keepKhmerWordsIn(file.default))) : (await import(`../../messages/${locale}.json`)).default,
  };
});
