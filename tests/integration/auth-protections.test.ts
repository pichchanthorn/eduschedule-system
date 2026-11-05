import { describe, expect, it, vi } from "vitest";

// The server actions read the caller's cookie through next/headers. Everything else is real:
// real actions, real session lookup, real Better Auth, real PostgreSQL.
const mocks = vi.hoisted(() => ({ requestHeaders: new Headers() }));
vi.mock("next/headers", () => ({ headers: async () => mocks.requestHeaders }));
vi.mock("next-intl/server", () => ({ getLocale: async () => "en" }));
vi.mock("@/i18n/navigation", () => ({
  redirect: () => {
    throw new Error("redirect() must not be reached by a server action");
  },
}));

import { POST } from "@/app/api/auth/[...all]/route";
import { changePasswordAction, provisionBbuStudentAction } from "@/features/auth/actions";
import { createAdminAccount } from "@/features/auth/bootstrap";
import { AuthFlowError } from "@/features/auth/errors";
import { changeOwnPassword } from "@/features/auth/password-change";
import { auth } from "@/server/auth";
import { prisma } from "@/server/db";
import { authPost, randomPassword, routeRequest, TEST_PASSWORD_A } from "../support/auth-http";

const ORIGIN = "http://localhost:3000";

async function signUpExternal(email: string, password = TEST_PASSWORD_A) {
  const res = await authPost("/sign-up/email", { name: "Ext Learner", email, password });
  return { cookie: res.cookie, user: await prisma.user.findUniqueOrThrow({ where: { email } }) };
}

async function makeAdmin(email: string, opts: { mustChangePassword?: boolean } = {}) {
  const { userId } = await createAdminAccount({ name: "Admin", email, password: TEST_PASSWORD_A, mustChangePassword: opts.mustChangePassword ?? false });
  const res = await authPost("/sign-in/email", { email, password: TEST_PASSWORD_A });
  return { userId, cookie: res.cookie };
}

const actAs = (cookie: string | null) => {
  mocks.requestHeaders = new Headers(cookie ? { cookie, origin: ORIGIN } : {});
};

const studentInput = { name: "Chan Sophea", email: "sophea@example.com", bbuStudentId: "S-0042" };

describe("server action protections", () => {
  it("refuse a signed-out caller", async () => {
    actAs(null);
    expect(await provisionBbuStudentAction(studentInput)).toEqual({ ok: false, error: { code: "UNAUTHENTICATED" } });
    expect(await changePasswordAction({ currentPassword: "x", newPassword: randomPassword(), confirmPassword: "x" })).toEqual({
      ok: false,
      error: { code: "UNAUTHENTICATED" },
    });
    expect(await prisma.user.count()).toBe(0);
  });

  it("refuse a signed-in non-admin from provisioning BBU students, creating nothing", async () => {
    const { cookie } = await signUpExternal("ext@example.com");
    actAs(cookie);
    expect(await provisionBbuStudentAction(studentInput)).toEqual({ ok: false, error: { code: "FORBIDDEN" } });
    expect(await prisma.user.count({ where: { studentType: "BBU" } })).toBe(0);
  });

  it("refuse an admin who has not yet replaced their temporary password", async () => {
    const { cookie } = await makeAdmin("fresh-admin@example.com", { mustChangePassword: true });
    actAs(cookie);
    expect(await provisionBbuStudentAction(studentInput)).toEqual({ ok: false, error: { code: "FORBIDDEN" } });
    expect(await prisma.user.count({ where: { studentType: "BBU" } })).toBe(0);
  });

  it("validate input before doing anything", async () => {
    const { cookie } = await makeAdmin("admin@example.com");
    actAs(cookie);
    const res = await provisionBbuStudentAction({ name: "", email: "nope", bbuStudentId: "" });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe("VALIDATION");
      expect(Object.keys(res.error.fieldErrors ?? {}).sort()).toEqual(["bbuStudentId", "email", "name"]);
    }
  });

  it("let a normal admin provision a student, returning the one-time password and storing only a hash", async () => {
    const { cookie } = await makeAdmin("admin2@example.com");
    actAs(cookie);
    const res = await provisionBbuStudentAction(studentInput);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.temporaryPassword.length).toBeGreaterThanOrEqual(16);
    const dump = JSON.stringify(await prisma.$queryRawUnsafe('SELECT * FROM "account"'));
    expect(dump).not.toContain(res.data.temporaryPassword);
  });
});

describe("password change: old sessions are revoked", () => {
  it("signs out every other device, and the current device is moved to one fresh session", async () => {
    const { user } = await signUpExternal("multi@example.com");
    const a = await authPost("/sign-in/email", { email: "multi@example.com", password: TEST_PASSWORD_A });
    const b = await authPost("/sign-in/email", { email: "multi@example.com", password: TEST_PASSWORD_A });
    const headersOf = (cookie: string) => new Headers({ cookie, origin: ORIGIN });

    expect(await auth.api.getSession({ headers: headersOf(a.cookie) })).not.toBeNull();
    expect(await auth.api.getSession({ headers: headersOf(b.cookie) })).not.toBeNull();

    await changeOwnPassword({ requestHeaders: headersOf(a.cookie), userId: user.id, currentPassword: TEST_PASSWORD_A, newPassword: randomPassword() });

    expect(await auth.api.getSession({ headers: headersOf(b.cookie) })).toBeNull(); // the other device is out
    // Better Auth rotates the current session too: the old token is replaced by ONE fresh session whose cookie
    // the browser receives (set by the nextCookies plugin in the real app; the E2E test covers staying signed in).
    expect(await auth.api.getSession({ headers: headersOf(a.cookie) })).toBeNull();
    const remaining = await prisma.session.findMany({ where: { userId: user.id } });
    expect(remaining).toHaveLength(1);
  });
});

describe("password change: wrong-current-password guesses are limited per user", () => {
  const codeOf = async (p: Promise<unknown>) => {
    try {
      await p;
      return "ok";
    } catch (e) {
      return e instanceof AuthFlowError ? e.code : "other";
    }
  };

  async function attempt(cookie: string, userId: string, current: string, next = randomPassword()) {
    return codeOf(changeOwnPassword({ requestHeaders: new Headers({ cookie, origin: ORIGIN }), userId, currentPassword: current, newPassword: next }));
  }

  it("allows 5 wrong guesses, then refuses everything (even the right password) and changes nothing", async () => {
    const { cookie, user } = await signUpExternal("guess@example.com");
    const codes: string[] = [];
    for (let i = 0; i < 5; i++) codes.push(await attempt(cookie, user.id, randomPassword()));
    expect(codes).toEqual(Array(5).fill("WRONG_CURRENT_PASSWORD"));

    expect(await attempt(cookie, user.id, randomPassword())).toBe("TOO_MANY_REQUESTS");
    expect(await attempt(cookie, user.id, TEST_PASSWORD_A)).toBe("TOO_MANY_REQUESTS"); // even the correct one, until the window ends
    expect((await authPost("/sign-in/email", { email: "guess@example.com", password: TEST_PASSWORD_A })).status).toBe(200); // password untouched
  });

  it("a successful change clears the counter", async () => {
    const { cookie, user } = await signUpExternal("clear@example.com");
    for (let i = 0; i < 3; i++) await attempt(cookie, user.id, randomPassword());
    const next = randomPassword();
    expect(await attempt(cookie, user.id, TEST_PASSWORD_A, next)).toBe("ok");
    const fresh = (await authPost("/sign-in/email", { email: "clear@example.com", password: next })).cookie;
    for (let i = 0; i < 5; i++) expect(await attempt(fresh, user.id, randomPassword())).toBe("WRONG_CURRENT_PASSWORD");
    expect(await attempt(fresh, user.id, randomPassword())).toBe("TOO_MANY_REQUESTS");
  });

  it("is per user: one person's failures do not affect another's", async () => {
    const one = await signUpExternal("one@example.com");
    const two = await signUpExternal("two@example.com");
    for (let i = 0; i < 6; i++) await attempt(one.cookie, one.user.id, randomPassword());
    expect(await attempt(two.cookie, two.user.id, randomPassword())).toBe("WRONG_CURRENT_PASSWORD");
  });

  it("the HTTP route and the in-app path share ONE budget, so neither is a way around the other", async () => {
    const { cookie, user } = await signUpExternal("shared@example.com");
    for (let i = 0; i < 3; i++) {
      const res = await POST(routeRequest("/change-password", { currentPassword: randomPassword(), newPassword: randomPassword() }, { cookie }));
      expect(res.status).toBe(400); // Better Auth: wrong current password
    }
    expect(await attempt(cookie, user.id, randomPassword())).toBe("WRONG_CURRENT_PASSWORD"); // 4th
    expect(await attempt(cookie, user.id, randomPassword())).toBe("WRONG_CURRENT_PASSWORD"); // 5th
    const sixthViaRoute = await POST(routeRequest("/change-password", { currentPassword: randomPassword(), newPassword: randomPassword() }, { cookie }));
    expect(sixthViaRoute.status).toBe(429);
  });

  it("through the real server action, the 6th wrong guess reports TOO_MANY_REQUESTS", async () => {
    const { cookie } = await signUpExternal("action@example.com");
    actAs(cookie);
    const codes: string[] = [];
    for (let i = 0; i < 6; i++) {
      const next = randomPassword();
      const res = await changePasswordAction({ currentPassword: randomPassword(), newPassword: next, confirmPassword: next });
      codes.push(res.ok ? "ok" : res.error.code);
    }
    expect(codes).toEqual([...Array(5).fill("WRONG_CURRENT_PASSWORD"), "TOO_MANY_REQUESTS"]);
  });
});
