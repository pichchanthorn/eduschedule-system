import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/server/db";
import { createAdminUser, createExternalStudent, resetCatalogTables, validTerm } from "../support/catalog-fixtures";
import { assertConnectedToTestDatabase } from "../support/db-name";

// Only the session lookup is replaced: a real sign-in cookie needs a request context. The actions,
// the authorization checks, validation, the time conversion, Prisma and PostgreSQL below it are real.
const session = vi.hoisted(() => ({ current: null as { id: string; mustChangePassword: boolean } | null }));
vi.mock("@/server/session", () => ({ getCurrentUser: async () => session.current }));

const { createTermAction, updateTermAction } = await import("@/features/catalog/actions");

beforeAll(async () => {
  await assertConnectedToTestDatabase(prisma);
});

beforeEach(async () => {
  await resetCatalogTables();
  session.current = null;
});

afterEach(() => {
  vi.restoreAllMocks();
});

const termCount = () => prisma.term.count();

async function signInAsAdmin() {
  const admin = await createAdminUser();
  session.current = { id: admin.id, mustChangePassword: false };
  return admin;
}

describe("createTermAction", () => {
  it("returns UNAUTHENTICATED when nobody is signed in, and writes nothing", async () => {
    expect(await createTermAction(validTerm)).toEqual({ ok: false, error: { code: "UNAUTHENTICATED" } });
    expect(await termCount()).toBe(0);
  });

  it("returns FORBIDDEN for an admin who must still change a temporary password", async () => {
    const admin = await createAdminUser("admin-pending", { mustChangePassword: true });
    session.current = { id: admin.id, mustChangePassword: true };
    expect(await createTermAction(validTerm)).toEqual({ ok: false, error: { code: "FORBIDDEN" } });
    expect(await termCount()).toBe(0);
  });

  it("returns FORBIDDEN for a signed-in student, and writes nothing", async () => {
    const student = await createExternalStudent();
    session.current = { id: student.id, mustChangePassword: false };
    expect(await createTermAction(validTerm)).toEqual({ ok: false, error: { code: "FORBIDDEN" } });
    expect(await termCount()).toBe(0);
  });

  it("does not trust the session alone: a stale session for a user who is no longer an admin is refused", async () => {
    const demoted = await createExternalStudent("was-admin");
    session.current = { id: demoted.id, mustChangePassword: false };
    expect(await createTermAction(validTerm)).toEqual({ ok: false, error: { code: "FORBIDDEN" } });
  });

  it("creates a term from the text a form submits and returns UTC instants", async () => {
    await signInAsAdmin();
    const result = await createTermAction(validTerm);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data).toMatchObject({
        code: "2027-T1",
        startDate: "2027-01-10",
        endDate: "2027-05-30",
        registrationOpensAt: "2026-12-01T01:00:00.000Z",
        registrationClosesAt: "2027-01-20T10:00:00.000Z",
      });
    }
    expect(await termCount()).toBe(1);
  });

  it("returns VALIDATION with one message key per invalid field", async () => {
    await signInAsAdmin();
    const result = await createTermAction({
      ...validTerm,
      code: " ",
      endDate: "2027-01-10",
      registrationClosesAt: "2026-12-01T08:00",
    });
    expect(result).toEqual({
      ok: false,
      error: {
        code: "VALIDATION",
        fieldErrors: { code: "required", endDate: "endDateAfterStart", registrationClosesAt: "closeAfterOpen" },
      },
    });
    expect(await termCount()).toBe(0);
  });

  it("returns VALIDATION (not a server error) for impossible dates", async () => {
    await signInAsAdmin();
    const result = await createTermAction({ ...validTerm, startDate: "2027-02-30", registrationOpensAt: "2026-12-01T25:00" });
    expect(result).toEqual({
      ok: false,
      error: { code: "VALIDATION", fieldErrors: { startDate: "invalidDate", registrationOpensAt: "invalidDateTime" } },
    });
    expect(await termCount()).toBe(0);
  });

  it("returns VALIDATION for input that is not even an object", async () => {
    await signInAsAdmin();
    for (const junk of [null, undefined, "2027-T1", 42, []]) {
      const result = await createTermAction(junk);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.code).toBe("VALIDATION");
    }
    expect(await termCount()).toBe(0);
  });

  it("returns TERM_CODE_TAKEN for a duplicate code", async () => {
    await signInAsAdmin();
    await createTermAction(validTerm);
    expect(await createTermAction(validTerm)).toEqual({ ok: false, error: { code: "TERM_CODE_TAKEN" } });
    expect(await termCount()).toBe(1);
  });

  it("returns UNKNOWN, and logs only the error type, when something unexpected fails", async () => {
    await signInAsAdmin();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(prisma.term, "create").mockRejectedValueOnce(new Error("connection details: secret-host"));

    const result = await createTermAction(validTerm);

    expect(result).toEqual({ ok: false, error: { code: "UNKNOWN" } });
    expect(log).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(log.mock.calls)).not.toContain("secret-host");
  });
});

describe("updateTermAction", () => {
  it("returns UNAUTHENTICATED when nobody is signed in, even for a malformed id", async () => {
    expect(await updateTermAction("whatever", validTerm)).toEqual({ ok: false, error: { code: "UNAUTHENTICATED" } });
    expect(await updateTermAction(undefined, validTerm)).toEqual({ ok: false, error: { code: "UNAUTHENTICATED" } });
  });

  it("returns FORBIDDEN for a student and leaves the term unchanged", async () => {
    await signInAsAdmin();
    const student = await createExternalStudent();
    const created = await createTermAction(validTerm);
    if (!created.ok) throw new Error("setup failed");

    session.current = { id: student.id, mustChangePassword: false };
    expect(await updateTermAction(created.data.id, { ...validTerm, nameEn: "Hijacked" })).toEqual({
      ok: false,
      error: { code: "FORBIDDEN" },
    });
    expect(await prisma.term.findUnique({ where: { id: created.data.id } })).toMatchObject({ nameEn: "Term 1, 2027" });
  });

  it("updates a term for an admin, including the dates and the registration window", async () => {
    await signInAsAdmin();
    const created = await createTermAction(validTerm);
    if (!created.ok) throw new Error("setup failed");

    const result = await updateTermAction(created.data.id, {
      ...validTerm,
      startDate: "2027-02-01",
      registrationOpensAt: "2027-01-05T09:30",
      registrationClosesAt: "2027-01-30T16:00",
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data).toMatchObject({
        id: created.data.id,
        startDate: "2027-02-01",
        registrationOpensAt: "2027-01-05T02:30:00.000Z",
        registrationClosesAt: "2027-01-30T09:00:00.000Z",
      });
    }
  });

  it("returns NOT_FOUND for an unknown id and for an id that is not a string", async () => {
    await signInAsAdmin();
    for (const id of ["no-such-term", "", undefined, null, 7, {}]) {
      expect(await updateTermAction(id, validTerm)).toEqual({ ok: false, error: { code: "NOT_FOUND" } });
    }
    expect(await termCount()).toBe(0);
  });

  it("returns VALIDATION and TERM_CODE_TAKEN like create does", async () => {
    await signInAsAdmin();
    await createTermAction({ ...validTerm, code: "A-1" });
    const second = await createTermAction({ ...validTerm, code: "B-2" });
    if (!second.ok) throw new Error("setup failed");

    expect(await updateTermAction(second.data.id, { ...validTerm, code: "A-1" })).toEqual({
      ok: false,
      error: { code: "TERM_CODE_TAKEN" },
    });
    expect(await updateTermAction(second.data.id, { ...validTerm, code: "B-2", endDate: "2026-01-01" })).toEqual({
      ok: false,
      error: { code: "VALIDATION", fieldErrors: { endDate: "endDateAfterStart" } },
    });
  });
});
