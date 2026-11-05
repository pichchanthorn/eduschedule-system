/**
 * Rate-limit policy. One place, documented, easy to tune.
 *
 * What is counted: FAILED attempts. Each attempt is counted before it runs (so parallel guesses cannot
 * race past a check), then handed back when it succeeds. That is what keeps shared campus Wi-Fi usable:
 * hundreds of students signing in correctly from one IP use no budget at all.
 */
export interface BucketPolicy {
  max: number;
  windowSeconds: number;
}

export interface RateLimitPolicy {
  /** Wrong-password guesses against ONE account (by email). Strict: it cannot be bypassed by spoofing headers. */
  signInAccount: BucketPolicy;
  /** Failures from ONE trusted client IP. Generous on purpose: many students can share a campus NAT. */
  signInIp: BucketPolicy;
  /** Sign-up attempts per trusted client IP (counted whether or not they succeed). */
  signUpIp: BucketPolicy;
  /** Sign-up attempts when the client IP is unknown: one shared bucket, so keep it roomy. */
  signUpUnknownIp: BucketPolicy;
  /** Wrong "current password" attempts while changing a password, per signed-in user. */
  changePasswordUser: BucketPolicy;
}

export const RATE_LIMIT_POLICY: RateLimitPolicy = {
  signInAccount: { max: 10, windowSeconds: 15 * 60 },
  signInIp: { max: 200, windowSeconds: 10 * 60 },
  signUpIp: { max: 20, windowSeconds: 60 * 60 },
  signUpUnknownIp: { max: 100, windowSeconds: 60 * 60 },
  changePasswordUser: { max: 5, windowSeconds: 15 * 60 },
};
