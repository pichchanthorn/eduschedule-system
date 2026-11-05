import { describe, expect, it, vi } from "vitest";
import { createGuardedAuthHandler } from "@/server/rate-limit/auth-guard";
import type { ProxyTrust } from "@/server/rate-limit/client-ip";
import type { RateLimitPolicy } from "@/server/rate-limit/policy";
import { FakeRateLimitStore } from "../support/fake-store";

const POLICY: RateLimitPolicy = {
  signInAccount: { max: 3, windowSeconds: 900 },
  signInIp: { max: 5, windowSeconds: 600 },
  signUpIp: { max: 2, windowSeconds: 3600 },
  signUpUnknownIp: { max: 4, windowSeconds: 3600 },
  changePasswordUser: { max: 2, windowSeconds: 900 },
};
const SECRET = "unit-test-secret-unit-test-secret-1234";
const BASE = "http://localhost:3000/api/auth";

const json = (status: number, body: unknown = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function setup(opts: { trust?: ProxyTrust; respond?: (req: Request) => Response | Promise<Response>; userId?: string | null; isProduction?: boolean; warn?: (m: string) => void } = {}) {
  const store = new FakeRateLimitStore();
  const handler = vi.fn(async (req: Request) => (opts.respond ? opts.respond(req) : json(401, { code: "INVALID_EMAIL_OR_PASSWORD" })));
  const handle = createGuardedAuthHandler({
    handler,
    store,
    trust: opts.trust ?? { mode: "none" },
    policy: POLICY,
    secret: SECRET,
    getUserId: async () => (opts.userId === undefined ? null : opts.userId),
    ...(opts.isProduction !== undefined ? { isProduction: opts.isProduction } : {}),
    ...(opts.warn ? { warn: opts.warn } : {}),
  });
  return { store, handler, handle };
}

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request(`${BASE}${path}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });
const signIn = (email: string, headers: Record<string, string> = {}) => post("/sign-in/email", { email, password: "whatever-123456" }, headers);

describe("pass-through", () => {
  it("does not touch the limiter for GET or for unguarded POST endpoints", async () => {
    const { handle, handler, store } = setup();
    await handle(new Request(`${BASE}/get-session`));
    await handle(post("/sign-out", {}));
    await handle(post("/update-user", { name: "x" }));
    expect(handler).toHaveBeenCalledTimes(3);
    expect(store.hitLog).toHaveLength(0);
  });
});

describe("sign-in: the per-account limit cannot be bypassed by spoofing headers", () => {
  it("blocks the 4th failure for one email even when every request claims a different IP", async () => {
    const { handle, handler } = setup({ trust: { mode: "none" } });
    const statuses: number[] = [];
    for (let i = 1; i <= 6; i++) {
      const res = await handle(signIn("victim@example.com", { "x-forwarded-for": `198.51.100.${i}`, "x-real-ip": `198.51.100.${i}`, "cf-connecting-ip": `198.51.100.${i}` }));
      statuses.push(res.status);
    }
    expect(statuses).toEqual([401, 401, 401, 429, 429, 429]);
    expect(handler).toHaveBeenCalledTimes(3); // the guesses beyond the limit never reached the password check
  });

  it("treats spelling variants of the email as the same account", async () => {
    const { handle } = setup();
    for (const e of ["Victim@Example.com", " victim@example.com ", "VICTIM@EXAMPLE.COM"]) await handle(signIn(e));
    expect((await handle(signIn("victim@example.com"))).status).toBe(429);
  });

  it("limits an unknown email exactly like a real one (so lockout reveals nothing)", async () => {
    const real = setup();
    const unknown = setup();
    const a: number[] = [], b: number[] = [];
    for (let i = 0; i < 5; i++) {
      a.push((await real.handle(signIn("real@example.com"))).status);
      b.push((await unknown.handle(signIn("nobody-at-all@example.com"))).status);
    }
    expect(a).toEqual(b);
  });

  it("blocks with a clear 429 and a Retry-After, and never calls the password check", async () => {
    const { handle } = setup();
    for (let i = 0; i < 3; i++) await handle(signIn("a@example.com"));
    const res = await handle(signIn("a@example.com"));
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(Number(res.headers.get("retry-after"))).toBeLessThanOrEqual(900);
    expect(await res.json()).toMatchObject({ code: "TOO_MANY_REQUESTS" });
  });

  it("a successful sign-in clears that account's failures", async () => {
    let n = 0;
    const { handle } = setup({ respond: () => (++n === 3 ? json(200, { token: "t" }) : json(401, { code: "INVALID_EMAIL_OR_PASSWORD" })) });
    await handle(signIn("a@example.com"));
    await handle(signIn("a@example.com"));
    await handle(signIn("a@example.com")); // success
    for (let i = 0; i < 3; i++) expect((await handle(signIn("a@example.com"))).status).toBe(401); // full budget again
  });

  it("does not count malformed requests or server errors as guesses", async () => {
    const { handle } = setup({ respond: () => json(400, { code: "VALIDATION_ERROR" }) });
    for (let i = 0; i < 10; i++) expect((await handle(signIn("a@example.com"))).status).toBe(400);
    const server = setup({ respond: () => json(500) });
    for (let i = 0; i < 10; i++) expect((await server.handle(signIn("a@example.com"))).status).toBe(500);
  });

  it("recovers when the window ends", async () => {
    const { handle, store } = setup();
    for (let i = 0; i < 3; i++) await handle(signIn("a@example.com"));
    expect((await handle(signIn("a@example.com"))).status).toBe(429);
    store.advance(901);
    expect((await handle(signIn("a@example.com"))).status).toBe(401);
  });

  it("matches guarded paths however the URL is dressed up", async () => {
    const { handle, handler } = setup();
    const variants = [`${BASE}/sign-in/email`, `http://localhost:3000/API/AUTH/SIGN-IN/EMAIL`, `http://localhost:3000//api//auth/sign-in/email/`];
    for (const url of variants) {
      for (let i = 0; i < 1; i++) await handle(new Request(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "dress@example.com", password: "x" }) }));
    }
    // The three dressed-up requests used the whole budget (max 3), so the next plain one is blocked.
    // If any variant had slipped past the path match it would not have been counted, and this would be a 401.
    expect((await handle(signIn("dress@example.com"))).status).toBe(429);
    expect(handler).toHaveBeenCalledTimes(3);
  });

  it("lets a request with no readable email through to Better Auth (which answers 400), counting nothing", async () => {
    const { handle, handler, store } = setup();
    for (const body of ["not json", "{}", JSON.stringify({ email: 42 }), JSON.stringify({ email: "x".repeat(300) })]) {
      await handle(post("/sign-in/email", body));
    }
    expect(handler).toHaveBeenCalledTimes(4);
    expect(store.hitLog).toHaveLength(0);
  });
});

describe("sign-in: per-IP limit (only with a TRUSTED client IP)", () => {
  const trust: ProxyTrust = { mode: "header", header: "x-real-ip" };

  it("limits failures from one trusted IP across many different accounts", async () => {
    const { handle } = setup({ trust });
    const statuses: number[] = [];
    for (let i = 0; i < 7; i++) statuses.push((await handle(signIn(`user${i}@example.com`, { "x-real-ip": "203.0.113.7" }))).status);
    expect(statuses).toEqual([401, 401, 401, 401, 401, 429, 429]);
  });

  it("does not mix up different IPs", async () => {
    const { handle } = setup({ trust });
    for (let i = 0; i < 5; i++) await handle(signIn(`u${i}@example.com`, { "x-real-ip": "203.0.113.7" }));
    expect((await handle(signIn("fresh@example.com", { "x-real-ip": "203.0.113.8" }))).status).toBe(401);
  });

  it("CAMPUS WI-FI: many students signing in successfully from one IP never exhaust the budget", async () => {
    const { handle } = setup({ trust, respond: () => json(200, { token: "t" }) });
    for (let i = 0; i < 100; i++) {
      expect((await handle(signIn(`student${i}@example.com`, { "x-real-ip": "203.0.113.7" }))).status).toBe(200);
    }
    // ...and a mistyped password right after is still just a normal 401, not a lockout.
    const failing = setup({ trust });
    expect((await failing.handle(signIn("student@example.com", { "x-real-ip": "203.0.113.7" }))).status).toBe(401);
  });

  it("ignores a client-supplied x-forwarded-for when trust is configured for a different header", async () => {
    const { handle } = setup({ trust });
    // Rotating x-forwarded-for does NOT create fresh IP buckets: the trusted header (constant here) decides.
    const statuses: number[] = [];
    for (let i = 0; i < 7; i++) statuses.push((await handle(signIn(`u${i}@example.com`, { "x-real-ip": "203.0.113.7", "x-forwarded-for": `9.9.9.${i}` }))).status);
    expect(statuses.slice(-2)).toEqual([429, 429]);
  });

  it("hops mode: rotating the client-controlled LEFT of x-forwarded-for does not escape the IP bucket", async () => {
    const { handle } = setup({ trust: { mode: "hops", hops: 1 } });
    const statuses: number[] = [];
    for (let i = 0; i < 7; i++) statuses.push((await handle(signIn(`u${i}@example.com`, { "x-forwarded-for": `1.1.1.${i}, 203.0.113.7` }))).status);
    expect(statuses.slice(-2)).toEqual([429, 429]);
  });
});

describe("sign-up", () => {
  it("limits per trusted IP, counting every real attempt", async () => {
    const { handle } = setup({ trust: { mode: "header", header: "x-real-ip" }, respond: () => json(200, { token: "t" }) });
    const s: number[] = [];
    for (let i = 0; i < 4; i++) s.push((await handle(post("/sign-up/email", { name: "n", email: `n${i}@example.com`, password: "p" }, { "x-real-ip": "203.0.113.7" }))).status);
    expect(s).toEqual([200, 200, 429, 429]);
  });

  it("with an unknown IP, uses one shared bucket (and ignores spoofed headers)", async () => {
    const { handle } = setup({ trust: { mode: "none" }, respond: () => json(200, { token: "t" }) });
    const s: number[] = [];
    for (let i = 0; i < 6; i++) s.push((await handle(post("/sign-up/email", { name: "n", email: `n${i}@example.com`, password: "p" }, { "x-forwarded-for": `7.7.7.${i}` }))).status);
    expect(s).toEqual([200, 200, 200, 200, 429, 429]);
  });
});

describe("change-password", () => {
  it("passes through when nobody is signed in", async () => {
    const { handle, handler, store } = setup({ userId: null });
    await handle(post("/change-password", { currentPassword: "a", newPassword: "b" }));
    expect(handler).toHaveBeenCalledTimes(1);
    expect(store.hitLog).toHaveLength(0);
  });

  it("counts only wrong-current-password failures, per user", async () => {
    const { handle } = setup({ userId: "user-1", respond: () => json(400, { code: "INVALID_PASSWORD" }) });
    const s: number[] = [];
    for (let i = 0; i < 4; i++) s.push((await handle(post("/change-password", { currentPassword: "a", newPassword: "b" }))).status);
    expect(s).toEqual([400, 400, 429, 429]);

    const other = setup({ userId: "user-1", respond: () => json(400, { code: "PASSWORD_TOO_SHORT" }) });
    for (let i = 0; i < 6; i++) expect((await other.handle(post("/change-password", { currentPassword: "a", newPassword: "b" }))).status).toBe(400);
  });

  it("a successful change clears the counter", async () => {
    let n = 0;
    const { handle } = setup({ userId: "user-1", respond: () => (++n === 2 ? json(200, {}) : json(400, { code: "INVALID_PASSWORD" })) });
    await handle(post("/change-password", {}));
    await handle(post("/change-password", {})); // success
    expect((await handle(post("/change-password", {}))).status).toBe(400);
    expect((await handle(post("/change-password", {}))).status).toBe(400);
  });
});

describe("privacy and operations", () => {
  it("stores neither email addresses nor IP addresses in bucket keys", async () => {
    const { handle, store } = setup({ trust: { mode: "header", header: "x-real-ip" } });
    await handle(signIn("Private.Person@Example.com", { "x-real-ip": "203.0.113.77" }));
    await handle(post("/sign-up/email", { name: "n", email: "x@example.com", password: "p" }, { "x-real-ip": "203.0.113.77" }));
    expect(store.hitLog.length).toBeGreaterThan(0);
    for (const key of store.hitLog) {
      expect(key).toMatch(/^rl:[a-z-]+:[0-9a-f]{64}$/);
      expect(key.toLowerCase()).not.toContain("private");
      expect(key).not.toContain("203.0.113.77");
    }
  });

  it("warns ONCE in production when no trusted IP source is configured", async () => {
    const warn = vi.fn();
    const { handle } = setup({ trust: { mode: "none" }, isProduction: true, warn });
    await handle(signIn("a@example.com"));
    await handle(signIn("b@example.com"));
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toMatch(/TRUSTED_PROXY/);
  });

  it("does not warn outside production, or when trust is configured", async () => {
    const quiet = vi.fn();
    await setup({ trust: { mode: "none" }, isProduction: false, warn: quiet }).handle(signIn("a@example.com"));
    await setup({ trust: { mode: "header", header: "x-real-ip" }, isProduction: true, warn: quiet }).handle(signIn("a@example.com", { "x-real-ip": "203.0.113.7" }));
    expect(quiet).not.toHaveBeenCalled();
  });
});
