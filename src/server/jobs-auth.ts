import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Whether a request to the scheduler endpoint carries the right secret ("Authorization: Bearer <secret>"). Both sides are
 * hashed first so the comparison takes the same time whatever the input, and a missing secret never matches anything.
 */
export function isAuthorizedJobRequest(authorizationHeader: string | null, secret: string | undefined): boolean {
  if (!secret) return false;
  const given = authorizationHeader ?? "";
  const sha = (text: string) => createHash("sha256").update(text).digest();
  return timingSafeEqual(sha(given), sha(`Bearer ${secret}`));
}
