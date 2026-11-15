import "server-only";
import { getEnv } from "@/lib/env";

// How an email leaves the system. A small provider abstraction, so the delivery logic does not depend on any one
// service and tests can pass a fake. A provider NEVER pretends: when nothing can be sent it returns a failure, and the
// caller records it as a failure. Errors are short codes only: never a response body, an address or a key.

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
  /** Lets a provider that supports it ignore a repeat of the same send. */
  idempotencyKey: string;
}

export type SendResult = { ok: true } | { ok: false; error: string };

export interface EmailProvider {
  readonly name: string;
  send(message: EmailMessage): Promise<SendResult>;
}

/** The default: nothing is configured, so nothing is sent, and every attempt honestly fails. */
export const noEmailProvider: EmailProvider = {
  name: "none",
  async send() {
    return { ok: false, error: "EMAIL_NOT_CONFIGURED" };
  },
};

const RESEND_URL = "https://api.resend.com/emails";
const SEND_TIMEOUT_MS = 10_000;

export function createResendProvider(config: { apiKey: string; from: string }, fetchImpl: typeof fetch = fetch): EmailProvider {
  return {
    name: "resend",
    async send(message) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), SEND_TIMEOUT_MS);
      try {
        const response = await fetchImpl(RESEND_URL, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${config.apiKey}`,
            "Content-Type": "application/json",
            "Idempotency-Key": message.idempotencyKey,
          },
          body: JSON.stringify({ from: config.from, to: [message.to], subject: message.subject, text: message.text, html: message.html }),
          signal: controller.signal,
        });
        if (response.ok) return { ok: true };
        // Only the status number is kept: the response body may echo the address or other details.
        return { ok: false, error: `HTTP_${response.status}` };
      } catch (error) {
        return { ok: false, error: error instanceof Error && error.name === "AbortError" ? "TIMEOUT" : "NETWORK" };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

/** The provider chosen by the environment. A "resend" setting that is incomplete behaves as "none", never as a guess. */
export function getEmailProvider(): EmailProvider {
  const env = getEnv();
  if (env.EMAIL_PROVIDER === "resend" && env.RESEND_API_KEY && env.EMAIL_FROM) {
    return createResendProvider({ apiKey: env.RESEND_API_KEY, from: env.EMAIL_FROM });
  }
  return noEmailProvider;
}

/** The contact text for the suspension email. */
export function supportContact(): string {
  return getEnv().SUPPORT_CONTACT ?? "the EduSchedule administration office / ការិយាល័យរដ្ឋបាល EduSchedule";
}
