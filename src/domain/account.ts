/**
 * Account-type rules. Pure TypeScript: no database, no framework, no email handling.
 */

export type Role = "ADMIN" | "STUDENT" | "INSTRUCTOR";
export type StudentType = "BBU" | "EXTERNAL";
export type AccountKind = "ADMIN" | "INSTRUCTOR" | "BBU_STUDENT" | "EXTERNAL_LEARNER";

export interface AccountFacts {
  role: Role;
  studentType: StudentType | null;
  /** Set only when an authorized admin has verified (provisioned) the BBU student. */
  bbuVerifiedAt: Date | null;
  /** Set when the learner proved a BBU school address with a code sent to it (see domain/bbu-email.ts). */
  bbuEmailVerifiedAt?: Date | null;
}

const isMoment = (value: Date | null | undefined) => value instanceof Date && !Number.isNaN(value.getTime());

export function getAccountKind(account: Pick<AccountFacts, "role" | "studentType">): AccountKind {
  if (account.role !== "STUDENT") return account.role;
  return account.studentType === "BBU" ? "BBU_STUDENT" : "EXTERNAL_LEARNER";
}

/**
 * Whether the account may receive the BBU student discount.
 *
 * Eligible ONLY when the account is a BBU student that an admin has verified, or a learner who proved a BBU school
 * address with a code sent to it. The address itself is deliberately not an input: one that merely looks like
 * a BBU address never qualifies. (This returns eligibility only; it calculates no price.)
 */
export function isBbuDiscountEligible(account: AccountFacts): boolean {
  if (account.role !== "STUDENT") return false;
  return (account.studentType === "BBU" && isMoment(account.bbuVerifiedAt)) || isMoment(account.bbuEmailVerifiedAt);
}

/**
 * Where a signed-in user lands right after signing in, and when they open the site's front door:
 *  - a user who still has a temporary password must change it first (whoever they are);
 *  - an administrator goes to the admin dashboard;
 *  - an instructor goes to the classes they teach;
 *  - a student goes to their account page.
 * This only chooses the landing page. /account stays reachable for everyone as their personal account page.
 */
export function homePathFor(user: { role: Role; mustChangePassword: boolean }): "/change-password" | "/admin" | "/teaching" | "/account" {
  if (user.mustChangePassword) return "/change-password";
  if (user.role === "ADMIN") return "/admin";
  return user.role === "INSTRUCTOR" ? "/teaching" : "/account";
}
