import "server-only";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { nextCookies } from "better-auth/next-js";
import { getEnv } from "@/lib/env";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "@/features/auth/schemas";
import { parseProxyTrust } from "@/server/rate-limit/client-ip";
import { prisma } from "@/server/db";

const env = getEnv();
const isProduction = process.env.NODE_ENV === "production";
const proxyTrust = parseProxyTrust({ header: env.TRUSTED_PROXY_HEADER, hops: env.TRUSTED_PROXY_HOPS });

/**
 * Authentication: Better Auth with email + password.
 *
 * Security notes
 * - Passwords are hashed by Better Auth (scrypt via node:crypto, per-password salt).
 *   Plaintext is never stored or logged.
 * - Every custom account field has `input: false`, so a client can NEVER set its own
 *   role, student type, BBU student ID, verification time or password-change flag.
 * - Public sign-up therefore always produces an EXTERNAL learner (defaults below).
 *   BBU student accounts are created only by `provisionBbuStudent` (admin only).
 * - Rate limiting is NOT Better Auth's built-in limiter (in-memory, IP-only, trusts a client-supplied
 *   x-forwarded-for). It is src/server/rate-limit/*, wired in src/server/auth-route.ts: shared PostgreSQL
 *   counters, per-account limits that header spoofing cannot bypass, and a client IP only when trusted.
 */
export const auth = betterAuth({
  appName: "EduSchedule",
  baseURL: env.BETTER_AUTH_URL,
  secret: env.BETTER_AUTH_SECRET,
  database: prismaAdapter(prisma, { provider: "postgresql" }),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: MIN_PASSWORD_LENGTH,
    maxPasswordLength: MAX_PASSWORD_LENGTH,
    autoSignIn: true,
    // No email service exists yet, so external learners are NOT email-verified.
    requireEmailVerification: false,
  },
  user: {
    additionalFields: {
      role: { type: "string", required: false, defaultValue: "STUDENT", input: false },
      studentType: { type: "string", required: false, defaultValue: "EXTERNAL", input: false },
      bbuStudentId: { type: "string", required: false, input: false },
      bbuVerifiedAt: { type: "date", required: false, input: false },
      mustChangePassword: { type: "boolean", required: false, defaultValue: false, input: false },
    },
  },
  session: {
    expiresIn: 60 * 60 * 24 * 7,
    updateAge: 60 * 60 * 24,
  },
  advanced: {
    useSecureCookies: isProduction,
    defaultCookieAttributes: { httpOnly: true, sameSite: "lax" },
    // Record a session IP only when it comes from a header we were told to trust; otherwise record none
    // (an untrusted value would be misleading and attacker-controlled).
    ipAddress:
      proxyTrust.mode === "header"
        ? { ipAddressHeaders: [proxyTrust.header] }
        : { disableIpTracking: true },
  },
  rateLimit: { enabled: false },
  // nextCookies must be the last plugin: it lets server actions set auth cookies.
  plugins: [nextCookies()],
});

export type Auth = typeof auth;
