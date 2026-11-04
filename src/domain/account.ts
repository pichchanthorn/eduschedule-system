/**
 * Account-type rules. Pure TypeScript: no database, no framework, no email handling.
 */

export type Role = "ADMIN" | "STUDENT";
export type StudentType = "BBU" | "EXTERNAL";
export type AccountKind = "ADMIN" | "BBU_STUDENT" | "EXTERNAL_LEARNER";

export interface AccountFacts {
  role: Role;
  studentType: StudentType | null;
  /** Set only when an authorized admin has verified (provisioned) the BBU student. */
  bbuVerifiedAt: Date | null;
}

export function getAccountKind(account: Pick<AccountFacts, "role" | "studentType">): AccountKind {
  if (account.role === "ADMIN") return "ADMIN";
  return account.studentType === "BBU" ? "BBU_STUDENT" : "EXTERNAL_LEARNER";
}

/**
 * Whether the account may receive the BBU student discount.
 *
 * Eligible ONLY when the account is a BBU student that an admin has verified.
 * The email address is deliberately not an input: an address that merely looks like
 * a BBU address never qualifies. (This returns eligibility only; it calculates no price.)
 */
export function isBbuDiscountEligible(account: AccountFacts): boolean {
  return (
    account.role === "STUDENT" &&
    account.studentType === "BBU" &&
    account.bbuVerifiedAt instanceof Date &&
    !Number.isNaN(account.bbuVerifiedAt.getTime())
  );
}
