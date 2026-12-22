import { NextResponse, type NextRequest } from "next/server";
import createIntlMiddleware from "next-intl/middleware";
import { getSessionCookie } from "better-auth/cookies";
import { routing } from "@/i18n/routing";

const handleI18n = createIntlMiddleware(routing);

// Pages that need a signed-in user. This is only an optimistic redirect:
// every protected page and action re-checks the session on the server.
const PROTECTED_PREFIXES = ["/account", "/change-password", "/admin", "/sections", "/registrations", "/timetable", "/notifications", "/teaching"];

export default function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const [, maybeLocale, ...rest] = pathname.split("/");
  const locale = routing.locales.find((l) => l === maybeLocale);

  if (locale) {
    const path = "/" + rest.join("/");
    const isProtected = PROTECTED_PREFIXES.some((p) => path === p || path.startsWith(p + "/"));
    if (isProtected && !getSessionCookie(request)) {
      return NextResponse.redirect(new URL(`/${locale}/login`, request.url));
    }
  }

  return handleI18n(request);
}

export const config = {
  matcher: "/((?!api|trpc|_next|_vercel|.*\\..*).*)",
};
