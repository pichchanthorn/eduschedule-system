import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createStudent } from "@/features/students/students";
import { prisma } from "@/server/db";
import { authPost } from "../support/auth-http";
import { createAdminUser } from "../support/catalog-fixtures";
import { assertConnectedToTestDatabase } from "../support/db-name";

// getCurrentUser is what every protected page and action asks "who is signed in?". A suspended account must read as
// signed out there even if a session cookie for it still exists (the sessions are also deleted at suspension; this
// is the check behind that one).

let cookie = "";
vi.mock("next/headers", () => ({ headers: async () => new Headers(cookie ? { cookie } : {}) }));
// Only getCurrentUser is used here; the page helpers in the same module need Next's request context, which does not exist in a test.
vi.mock("next-intl/server", () => ({ getLocale: async () => "en" }));
vi.mock("@/i18n/navigation", () => ({ redirect: () => undefined }));

const { getCurrentUser } = await import("@/server/session");

beforeAll(async () => {
  await assertConnectedToTestDatabase(prisma);
});
beforeEach(async () => {
  await prisma.$executeRawUnsafe('TRUNCATE TABLE "department" RESTART IDENTITY CASCADE');
  await prisma.$executeRawUnsafe('TRUNCATE TABLE "student_id_counter"');
  await createAdminUser("admin-1");
  cookie = "";
});

describe("getCurrentUser", () => {
  it("is null for a suspended account even when its session still exists, and works again once reactivated", async () => {
    const created = await createStudent("admin-1", { type: "EXTERNAL", name: "Sok Dara", email: "dara@example.com" });
    const signedIn = await authPost("/sign-in/email", { email: "dara@example.com", password: created.temporaryPassword });
    expect(signedIn.status).toBe(200);
    cookie = signedIn.cookie;
    expect((await getCurrentUser())?.id).toBe(created.id);

    // Suspended directly, so the session row is still there: only the status check can stop it.
    await prisma.user.update({ where: { id: created.id }, data: { accountStatus: "SUSPENDED", suspendedAt: new Date(), suspensionReason: "OTHER" } });
    expect(await prisma.session.count({ where: { userId: created.id } })).toBe(1);
    expect(await getCurrentUser()).toBeNull();

    await prisma.user.update({ where: { id: created.id }, data: { accountStatus: "ACTIVE" } });
    expect((await getCurrentUser())?.id).toBe(created.id);
  });

  it("does not expose the account status to callers", async () => {
    const created = await createStudent("admin-1", { type: "EXTERNAL", name: "Sok Dara", email: "dara@example.com" });
    cookie = (await authPost("/sign-in/email", { email: "dara@example.com", password: created.temporaryPassword })).cookie;
    expect(Object.keys((await getCurrentUser())!).sort()).toEqual(
      ["bbuVerifiedAt", "email", "id", "mustChangePassword", "name", "photoFile", "role", "studentType", "systemStudentId", "universityStudentId"],
    );
  });
});
