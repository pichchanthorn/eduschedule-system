/**
 * Proving that a learner studies at BBU with a code sent to their school email: the rules. Pure TypeScript: no database, no
 * framework, no email. An address on its own proves nothing; only the code that was sent to it does.
 */

export const BBU_CODE_LENGTH = 6;
export const BBU_CODE_MINUTES = 10;
/** Wrong codes allowed before a new code is needed. */
export const BBU_CODE_MAX_ATTEMPTS = 5;
export const BBU_RESEND_SECONDS = 60;
/** Codes one account may ask for, and codes one school address may receive, in an hour. */
export const BBU_CODES_PER_HOUR = 5;
export const BBU_EMAIL_MAX = 254;

/** The domain of BBU's student addresses in Phnom Penh. Used when BBU_EMAIL_DOMAINS names no other list. */
export const DEFAULT_BBU_EMAIL_DOMAINS = "pp.bbu.edu.kh";

const DOMAIN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

/** Reads the setting: domains separated by commas or spaces, with or without a leading "@". Null when one of them is not a domain. */
export function parseEmailDomains(value: string): string[] | null {
  const domains = value
    .toLowerCase()
    .split(/[\s,]+/)
    .filter((part) => part !== "")
    .map((part) => part.replace(/^@/, ""));
  return domains.every((domain) => domain.length <= 253 && DOMAIN.test(domain)) ? [...new Set(domains)] : null;
}

/**
 * Whether the address is at one of the domains, exactly: "a@mail.school.example" and "a@school.example.evil.example" are not at
 * "school.example". An address with a "+" part is refused, because one mailbox could then prove any number of accounts.
 */
export function isSchoolEmail(email: string, domains: readonly string[]): boolean {
  const at = email.lastIndexOf("@");
  if (at < 1 || email.slice(0, at).includes("+")) return false;
  return domains.includes(email.slice(at + 1).toLowerCase());
}

/** The six digits of a typed code, or null. Spaces are ignored and Khmer digits count as digits. */
export function readCode(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 40) return null;
  const digits = value.replace(/[\s-]/g, "").replace(/[\u17e0-\u17e9]/g, (digit) => String(digit.charCodeAt(0) - 0x17e0));
  return new RegExp(`^[0-9]{${BBU_CODE_LENGTH}}$`).test(digits) ? digits : null;
}
