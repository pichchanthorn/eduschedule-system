import "server-only";
import { auth } from "@/server/auth";
import { createGuardedAuthHandler } from "@/server/rate-limit/auth-guard";
import { getRateLimitRuntime } from "@/server/rate-limit/runtime";

/** Better Auth's HTTP handler, wrapped with the attempt limits. Used by app/api/auth/[...all]/route.ts. */
export const handleAuthRequest = createGuardedAuthHandler({
  handler: (request) => auth.handler(request),
  ...getRateLimitRuntime(),
  getUserId: async (headers) => (await auth.api.getSession({ headers }))?.user.id ?? null,
  isProduction: process.env.NODE_ENV === "production",
});
