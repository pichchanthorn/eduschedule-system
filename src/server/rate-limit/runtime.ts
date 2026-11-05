import "server-only";
import { getEnv } from "@/lib/env";
import { prisma } from "@/server/db";
import { parseProxyTrust, type ProxyTrust } from "./client-ip";
import { PostgresRateLimitStore } from "./postgres-store";
import { RATE_LIMIT_POLICY, type RateLimitPolicy } from "./policy";
import type { RateLimitStore } from "./store";

export interface RateLimitRuntime {
  store: RateLimitStore;
  secret: string;
  trust: ProxyTrust;
  policy: RateLimitPolicy;
}

let cached: RateLimitRuntime | undefined;

/** The production wiring: shared PostgreSQL counters, the documented policy, and the configured proxy trust. */
export function getRateLimitRuntime(): RateLimitRuntime {
  if (cached) return cached;
  const env = getEnv();
  cached = {
    store: new PostgresRateLimitStore(prisma),
    secret: env.BETTER_AUTH_SECRET,
    trust: parseProxyTrust({ header: env.TRUSTED_PROXY_HEADER, hops: env.TRUSTED_PROXY_HOPS }),
    policy: RATE_LIMIT_POLICY,
  };
  return cached;
}
