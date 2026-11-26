import "server-only";
import { getEnv, type Env } from "@/lib/env";

// Whether this server can send email, as a fact the rest of the system can read (the admin screens show it, and the
// start-up report logs it). Email that is switched off is never a surprise: it is a stated state with a stated reason.

export interface EmailStatus {
  /** True only when a real provider is configured. */
  sends: boolean;
  provider: "resend" | "none";
  /** For "none": true when EMAIL_PROVIDER=none was set on purpose, false when it was simply left unset (development only). */
  intentional: boolean;
  /** Why email is off, as a code for screens; null when email is on. */
  issue: "DISABLED_ON_PURPOSE" | "NOT_SET" | null;
  /** One plain sentence for logs. Screens write their own text (in Khmer and English) from `issue`. */
  message: string;
}

/** Pure: the status for a set of validated settings. */
export function emailStatusOf(env: Pick<Env, "EMAIL_PROVIDER">): EmailStatus {
  if (env.EMAIL_PROVIDER === "resend") {
    return { sends: true, provider: "resend", intentional: true, issue: null, message: "Email is on: security emails are sent through Resend." };
  }
  const consequence =
    "Security emails (the suspension notice and the password-reset notice) are recorded as FAILED and are NOT delivered. Set EMAIL_PROVIDER=resend, with EMAIL_FROM, RESEND_API_KEY and SUPPORT_CONTACT, to send them.";
  if (env.EMAIL_PROVIDER === "none") {
    return { sends: false, provider: "none", intentional: true, issue: "DISABLED_ON_PURPOSE", message: `Email is OFF on purpose (EMAIL_PROVIDER=none). ${consequence}` };
  }
  return { sends: false, provider: "none", intentional: false, issue: "NOT_SET", message: `Email is OFF because EMAIL_PROVIDER is not set. ${consequence}` };
}

/** The status of this server. Throws when the settings are invalid (they are checked when read). */
export function getEmailStatus(): EmailStatus {
  return emailStatusOf(getEnv());
}
