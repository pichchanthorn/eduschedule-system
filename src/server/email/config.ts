// The rules for the email settings. Pure (no environment, no framework), so every rule is tested on its own. A message
// here NEVER contains a value from the environment: only the name of the setting and what is wrong with it, because a
// message ends up in logs and error pages and a value could be a secret.

export const EMAIL_PROVIDERS = ["none", "resend"] as const;
export type EmailProviderName = (typeof EMAIL_PROVIDERS)[number];

export interface EmailSender {
  /** The display name, if the setting has one: `EduSchedule <no-reply@example.org>` has "EduSchedule". */
  name: string | null;
  address: string;
}

const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;
// A pragmatic address check: one "@", a local part without spaces or specials, and a domain of dotted labels. It exists to
// catch a typo in the settings, not to decide what a mail server accepts.
const ADDRESS = /^[^\s@<>()[\]\\,;:"]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

/** Reads the sender setting: `no-reply@example.org` or `Display Name <no-reply@example.org>`. Null when it is neither. */
export function parseEmailSender(value: string): EmailSender | null {
  const text = value.trim();
  if (text === "" || text.length > 320 || CONTROL_CHARACTERS.test(text)) return null;
  const named = text.match(/^([^<>"\\]*?)\s*<([^<>\s]+)>$/);
  const address = named ? named[2]! : text;
  const name = named ? named[1]!.trim() : "";
  if (address.length > 254 || !ADDRESS.test(address)) return null;
  if (name.length > 100) return null;
  return { name: name === "" ? null : name, address };
}

/** Whether a stored recipient could be sent to: one plain address, nothing that could add a header or a second recipient. */
export function isDeliverableRecipient(value: string): boolean {
  return value.length <= 254 && !CONTROL_CHARACTERS.test(value) && ADDRESS.test(value);
}

export type EmailSettingName = "EMAIL_PROVIDER" | "EMAIL_FROM" | "RESEND_API_KEY" | "SUPPORT_CONTACT";

export interface EmailConfigProblem {
  setting: EmailSettingName;
  message: string;
}

export interface EmailConfigInput {
  /** The validated EMAIL_PROVIDER, or undefined when it is not set. */
  provider: EmailProviderName | undefined;
  from: string | undefined;
  apiKey: string | undefined;
  supportContact: string | undefined;
  /** NODE_ENV is "production". */
  production: boolean;
  /** `next build` is running: the deployment's own settings are checked when the server starts, not while it is built. */
  building: boolean;
}

export const SUPPORT_CONTACT_MIN = 3;
export const SUPPORT_CONTACT_MAX = 300;

/** Everything wrong with the email settings, in plain words. An empty list means the settings can be used. */
export function validateEmailConfig(input: EmailConfigInput): EmailConfigProblem[] {
  const problems: EmailConfigProblem[] = [];
  const add = (setting: EmailSettingName, message: string) => problems.push({ setting, message });

  // Production must choose on purpose: "none" is allowed, but never by forgetting the setting.
  if (input.provider === undefined && input.production && !input.building) {
    add("EMAIL_PROVIDER", 'must be set in production: use "resend" to send email, or "none" to run without email on purpose');
  }

  if (input.provider === "resend") {
    if (input.from === undefined) add("EMAIL_FROM", 'is required when EMAIL_PROVIDER is "resend" (for example: EduSchedule <no-reply@your-domain.example>)');
    else if (parseEmailSender(input.from) === null) add("EMAIL_FROM", "must be an address like no-reply@your-domain.example or Display Name <no-reply@your-domain.example>");

    if (input.apiKey === undefined) add("RESEND_API_KEY", 'is required when EMAIL_PROVIDER is "resend"');
    else if (!/^\S{16,512}$/.test(input.apiKey)) add("RESEND_API_KEY", "does not look like an API key (it must not contain spaces or line breaks)");

    if (input.supportContact === undefined) add("SUPPORT_CONTACT", 'is required when EMAIL_PROVIDER is "resend": the emails tell the student whom to contact');
  }

  // Whenever it is set, it is printed in an email: keep it to one plain line.
  if (input.supportContact !== undefined) {
    if (input.supportContact.length < SUPPORT_CONTACT_MIN || input.supportContact.length > SUPPORT_CONTACT_MAX || CONTROL_CHARACTERS.test(input.supportContact)) {
      add("SUPPORT_CONTACT", `must be one line of ${SUPPORT_CONTACT_MIN} to ${SUPPORT_CONTACT_MAX} characters (an address, a phone number or an office)`);
    }
  }
  return problems;
}
