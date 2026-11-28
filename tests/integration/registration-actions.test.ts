import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/server/db";
import { assertConnectedToTestDatabase } from "../support/db-name";
import {
  createAdmin,
  createCourse,
  createSection,
  createStudent,
  createTerm,
  insertActiveRegistration,
  resetRegistrationData,
} from "../support/registration-fixtures";

// Only the session lookup is replaced: a real sign-in cookie needs a request context. The actions, the
// authorization checks, validation, the registration rules, Prisma and PostgreSQL below them are real.
//
// The actions read the SYSTEM clock (a client can never supply one), so this file builds its own terms around the
// real current time instead of using the fixed 2027 window the data-layer tests use. Nothing here fakes time.
const session = vi.hoisted(() => ({ current: null as { id: string; mustChangePassword: boolean } | null }));
vi.mock("@/server/session", () => ({ getCurrentUser: async () => session.current }));

const {
  adminCancelRegistrationAction,
  adminRegisterStudentAction,
  cancelMyRegistrationAction,
  findStudentsAction,
  registerForSectionAction,
} = await import("@/features/registration/actions");

const DAY = 86_400_000;
const isoDay = (offsetDays: number) => new Date(Date.now() + offsetDays * DAY).toISOString().slice(0, 10);

interface World {
  admin: string;
  s1: string;
  s2: string;
  s3: string;
  bbu: string;
  pending: string;
  c1: string;
  c2: string;
  tOpen: string;
  tFuture: string;
  tClosed: string;
  secA: string; // c1, open term, capacity 2
  secB: string; // c1, open term, capacity 30 (the same course and term as secA)
  secC: string; // c2, open term
  secDraft: string;
  secCancelled: string;
  secFuture: string; // registration has not opened
  secClosed: string; // registration has closed
}
let w: World;

beforeAll(async () => {
  await assertConnectedToTestDatabase(prisma);
});

beforeEach(async () => {
  await resetRegistrationData();
  session.current = null;

  const admin = await createAdmin("adm1");
  await createStudent("s1");
  await createStudent("s2");
  await createStudent("s3");
  await createStudent("bbu1", { bbuVerifiedById: admin.id });
  await createStudent("pending1", { mustChangePassword: true });

  const now = Date.now();
  const c1 = await createCourse("C-1");
  const c2 = await createCourse("C-2");
  const tOpen = await createTerm("T-OPEN", new Date(now - 2 * DAY), new Date(now + 30 * DAY), isoDay(40));
  const tFuture = await createTerm("T-FUTURE", new Date(now + 10 * DAY), new Date(now + 20 * DAY), isoDay(60));
  const tClosed = await createTerm("T-CLOSED", new Date(now - 30 * DAY), new Date(now - 1 * DAY), isoDay(-10));

  const secA = await createSection({ courseId: c1.id, termId: tOpen.id, sectionCode: "A", capacity: 2 });
  const secB = await createSection({ courseId: c1.id, termId: tOpen.id, sectionCode: "B" });
  const secC = await createSection({ courseId: c2.id, termId: tOpen.id, sectionCode: "A" });
  const secDraft = await createSection({ courseId: c1.id, termId: tOpen.id, sectionCode: "D", status: "DRAFT" });
  const secCancelled = await createSection({ courseId: c2.id, termId: tOpen.id, sectionCode: "X", status: "CANCELLED" });
  const secFuture = await createSection({ courseId: c1.id, termId: tFuture.id, sectionCode: "A" });
  const secClosed = await createSection({ courseId: c1.id, termId: tClosed.id, sectionCode: "A" });

  w = {
    admin: admin.id,
    s1: "s1",
    s2: "s2",
    s3: "s3",
    bbu: "bbu1",
    pending: "pending1",
    c1: c1.id,
    c2: c2.id,
    tOpen: tOpen.id,
    tFuture: tFuture.id,
    tClosed: tClosed.id,
    secA: secA.id,
    secB: secB.id,
    secC: secC.id,
    secDraft: secDraft.id,
    secCancelled: secCancelled.id,
    secFuture: secFuture.id,
    secClosed: secClosed.id,
  };
});

afterEach(() => {
  vi.restoreAllMocks();
});

const signInAs = (id: string, mustChangePassword = false) => {
  session.current = { id, mustChangePassword };
};

const rows = (where: Prisma.RegistrationWhereInput = {}) => prisma.registration.findMany({ where, orderBy: { registeredAt: "asc" } });

type Failure = { ok: false; error: { code: string; fieldErrors?: Record<string, string> } };
const fail = (code: string, fieldErrors?: Record<string, string>): Failure => ({
  ok: false,
  error: { code, ...(fieldErrors ? { fieldErrors } : {}) },
});

/** Every action, with an input that would be valid for a signed-in user of the right kind. */
function everyAction() {
  return [
    { name: "registerForSectionAction", kind: "student", run: () => registerForSectionAction({ sectionId: w.secB }) },
    { name: "cancelMyRegistrationAction", kind: "student", run: () => cancelMyRegistrationAction("some-registration") },
    { name: "adminRegisterStudentAction", kind: "admin", run: () => adminRegisterStudentAction({ studentId: w.s2, sectionId: w.secB }) },
    { name: "adminCancelRegistrationAction", kind: "admin", run: () => adminCancelRegistrationAction("some-registration") },
    { name: "findStudentsAction", kind: "admin", run: () => findStudentsAction("s2@example.com") },
  ] as const;
}

// --- authentication and role ------------------------------------------------------------------------------------

describe("who may call an action", () => {
  it("refuses a signed-out caller with UNAUTHENTICATED, for every action, and writes nothing", async () => {
    for (const action of everyAction()) {
      expect(await action.run(), action.name).toEqual(fail("UNAUTHENTICATED"));
    }
    expect(await rows()).toHaveLength(0);
  });

  it("answers a signed-out caller the same way whatever the input", async () => {
    for (const input of [undefined, null, {}, "x", 7, { sectionId: "", studentId: "" }]) {
      expect(await registerForSectionAction(input)).toEqual(fail("UNAUTHENTICATED"));
      expect(await adminRegisterStudentAction(input)).toEqual(fail("UNAUTHENTICATED"));
      expect(await findStudentsAction(input)).toEqual(fail("UNAUTHENTICATED"));
    }
  });

  it("refuses a user who still has a temporary password with FORBIDDEN, for every action", async () => {
    signInAs(w.pending, true);
    for (const action of everyAction()) expect(await action.run(), action.name).toEqual(fail("FORBIDDEN"));
    signInAs(w.admin, true);
    for (const action of everyAction()) expect(await action.run(), action.name).toEqual(fail("FORBIDDEN"));
    expect(await rows()).toHaveLength(0);
  });

  it("refuses an administrator on the student actions, and a student on the administrator actions, with FORBIDDEN", async () => {
    signInAs(w.admin);
    for (const action of everyAction().filter((a) => a.kind === "student")) expect(await action.run(), action.name).toEqual(fail("FORBIDDEN"));

    signInAs(w.s1);
    for (const action of everyAction().filter((a) => a.kind === "admin")) expect(await action.run(), action.name).toEqual(fail("FORBIDDEN"));
    expect(await rows()).toHaveLength(0);
  });

  it("refuses a session whose user no longer exists, with FORBIDDEN", async () => {
    signInAs("ghost");
    for (const action of everyAction()) expect(await action.run(), action.name).toEqual(fail("FORBIDDEN"));
  });

  it("returns no data at all to a refused student search", async () => {
    signInAs(w.s1);
    const result = await findStudentsAction("s2@example.com");
    expect(result).toEqual(fail("FORBIDDEN"));
    expect(JSON.stringify(result)).not.toContain("s2@example.com");
  });
});

// --- student: register ------------------------------------------------------------------------------------------

describe("registerForSectionAction", () => {
  it("registers the signed-in student, and returns only their own registration", async () => {
    signInAs(w.s1);
    const result = await registerForSectionAction({ sectionId: w.secB });

    expect(result).toMatchObject({ ok: true, data: { status: "ACTIVE", source: "STUDENT", cancelReason: null, sectionCancelled: false } });
    const all = await rows();
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ studentId: w.s1, sectionId: w.secB, source: "STUDENT", registeredById: w.s1, status: "ACTIVE" });
    // The student's own record: nothing about other people.
    expect(JSON.stringify(result)).not.toMatch(/s2@example|adm1/);
    expect(Object.keys((result as { data: object }).data).sort()).toEqual(
      ["canCancel", "cancelReason", "cancelledAt", "id", "registeredAt", "section", "sectionCancelled", "source", "status"].sort(),
    );
  });

  it("registers a BBU student the same way", async () => {
    signInAs(w.bbu);
    expect(await registerForSectionAction({ sectionId: w.secB })).toMatchObject({ ok: true });
    expect((await rows())[0]).toMatchObject({ studentId: w.bbu, registeredById: w.bbu });
  });

  it("ignores a student, source, registrar, clock or timeout the client tries to send", async () => {
    signInAs(w.s1);
    const result = await registerForSectionAction({
      sectionId: w.secB,
      studentId: w.s2,
      source: "ADMIN",
      registeredById: w.admin,
      status: "CANCELLED",
      clock: "1999-01-01",
      lockTimeoutMs: 1,
      transactionTimeoutMs: 1,
    });
    expect(result).toMatchObject({ ok: true, data: { source: "STUDENT", status: "ACTIVE" } });
    expect(await rows()).toHaveLength(1);
    expect((await rows())[0]).toMatchObject({ studentId: w.s1, source: "STUDENT", registeredById: w.s1 });
  });

  it("reports invalid input with translation keys only", async () => {
    signInAs(w.s1);
    expect(await registerForSectionAction({})).toEqual(fail("VALIDATION", { sectionId: "required" }));
    expect(await registerForSectionAction({ sectionId: "" })).toEqual(fail("VALIDATION", { sectionId: "required" }));
    expect(await registerForSectionAction({ sectionId: 5 })).toEqual(fail("VALIDATION", { sectionId: "required" }));
    expect(await registerForSectionAction({ sectionId: "x".repeat(101) })).toEqual(fail("VALIDATION", { sectionId: "tooLong" }));
    expect(await registerForSectionAction(null)).toEqual(fail("VALIDATION", { form: "required" }));
    expect(await rows()).toHaveLength(0);
  });

  it("reports an unknown section as NOT_FOUND", async () => {
    signInAs(w.s1);
    expect(await registerForSectionAction({ sectionId: "no-such-section" })).toEqual(fail("NOT_FOUND"));
  });

  it.each<[string, () => string, string]>([
    ["a draft section", () => w.secDraft, "SECTION_NOT_OPEN"],
    ["a cancelled section", () => w.secCancelled, "SECTION_NOT_OPEN"],
    ["a term whose registration has not opened", () => w.secFuture, "REGISTRATION_NOT_OPEN_YET"],
    ["a term whose registration has closed", () => w.secClosed, "REGISTRATION_CLOSED"],
  ])("refuses %s with %s", async (_label, section, code) => {
    signInAs(w.s1);
    expect(await registerForSectionAction({ sectionId: section() })).toEqual(fail(code));
    expect(await rows()).toHaveLength(0);
  });

  it("refuses a second registration in the same section, and another section of the same course and term", async () => {
    signInAs(w.s1);
    await registerForSectionAction({ sectionId: w.secB });
    expect(await registerForSectionAction({ sectionId: w.secB })).toEqual(fail("ALREADY_REGISTERED"));
    expect(await registerForSectionAction({ sectionId: w.secA })).toEqual(fail("SAME_COURSE_REGISTERED"));
    expect(await registerForSectionAction({ sectionId: w.secC })).toMatchObject({ ok: true }); // another course is fine
    expect(await rows()).toHaveLength(2);
  });

  it("refuses a full section (capacity 2) with SECTION_FULL", async () => {
    signInAs(w.s1);
    await registerForSectionAction({ sectionId: w.secA });
    signInAs(w.s2);
    await registerForSectionAction({ sectionId: w.secA });
    signInAs(w.s3);
    expect(await registerForSectionAction({ sectionId: w.secA })).toEqual(fail("SECTION_FULL"));
    expect(await rows({ sectionId: w.secA })).toHaveLength(2);
  });
});

// --- student: cancel --------------------------------------------------------------------------------------------

describe("cancelMyRegistrationAction", () => {
  async function registerAs(student: string, section: string): Promise<string> {
    signInAs(student);
    const result = await registerForSectionAction({ sectionId: section });
    if (!result.ok) throw new Error(`setup failed: ${result.error.code}`);
    return result.data.id;
  }

  it("cancels the student's own registration and keeps it as history", async () => {
    const id = await registerAs(w.s1, w.secB);
    const result = await cancelMyRegistrationAction(id);

    expect(result).toMatchObject({ ok: true, data: { id, status: "CANCELLED", cancelReason: "STUDENT", canCancel: false } });
    expect((await rows())[0]).toMatchObject({ id, status: "CANCELLED", cancelReason: "STUDENT", cancelledById: w.s1 });
    expect(await rows()).toHaveLength(1);
  });

  it("treats another student's registration, an unknown id and a malformed id alike: NOT_FOUND", async () => {
    const id = await registerAs(w.s1, w.secB);
    signInAs(w.s2);
    expect(await cancelMyRegistrationAction(id)).toEqual(fail("NOT_FOUND"));
    expect(await cancelMyRegistrationAction("no-such-registration")).toEqual(fail("NOT_FOUND"));
    for (const bad of [undefined, null, 5, "", "   ", {}, ["a"]]) expect(await cancelMyRegistrationAction(bad)).toEqual(fail("NOT_FOUND"));
    expect((await rows())[0]).toMatchObject({ status: "ACTIVE" });
  });

  it("refuses to cancel twice with REGISTRATION_NOT_ACTIVE", async () => {
    const id = await registerAs(w.s1, w.secB);
    await cancelMyRegistrationAction(id);
    expect(await cancelMyRegistrationAction(id)).toEqual(fail("REGISTRATION_NOT_ACTIVE"));
  });

  it("refuses to cancel after the registration window has closed with CANCELLATION_CLOSED", async () => {
    const early = await insertActiveRegistration({ studentId: w.s1, sectionId: w.secClosed, courseId: w.c1, termId: w.tClosed });
    signInAs(w.s1);
    expect(await cancelMyRegistrationAction(early.id)).toEqual(fail("CANCELLATION_CLOSED"));
    expect((await rows())[0]).toMatchObject({ status: "ACTIVE", cancelledAt: null });
  });

  it("allows cancelling before the window opens (an administrator may have registered the student early)", async () => {
    const early = await insertActiveRegistration({
      studentId: w.s1,
      sectionId: w.secFuture,
      courseId: w.c1,
      termId: w.tFuture,
      source: "ADMIN",
      registeredById: w.admin,
    });
    signInAs(w.s1);
    expect(await cancelMyRegistrationAction(early.id)).toMatchObject({ ok: true, data: { status: "CANCELLED" } });
  });
});

// --- administrator: register and cancel ------------------------------------------------------------------------------

describe("adminRegisterStudentAction", () => {
  beforeEach(() => signInAs("adm1"));

  it("registers the student with the administrator recorded, and returns the administrator's view", async () => {
    const result = await adminRegisterStudentAction({ studentId: w.s1, sectionId: w.secB });

    expect(result).toMatchObject({
      ok: true,
      data: {
        status: "ACTIVE",
        source: "ADMIN",
        registeredBy: { id: w.admin },
        student: { id: w.s1, email: "s1@example.com", studentType: "EXTERNAL", universityStudentId: null },
      },
    });
    expect((await rows())[0]).toMatchObject({ studentId: w.s1, source: "ADMIN", registeredById: w.admin });
  });

  it("registers a student who still has a temporary password, and a BBU student", async () => {
    expect(await adminRegisterStudentAction({ studentId: w.pending, sectionId: w.secB })).toMatchObject({ ok: true });
    expect(await adminRegisterStudentAction({ studentId: w.bbu, sectionId: w.secB })).toMatchObject({ ok: true });
  });

  it("ignores a source, registrar, clock or timeout the client tries to send", async () => {
    const result = await adminRegisterStudentAction({
      studentId: w.s1,
      sectionId: w.secB,
      source: "STUDENT",
      registeredById: w.s1,
      clock: "1999-01-01",
      lockTimeoutMs: 1,
    });
    expect(result).toMatchObject({ ok: true, data: { source: "ADMIN", registeredBy: { id: w.admin } } });
  });

  it("reports a missing field, and an unknown or non-student account the same way", async () => {
    expect(await adminRegisterStudentAction({ sectionId: w.secB })).toEqual(fail("VALIDATION", { studentId: "required" }));
    expect(await adminRegisterStudentAction({ studentId: w.s1 })).toEqual(fail("VALIDATION", { sectionId: "required" }));
    expect(await adminRegisterStudentAction({ studentId: "no-such-user", sectionId: w.secB })).toEqual(fail("VALIDATION", { studentId: "invalidChoice" }));
    expect(await adminRegisterStudentAction({ studentId: w.admin, sectionId: w.secB })).toEqual(fail("VALIDATION", { studentId: "invalidChoice" }));
    expect(await adminRegisterStudentAction({ studentId: w.s1, sectionId: "no-such-section" })).toEqual(fail("NOT_FOUND"));
    expect(await rows()).toHaveLength(0);
  });

  it("is not stopped by the registration window", async () => {
    expect(await adminRegisterStudentAction({ studentId: w.s1, sectionId: w.secFuture })).toMatchObject({ ok: true });
    expect(await adminRegisterStudentAction({ studentId: w.s2, sectionId: w.secClosed })).toMatchObject({ ok: true });
  });

  it("is still stopped by the section status, capacity and both duplicate rules", async () => {
    expect(await adminRegisterStudentAction({ studentId: w.s1, sectionId: w.secDraft })).toEqual(fail("SECTION_NOT_OPEN"));
    expect(await adminRegisterStudentAction({ studentId: w.s1, sectionId: w.secCancelled })).toEqual(fail("SECTION_NOT_OPEN"));

    await adminRegisterStudentAction({ studentId: w.s1, sectionId: w.secA });
    expect(await adminRegisterStudentAction({ studentId: w.s1, sectionId: w.secA })).toEqual(fail("ALREADY_REGISTERED"));
    expect(await adminRegisterStudentAction({ studentId: w.s1, sectionId: w.secB })).toEqual(fail("SAME_COURSE_REGISTERED"));

    await adminRegisterStudentAction({ studentId: w.s2, sectionId: w.secA });
    expect(await adminRegisterStudentAction({ studentId: w.s3, sectionId: w.secA })).toEqual(fail("SECTION_FULL"));
    expect(await rows({ sectionId: w.secA })).toHaveLength(2);
  });
});

describe("adminCancelRegistrationAction", () => {
  it("cancels a registration, keeps it as history, and records the administrator and the reason", async () => {
    const reg = await insertActiveRegistration({ studentId: w.s1, sectionId: w.secB, courseId: w.c1, termId: w.tOpen });
    signInAs("adm1");
    const result = await adminCancelRegistrationAction(reg.id);

    expect(result).toMatchObject({
      ok: true,
      data: { id: reg.id, status: "CANCELLED", cancelReason: "ADMIN", cancelledBy: { id: w.admin }, student: { id: w.s1 } },
    });
    expect((await rows())[0]).toMatchObject({ status: "CANCELLED", cancelReason: "ADMIN", cancelledById: w.admin });
    expect(await rows()).toHaveLength(1);
  });

  it("can cancel after the registration window has closed, which a student cannot", async () => {
    const late = await insertActiveRegistration({ studentId: w.s1, sectionId: w.secClosed, courseId: w.c1, termId: w.tClosed });
    signInAs(w.s1);
    expect(await cancelMyRegistrationAction(late.id)).toEqual(fail("CANCELLATION_CLOSED"));
    signInAs("adm1");
    expect(await adminCancelRegistrationAction(late.id)).toMatchObject({ ok: true, data: { status: "CANCELLED" } });
  });

  it("refuses to cancel twice, and treats unknown and malformed ids as NOT_FOUND", async () => {
    const reg = await insertActiveRegistration({ studentId: w.s1, sectionId: w.secB, courseId: w.c1, termId: w.tOpen });
    signInAs("adm1");
    await adminCancelRegistrationAction(reg.id);
    expect(await adminCancelRegistrationAction(reg.id)).toEqual(fail("REGISTRATION_NOT_ACTIVE"));
    expect(await adminCancelRegistrationAction("no-such-registration")).toEqual(fail("NOT_FOUND"));
    for (const bad of [undefined, null, 5, "", {}]) expect(await adminCancelRegistrationAction(bad)).toEqual(fail("NOT_FOUND"));
  });
});

// --- administrator: find a student ------------------------------------------------------------------------------------

describe("findStudentsAction", () => {
  beforeEach(() => signInAs("adm1"));

  const ids = (result: { ok: boolean; data?: unknown }) => ((result.data as { id: string }[] | undefined) ?? []).map((s) => s.id);

  it("finds a student by exact email in any letter case, and by exact BBU student ID", async () => {
    expect(ids(await findStudentsAction("s1@example.com"))).toEqual([w.s1]);
    expect(ids(await findStudentsAction("  S1@EXAMPLE.COM "))).toEqual([w.s1]);
    expect(ids(await findStudentsAction("BBU-bbu1"))).toEqual([w.bbu]);
  });

  it("returns exactly the summary fields", async () => {
    const result = await findStudentsAction("BBU-bbu1");
    expect(result).toEqual({
      ok: true,
      data: [{ id: w.bbu, name: "BBU bbu1", email: "bbu1@example.com", studentType: "BBU", systemStudentId: expect.stringMatching(/^EDU-BBU-\d{4}-\d{6}$/), universityStudentId: "BBU-bbu1" }],
    });
  });

  it.each([
    ["a part of an email", "s1@example"],
    ["a name", "Student s1"],
    ["the BBU ID in the wrong letter case", "bbu-bbu1"],
    ["a part of a BBU ID", "BBU-bbu"],
    ["a wildcard", "%"],
    ["an administrator's email", "adm1@example.com"],
  ])("finds nothing for %s (no partial search, never an administrator)", async (_label, query) => {
    expect(await findStudentsAction(query)).toEqual({ ok: true, data: [] });
  });

  it("reports a blank, non-string or over-long search as invalid, with a translation key", async () => {
    expect(await findStudentsAction("")).toEqual(fail("VALIDATION", { query: "required" }));
    expect(await findStudentsAction("   ")).toEqual(fail("VALIDATION", { query: "required" }));
    expect(await findStudentsAction(5)).toEqual(fail("VALIDATION", { query: "required" }));
    expect(await findStudentsAction("x".repeat(255))).toEqual(fail("VALIDATION", { query: "tooLong" }));
  });
});

// --- failures and what leaves the server -------------------------------------------------------------------------------

describe("unexpected failures and the shape of results", () => {
  it("reports UNKNOWN, and logs only the error type, when something unexpected fails", async () => {
    signInAs(w.s1);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    // The authorization check is the first database read of every student action.
    vi.spyOn(prisma.user, "findUnique").mockRejectedValueOnce(new Error("connection details: secret-host"));

    expect(await registerForSectionAction({ sectionId: w.secB })).toEqual(fail("UNKNOWN"));

    expect(log).toHaveBeenCalledTimes(1);
    const logged = JSON.stringify(log.mock.calls);
    expect(logged).not.toContain("secret-host");
    expect(logged).not.toContain(w.s1);
    expect(logged).not.toContain(w.secB);
    expect(await rows()).toHaveLength(0);
  });

  it("returns results that survive serialization unchanged (strings, numbers, booleans and null only)", async () => {
    signInAs("adm1");
    const registered = await adminRegisterStudentAction({ studentId: w.s1, sectionId: w.secB });
    const refused = await adminRegisterStudentAction({ studentId: w.s1, sectionId: w.secB });
    const search = await findStudentsAction("s1@example.com");
    signInAs(w.s2);
    const mine = await registerForSectionAction({ sectionId: w.secC });
    for (const result of [registered, refused, search, mine]) expect(JSON.parse(JSON.stringify(result))).toEqual(result);
  });

  it("returns an error result with only a code (and field errors when there are some)", async () => {
    signInAs(w.s1);
    const refused = await registerForSectionAction({ sectionId: w.secDraft });
    expect(Object.keys(refused).sort()).toEqual(["error", "ok"]);
    expect(Object.keys((refused as Failure).error)).toEqual(["code"]);
    const invalid = await registerForSectionAction({});
    expect(Object.keys((invalid as Failure).error).sort()).toEqual(["code", "fieldErrors"]);
  });

  it("never lets one student see another's registration through any student action", async () => {
    signInAs(w.s2);
    const theirs = await registerForSectionAction({ sectionId: w.secB });
    signInAs(w.s1);
    const results = [
      await registerForSectionAction({ sectionId: w.secB }),
      await cancelMyRegistrationAction((theirs as { data: { id: string } }).data.id),
    ];
    for (const result of results) expect(JSON.stringify(result)).not.toMatch(/s2@example|Student s2/);
  });
});
