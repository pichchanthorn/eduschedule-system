import "server-only";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { nextCookies } from "better-auth/next-js";
import { getEnv } from "@/lib/env";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "@/features/auth/schemas";
import { prisma } from "@/server/db";

const env = getEnv();
const isProduction = process.env.NODE_ENV === "production";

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
 * - Rate limiting is Better Auth's built-in limiter. It is active in production builds.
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
  },
  rateLimit: {
    window: 60,
    max: 100,
    customRules: {
      "/sign-in/email": { window: 60, max: 5 },
      "/sign-up/email": { window: 60, max: 5 },
      "/change-password": { window: 60, max: 5 },
    },
  },
  // nextCookies must be the last plugin: it lets server actions set auth cookies.
  plugins: [nextCookies()],
});

export type Auth = typeof auth;
