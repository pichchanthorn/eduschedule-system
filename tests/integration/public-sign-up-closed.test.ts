import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createAdminAccount } from "@/features/auth/bootstrap";
import { prisma } from "@/server/db";
import { routeRequest, TEST_PASSWORD_A } from "../support/auth-http";

// The settings are read once, when the auth module loads, so the closed server is a second copy of the real route.
let POST: (request: Request) => Promise<Response>;

beforeAll(async () => {
  vi.stubEnv("PUBLIC_SIGN_UP", "off");
  vi.resetModules();
  ({ POST } = await import("@/app/api/auth/[...all]/route"));
});

afterAll(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("with PUBLIC_SIGN_UP=off", () => {
  it("refuses a request sent straight to the sign-up endpoint, and saves nothing", async () => {
    const res = await POST(routeRequest("/sign-up/email", { name: "Stranger", email: "stranger@example.com", password: TEST_PASSWORD_A }));
    expect(res.status).toBe(400);
    expect(((await res.json()) as { code?: string }).code).toBe("EMAIL_PASSWORD_SIGN_UP_DISABLED");
    expect(res.headers.getSetCookie()).toEqual([]);
    expect(await prisma.user.count()).toBe(0);
  });

  it("still signs in an account that exists", async () => {
    await createAdminAccount({ name: "Admin", email: "admin@example.com", password: TEST_PASSWORD_A, mustChangePassword: false });
    const res = await POST(routeRequest("/sign-in/email", { email: "admin@example.com", password: TEST_PASSWORD_A }));
    expect(res.status).toBe(200);
  });
});
