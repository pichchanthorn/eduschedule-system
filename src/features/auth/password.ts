import { randomInt } from "node:crypto";

// Unambiguous characters only (no 0/O, 1/l/I) so an admin can read the password out safely.
const LOWER = "abcdefghijkmnopqrstuvwxyz";
const UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const DIGITS = "23456789";
const SYMBOLS = "-_.!#";
const ALL = LOWER + UPPER + DIGITS + SYMBOLS;

export const TEMP_PASSWORD_LENGTH = 16;

function pick(chars: string): string {
  return chars.charAt(randomInt(chars.length));
}

/**
 * One-time temporary password for an admin-provisioned account.
 * Uses a cryptographically secure RNG, guarantees one character from each class,
 * and is never stored or logged. It must be changed at first sign-in.
 */
export function generateTemporaryPassword(length: number = TEMP_PASSWORD_LENGTH): string {
  if (length < 12) throw new Error("Temporary password must be at least 12 characters");
  const chars = [pick(LOWER), pick(UPPER), pick(DIGITS), pick(SYMBOLS)];
  while (chars.length < length) chars.push(pick(ALL));
  // Fisher-Yates shuffle with the secure RNG.
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j]!, chars[i]!];
  }
  return chars.join("");
}
