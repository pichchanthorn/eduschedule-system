import "server-only";
import { getEnv } from "@/lib/env";
import { getEmailStatus } from "@/server/email/status";

export type SchoolEmailFeature =
  | { on: true; domains: readonly string[] }
  /** SWITCHED_OFF: nobody turned it on. NO_EMAIL: a production server that cannot send the code. */
  | { on: false; reason: "SWITCHED_OFF" | "NO_EMAIL" };

/**
 * Whether learners can verify a school email on this server. While it is off, nothing of it is shown and its table is never read, so a
 * site that has not set it up (or has not run its migration) behaves exactly as before.
 */
export function schoolEmailFeature(): SchoolEmailFeature {
  const env = getEnv();
  if (env.BBU_EMAIL_VERIFICATION !== "on") return { on: false, reason: "SWITCHED_OFF" };
  if (process.env.NODE_ENV === "production" && !getEmailStatus().sends) return { on: false, reason: "NO_EMAIL" };
  return { on: true, domains: env.BBU_EMAIL_DOMAINS };
}
