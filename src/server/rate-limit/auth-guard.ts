import { guardedAttempt, type Bucket, type Outcome } from "./attempts";
import { getClientIp, type ProxyTrust } from "./client-ip";
import { bucketKey } from "./keys";
import type { RateLimitPolicy } from "./policy";
import type { RateLimitStore } from "./store";

export interface AuthGuardDeps {
  /** Better Auth's own request handler. */
  handler: (request: Request) => Promise<Response>;
  store: RateLimitStore;
  trust: ProxyTrust;
  policy: RateLimitPolicy;
  /** Keys the bucket hashes (so emails and IPs are never stored). */
  secret: string;
  /** Signed-in user id for a request, or null. Used only for the change-password bucket. */
  getUserId: (headers: Headers) => Promise<string | null>;
  basePath?: string;
  isProduction?: boolean;
  warn?: (message: string) => void;
}

const MAX_BODY_CHARS = 10_000;
const MAX_EMAIL_LENGTH = 254;

type GuardedRoute = "sign-in" | "sign-up" | "change-password";

/** Normalizes the path defensively (case, repeated or trailing slashes) so a path trick cannot dodge the match. */
function routeOf(url: string, basePath: string): GuardedRoute | null {
  const path = new URL(url).pathname.toLowerCase().replace(/\/{2,}/g, "/").replace(/\/+$/, "");
  const base = basePath.toLowerCase();
  if (path === `${base}/sign-in/email`) return "sign-in";
  if (path === `${base}/sign-up/email`) return "sign-up";
  if (path === `${base}/change-password`) return "change-password";
  return null;
}

async function readEmail(request: Request): Promise<string | null> {
  try {
    const text = await request.clone().text();
    if (text.length > MAX_BODY_CHARS) return null;
    const email: unknown = (JSON.parse(text) as { email?: unknown } | null)?.email;
    if (typeof email !== "string") return null;
    const normalized = email.trim().toLowerCase();
    return normalized && normalized.length <= MAX_EMAIL_LENGTH ? normalized : null;
  } catch {
    return null;
  }
}

async function errorCodeOf(response: Response): Promise<string | null> {
  try {
    const body = (await response.clone().json()) as { code?: unknown } | null;
    return typeof body?.code === "string" ? body.code : null;
  } catch {
    return null;
  }
}

export function tooManyRequests(retryAfterSeconds: number): Response {
  return new Response(
    JSON.stringify({ code: "TOO_MANY_REQUESTS", message: "Too many attempts. Please try again later." }),
    {
      status: 429,
      headers: {
        "content-type": "application/json",
        "retry-after": String(retryAfterSeconds),
        "cache-control": "no-store",
      },
    },
  );
}

/**
 * Wraps Better Auth's handler with attempt limits for the three endpoints that can be guessed against:
 * sign-in, sign-up and change-password. Everything else passes through untouched.
 */
export function createGuardedAuthHandler(deps: AuthGuardDeps): (request: Request) => Promise<Response> {
  const basePath = deps.basePath ?? "/api/auth";
  const warn = deps.warn ?? ((m: string) => console.warn(m));
  let warned = false;

  const key = (kind: string, value: string) => bucketKey(deps.secret, kind, value);

  return async function handle(request: Request): Promise<Response> {
    if (request.method !== "POST") return deps.handler(request);
    const route = routeOf(request.url, basePath);
    if (!route) return deps.handler(request);

    const ip = getClientIp(request.headers, deps.trust);
    if (!ip && deps.trust.mode === "none" && deps.isProduction && !warned) {
      warned = true;
      warn(
        "Rate limiting: no trusted client IP source is configured (TRUSTED_PROXY_HEADER / TRUSTED_PROXY_HOPS), " +
          "so per-IP limits are off and sign-ups share one bucket. Per-account limits still apply.",
      );
    }

    const buckets: Bucket[] = [];
    let classify: (r: { value: Response } | { error: unknown }) => Outcome | Promise<Outcome>;

    if (route === "sign-in") {
      const email = await readEmail(request);
      if (email) {
        buckets.push({ key: key("si-acct", email), ...deps.policy.signInAccount, onSuccess: "reset" });
      }
      if (ip) buckets.push({ key: key("si-ip", ip), ...deps.policy.signInIp, onSuccess: "refund" });
      classify = (r) => {
        if ("error" in r) return "neutral";
        if (r.value.status >= 200 && r.value.status < 300) return "success";
        return r.value.status === 401 ? "failure" : "neutral"; // 400/429/5xx are not password guesses
      };
    } else if (route === "sign-up") {
      buckets.push(
        ip
          ? { key: key("su-ip", ip), ...deps.policy.signUpIp, onSuccess: "keep" }
          : { key: key("su-unknown", "all"), ...deps.policy.signUpUnknownIp, onSuccess: "keep" },
      );
      classify = (r) => {
        if ("error" in r) return "neutral";
        if (r.value.status >= 500) return "neutral";
        return r.value.status < 300 ? "success" : "failure"; // every real attempt counts, "keep" holds successes too
      };
    } else {
      const userId = await deps.getUserId(request.headers);
      if (!userId) return deps.handler(request); // not signed in: Better Auth answers 401
      buckets.push({ key: key("cp-user", userId), ...deps.policy.changePasswordUser, onSuccess: "reset" });
      classify = async (r) => {
        if ("error" in r) return "neutral";
        if (r.value.status >= 200 && r.value.status < 300) return "success";
        return (await errorCodeOf(r.value)) === "INVALID_PASSWORD" ? "failure" : "neutral";
      };
    }

    const result = await guardedAttempt(deps.store, buckets, () => deps.handler(request), classify);
    return result.blocked ? tooManyRequests(result.retryAfterSeconds) : result.value;
  };
}
