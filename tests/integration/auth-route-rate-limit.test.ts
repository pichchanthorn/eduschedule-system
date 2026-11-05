import { describe, expect, it } from "vitest";
import { POST, GET } from "@/app/api/auth/[...all]/route";
import { auth } from "@/server/auth";
import { createAdminAccount } from "@/features/auth/bootstrap";
import { prisma } from "@/server/db";
import { createGuardedAuthHandler } from "@/server/rate-limit/auth-guard";
import { RATE_LIMIT_POLICY, type RateLimitPolicy } from "@/server/rate-limit/policy";
import { PostgresRateLimitStore } from "@/server/rate-limit/postgres-store";
import type { ProxyTrust } from "@/server/rate-limit/client-ip";
import { randomPassword, routeRequest, TEST_PASSWORD_A } from "../support/auth-http";

const WRONG = () => randomPassword();
const status = async (res: Response) => res.status;

async function makeUser(email: string, password = TEST_PASSWORD_A) {
  return createAdminAccount({ name: "Test User", email, password, mustChangePassword: false });
}

/** The real guard, real Better Auth, real shared store, with a policy/trust chosen by the test. */
function realGuard(policy: RateLimitPolicy, trust: ProxyTrust) {
  return createGuardedAuthHandler({
    handler: (r) => auth.handler(r),
    store: new PostgresRateLimitStore(prisma, { cleanupProbability: 0 }),
    trust,
    policy,
    secret: process.env.BETTER_AUTH_SECRET!,
    getUserId: async (headers) => (await auth.api.getSession({ headers }))?.user.id ?? null,
  });
}

describe("the real /api/auth route (default wiring: no trusted proxy configured)", () => {
  it("still serves normal requests: sign-up, sign-in, get-session", async () => {
    const up = await POST(routeRequest("/sign-up/email", { name: "Ok Person", email: "ok@example.com", password: TEST_PASSWORD_A }));
    expect(up.status).toBe(200);
    const inn = await POST(routeRequest("/sign-in/email", { email: "ok@example.com", password: TEST_PASSWORD_A }));
    expect(inn.status).toBe(200);
    const cookie = (inn.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
    const session = await GET(new Request("http://localhost:3000/api/auth/get-session", { headers: { cookie } }));
    expect(session.status).toBe(200);
    expect(((await session.json()) as { user?: { email?: string } } | null)?.user?.email).toBe("ok@example.com");
  });

  it("SPOOFING DOES NOT HELP: rotating x-forwarded-for / x-real-ip still hits the per-account limit", async () => {
    await makeUser("victim@example.com");
    const codes: number[] = [];
    for (let i = 1; i <= 13; i++) {
      const res = await POST(
        routeRequest("/sign-in/email", { email: "victim@example.com", password: WRONG() }, { "x-forwarded-for": `198.51.100.${i}`, "x-real-ip": `198.51.100.${i}` }),
      );
      codes.push(res.status);
    }
    expect(codes).toEqual([...Array(10).fill(401), 429, 429, 429]);
  });

  it("while locked, even the CORRECT password is refused (and the owner is not locked out forever)", async () => {
    await makeUser("locked@example.com");
    for (let i = 0; i < 10; i++) await POST(routeRequest("/sign-in/email", { email: "locked@example.com", password: WRONG() }));
    const res = await POST(routeRequest("/sign-in/email", { email: "locked@example.com", password: TEST_PASSWORD_A }));
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(Number(res.headers.get("retry-after"))).toBeLessThanOrEqual(900);
    expect(await res.json()).toMatchObject({ code: "TOO_MANY_REQUESTS" });
  });

  it("is ATOMIC end to end: 40 parallel guesses at one account let exactly 10 reach the password check", async () => {
    await makeUser("parallel@example.com");
    const results = await Promise.all(
      Array.from({ length: 40 }, () => POST(routeRequest("/sign-in/email", { email: "parallel@example.com", password: WRONG() })).then(status)),
    );
    expect(results.filter((s) => s === 401)).toHaveLength(10);
    expect(results.filter((s) => s === 429)).toHaveLength(30);
  });

  it("a success clears the account's failures", async () => {
    await makeUser("clears@example.com");
    for (let i = 0; i < 6; i++) await POST(routeRequest("/sign-in/email", { email: "clears@example.com", password: WRONG() }));
    expect((await POST(routeRequest("/sign-in/email", { email: "clears@example.com", password: TEST_PASSWORD_A }))).status).toBe(200);
    for (let i = 0; i < 10; i++) {
      expect((await POST(routeRequest("/sign-in/email", { email: "clears@example.com", password: WRONG() }))).status).toBe(401);
    }
    expect((await POST(routeRequest("/sign-in/email", { email: "clears@example.com", password: WRONG() }))).status).toBe(429);
  });

  it("limits an unknown email exactly like a real one, so lockout reveals nothing", async () => {
    await makeUser("exists@example.com");
    const real: number[] = [];
    const ghost: number[] = [];
    for (let i = 0; i < 12; i++) {
      real.push((await POST(routeRequest("/sign-in/email", { email: "exists@example.com", password: WRONG() }))).status);
      ghost.push((await POST(routeRequest("/sign-in/email", { email: "ghost@example.com", password: WRONG() }))).status);
    }
    expect(real).toEqual(ghost);
  });

  it("stores no email address or IP address in the rate-limit table", async () => {
    await POST(routeRequest("/sign-in/email", { email: "someone.private@example.com", password: WRONG() }, { "x-forwarded-for": "203.0.113.99" }));
    const rows = await prisma.verification.findMany({ where: { identifier: "rate-limit" } });
    expect(rows.length).toBeGreaterThan(0);
    const dump = JSON.stringify(rows);
    expect(dump).not.toContain("someone.private");
    expect(dump).not.toContain("203.0.113.99");
    for (const r of rows) expect(r.id).toMatch(/^rl:[a-z-]+:[0-9a-f]{64}$/);
  });

  it("with no trusted IP source, sign-ups share ONE bucket (client headers are ignored)", async () => {
    const codes: number[] = [];
    for (let i = 0; i < 3; i++) {
      codes.push((await POST(routeRequest("/sign-up/email", { name: "n", email: `su${i}@example.com`, password: TEST_PASSWORD_A }, { "x-forwarded-for": `9.9.9.${i}` }))).status);
    }
    expect(codes).toEqual([200, 200, 200]); // well under the shared 100/hour; proves the bucket is shared, not per-header
    const bucket = await prisma.verification.findMany({ where: { identifier: "rate-limit", id: { startsWith: "rl:su-unknown:" } } });
    expect(bucket).toHaveLength(1);
    expect(bucket[0]?.value).toBe("3");
  });
});

describe("the real guard with a trusted client IP", () => {
  const tinyPolicy: RateLimitPolicy = {
    ...RATE_LIMIT_POLICY,
    signInIp: { max: 4, windowSeconds: 600 },
    signUpIp: { max: 1, windowSeconds: 3600 },
  };
  const trust: ProxyTrust = { mode: "header", header: "x-real-ip" };

  it("CAMPUS WI-FI: 12 students signing in correctly from one IP are never limited (limit is only 4 failures)", async () => {
    const handle = realGuard(tinyPolicy, trust);
    for (let i = 0; i < 12; i++) await makeUser(`student${i}@example.com`);
    for (let i = 0; i < 12; i++) {
      const res = await handle(routeRequest("/sign-in/email", { email: `student${i}@example.com`, password: TEST_PASSWORD_A }, { "x-real-ip": "203.0.113.7" }));
      expect(res.status).toBe(200);
    }
    // A couple of typos afterwards are still ordinary 401s, because the successes handed their counts back.
    for (let i = 0; i < 3; i++) {
      expect((await handle(routeRequest("/sign-in/email", { email: `student${i}@example.com`, password: WRONG() }, { "x-real-ip": "203.0.113.7" }))).status).toBe(401);
    }
  });

  it("but real abuse from that IP IS stopped: password spraying across many accounts", async () => {
    const handle = realGuard(tinyPolicy, trust);
    const codes: number[] = [];
    for (let i = 0; i < 7; i++) {
      codes.push((await handle(routeRequest("/sign-in/email", { email: `spray${i}@example.com`, password: WRONG() }, { "x-real-ip": "203.0.113.50" }))).status);
    }
    expect(codes).toEqual([401, 401, 401, 401, 429, 429, 429]);
    // A different IP is unaffected.
    expect((await handle(routeRequest("/sign-in/email", { email: "spray0@example.com", password: WRONG() }, { "x-real-ip": "203.0.113.51" }))).status).toBe(401);
  });

  it("hops mode: the client-controlled left of x-forwarded-for cannot dodge the IP bucket", async () => {
    const handle = realGuard(tinyPolicy, { mode: "hops", hops: 1 });
    const codes: number[] = [];
    for (let i = 0; i < 6; i++) {
      codes.push((await handle(routeRequest("/sign-in/email", { email: `h${i}@example.com`, password: WRONG() }, { "x-forwarded-for": `1.1.1.${i}, 203.0.113.60` }))).status);
    }
    expect(codes).toEqual([401, 401, 401, 401, 429, 429]);
  });

  it("a blocked sign-up creates no account", async () => {
    const handle = realGuard(tinyPolicy, trust);
    const first = await handle(routeRequest("/sign-up/email", { name: "A", email: "first@example.com", password: TEST_PASSWORD_A }, { "x-real-ip": "203.0.113.70" }));
    const second = await handle(routeRequest("/sign-up/email", { name: "B", email: "second@example.com", password: TEST_PASSWORD_A }, { "x-real-ip": "203.0.113.70" }));
    expect([first.status, second.status]).toEqual([200, 429]);
    expect(await prisma.user.findUnique({ where: { email: "second@example.com" } })).toBeNull();
  });

  it("recovers by itself when the window ends", async () => {
    const quick: RateLimitPolicy = { ...tinyPolicy, signInAccount: { max: 2, windowSeconds: 2 } };
    const handle = realGuard(quick, trust);
    await makeUser("recover@example.com");
    for (let i = 0; i < 2; i++) await handle(routeRequest("/sign-in/email", { email: "recover@example.com", password: WRONG() }, { "x-real-ip": "203.0.113.80" }));
    expect((await handle(routeRequest("/sign-in/email", { email: "recover@example.com", password: TEST_PASSWORD_A }, { "x-real-ip": "203.0.113.80" }))).status).toBe(429);
    await new Promise((r) => setTimeout(r, 2300));
    expect((await handle(routeRequest("/sign-in/email", { email: "recover@example.com", password: TEST_PASSWORD_A }, { "x-real-ip": "203.0.113.80" }))).status).toBe(200);
  });
});
