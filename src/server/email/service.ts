import "server-only";
import { getEnv } from "@/lib/env";
import { isDeliverableRecipient } from "./config";
import { safeErrorCode } from "./errors";
import { parseEmailPayload } from "./payloads";
import { getEmailProvider, type EmailProvider, type SendResult } from "./provider";
import { getEmailStatus } from "./status";
import { renderEmail, schoolEmailCode } from "./templates";

// The one place an email is made and sent: check the recipient, read the typed payload, write the words, hand the message to
// the provider, and turn whatever happened into a SAFE result. Nothing that leaves this function can hold an address, a key,
// a provider's answer or a stack trace: only a short code. Retrying, recording and who may do it are the delivery engine's job.

/** Printed in the emails when no contact is configured (only possible with email switched off, so it is never really sent). */
export const DEFAULT_SUPPORT_CONTACT = "the EduSchedule administration office / ការិយាល័យរដ្ឋបាល EduSchedule";

export function supportContactText(): string {
  return getEnv().SUPPORT_CONTACT ?? DEFAULT_SUPPORT_CONTACT;
}

export interface SendEmailInput {
  to: string;
  /** The stored payload, as read from the database: it is checked here, so a damaged or unknown one is refused. */
  payload: unknown;
  /** The same key for the same attempt, so a provider that supports it never sends one attempt twice. */
  idempotencyKey: string;
  /** Tests pass a fake. Production leaves this out and gets the provider the settings choose. */
  provider?: EmailProvider;
  supportContact?: string;
}

export async function sendEmail(input: SendEmailInput): Promise<SendResult> {
  try {
    if (!isDeliverableRecipient(input.to)) return { ok: false, error: "INVALID_RECIPIENT" };

    let rendered;
    try {
      rendered = renderEmail(parseEmailPayload(input.payload), { supportContact: input.supportContact ?? supportContactText() });
    } catch {
      return { ok: false, error: "INVALID_PAYLOAD" };
    }

    const provider = input.provider ?? getEmailProvider();
    const result = await provider.send({ to: input.to, subject: rendered.subject, text: rendered.text, html: rendered.html, idempotencyKey: input.idempotencyKey });
    return result.ok ? { ok: true } : { ok: false, error: safeErrorCode(result.error) };
  } catch {
    // A provider that throws, or settings that cannot be read: never an exception to the caller, never its message.
    return { ok: false, error: "ERROR" };
  }
}

/**
 * Sends the code that proves a school address, straight away: unlike the stored emails it is never queued or retried, because the code
 * must not be written down anywhere. On a developer's machine without email the code is printed in the server's log instead; in
 * production nothing is printed and the send honestly fails.
 */
export async function sendSchoolEmailCode(input: {
  to: string;
  code: string;
  minutes: number;
  idempotencyKey: string;
  provider?: EmailProvider | undefined;
}): Promise<SendResult> {
  try {
    if (!isDeliverableRecipient(input.to)) return { ok: false, error: "INVALID_RECIPIENT" };
    if (!input.provider && !getEmailStatus().sends && process.env.NODE_ENV === "development") {
      console.info(`[email] DEVELOPMENT ONLY, not sent: the code for ${input.to} is ${input.code}`);
      return { ok: true };
    }
    const { subject, text, html } = schoolEmailCode({ code: input.code, minutes: input.minutes }, { supportContact: supportContactText() });
    const result = await (input.provider ?? getEmailProvider()).send({ to: input.to, subject, text, html, idempotencyKey: input.idempotencyKey });
    return result.ok ? { ok: true } : { ok: false, error: safeErrorCode(result.error) };
  } catch {
    return { ok: false, error: "ERROR" };
  }
}
