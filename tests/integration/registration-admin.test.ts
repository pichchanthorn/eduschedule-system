import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import {
  adminCancelRegistration,
  adminRegisterStudent,
  findStudents,
  getSectionRoster,
  listEnrollmentOverview,
} from "@/features/registration/admin";
import { RegistrationError } from "@/features/registration/errors";
import {
  cancelMyRegistration,
  listMyRegistrations,
  registerForSection,
  type RegistrationOptions,
} from "@/features/registration/registrations";
import { prisma } from "@/server/db";
import { assertConnectedToTestDatabase } from "../support/db-name";
import {
  buildWorld,
  createStudent,
  fixedClock,
  NOW,
  plusMs,
  resetRegistrationData,
  T1_CLOSES,
  T1_OPENS,
  type World,
} from "../support/registration-fixtures";

// Runs against the real _test database only. The data layer takes a fixed clock, so no test depends on the
// real time, and nothing here sleeps.

let w: World;
const at = (moment: Date): RegistrationOptions => ({ clock: fixedClock(moment) });
const ctx = at(NOW);

beforeAll(async () => {
  await assertConnectedToTestDatabase(prisma);
});

beforeEach(async () => {
  await resetRegistrationData();
  w = await buildWorld();
});

/** "OK" when the call succeeds, otherwise the RegistrationError code (or THROWN:... for anything else). */
async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    return "OK";
  } catch (error) {
    return error instanceof RegistrationError ? error.code : `THROWN:${error instanceof Error ? error.message : String(error)}`;
  }
}

const rows = (where: Prisma.RegistrationWhereInput = {}) => prisma.registration.findMany({ where, orderBy: { registeredAt: "asc" } });

async function createPendingAdmin() {
  return prisma.user.create({
    data: { id: "adm-pending", name: "Pending Admin", email: "adm-pending@example.com", role: "ADMIN", studentType: null, mustChangePassword: true },
  });
}

// --- authorization ---------------------------------------------------------------------------------------

describe("authorization: every admin function", () => {
  it.each([
    ["a student", () => "s1"],
    ["an unknown user", () => "ghost"],
    ["an administrator who still has a temporary password", () => "adm-pending"],
  ])("refuses %s, and writes nothing", async (_label, actor) => {
    await createPendingAdmin();
    const id = actor();
    expect(await codeOf(adminRegisterStudent(id, { studentId: w.s2, sectionId: w.secB }, ctx))).toBe("FORBIDDEN");
    expect(await codeOf(adminCancelRegistration(id, "anything", ctx))).toBe("FORBIDDEN");
    expect(await codeOf(getSectionRoster(id, w.secB, ctx))).toBe("FORBIDDEN");
    expect(await codeOf(listEnrollmentOverview(id))).toBe("FORBIDDEN");
    expect(await codeOf(findStudents(id, "s2@example.com"))).toBe("FORBIDDEN");
    expect(await rows()).toHaveLength(0);
  });

  it("checks authorization before validation: bad input from a student reveals nothing but FORBIDDEN", async () => {
    expect(await codeOf(adminRegisterStudent("s1", {}, ctx))).toBe("FORBIDDEN");
    expect(await codeOf(findStudents("s1", ""))).toBe("FORBIDDEN");
    expect(await codeOf(getSectionRoster("s1", null, ctx))).toBe("FORBIDDEN");
  });
});

// --- registering a student -------------------------------------------------------------------------------

describe("adminRegisterStudent", () => {
  it("registers the student with the administrator recorded as the registrar", async () => {
    const dto = await adminRegisterStudent(w.admin, { studentId: w.s1, sectionId: w.secB }, ctx);

    const all = await rows();
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({
      id: dto.id,
      studentId: w.s1,
      sectionId: w.secB,
      courseId: w.c1,
      termId: w.t1,
      status: "ACTIVE",
      source: "ADMIN",
      registeredById: w.admin, // the administrator, not the student
      cancelledAt: null,
      cancelledById: null,
      cancelReason: null,
    });
    expect(all[0]!.registeredAt.toISOString()).toBe(NOW.toISOString());
  });

  it("returns the details an administrator needs, and exactly those", async () => {
    const dto = await adminRegisterStudent(w.admin, { studentId: w.s1, sectionId: w.secB }, ctx);
    expect(Object.keys(dto).sort()).toEqual(
      ["cancelReason", "cancelledAt", "cancelledBy", "id", "registeredAt", "registeredBy", "section", "source", "status", "student"].sort(),
    );
    expect(dto).toMatchObject({
      status: "ACTIVE",
      source: "ADMIN",
      cancelledAt: null,
      cancelledBy: null,
      cancelReason: null,
      registeredBy: { id: w.admin, name: "Test Admin" },
      student: { id: w.s1, email: "s1@example.com", studentType: "EXTERNAL", systemStudentId: expect.stringMatching(/^EDU-EXT-\d{4}-\d{6}$/), universityStudentId: null },
      section: { id: w.secB, sectionCode: "B", status: "PUBLISHED" },
    });
    expect(Object.keys(dto.student).sort()).toEqual(["email", "id", "name", "studentType", "systemStudentId", "universityStudentId"]);
  });

  it("shows the student the registration as theirs, made by an administrator, and the student can cancel it", async () => {
    const dto = await adminRegisterStudent(w.admin, { studentId: w.s1, sectionId: w.secB }, ctx);
    const [mine] = await listMyRegistrations(w.s1, ctx);
    expect(mine).toMatchObject({ id: dto.id, source: "ADMIN", status: "ACTIVE", canCancel: true });
    expect(await codeOf(cancelMyRegistration(w.s1, dto.id, ctx))).toBe("OK");
  });

  it("registers a BBU student and a student who still has a temporary password", async () => {
    expect(await codeOf(adminRegisterStudent(w.admin, { studentId: w.bbu, sectionId: w.secB }, ctx))).toBe("OK");
    expect(await codeOf(adminRegisterStudent(w.admin, { studentId: w.pending, sectionId: w.secB }, ctx))).toBe("OK");
    expect(await rows({ status: "ACTIVE" })).toHaveLength(2);
  });

  it("ignores a source, registrar or status a client tries to send", async () => {
    await adminRegisterStudent(w.admin, { studentId: w.s1, sectionId: w.secB, source: "STUDENT", registeredById: w.s1, status: "CANCELLED" }, ctx);
    expect((await rows())[0]).toMatchObject({ source: "ADMIN", registeredById: w.admin, status: "ACTIVE" });
  });

  describe("the student", () => {
    it.each([
      ["an unknown id", "no-such-user"],
      ["an administrator", "adm1"],
    ])("refuses %s with the same 'invalidChoice' error, revealing nothing about accounts", async (_label, studentId) => {
      const error = await adminRegisterStudent(w.admin, { studentId, sectionId: w.secB }, ctx).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(RegistrationError);
      expect((error as RegistrationError).code).toBe("VALIDATION");
      expect((error as RegistrationError).fieldErrors).toEqual({ studentId: "invalidChoice" });
      expect(await rows()).toHaveLength(0);
    });
  });

  describe("validation", () => {
    it.each([
      ["no student id", { sectionId: "x" }],
      ["no section id", { studentId: "s1" }],
      ["input that is not an object", "abc"],
      ["null", null],
    ])("rejects %s", async (_label, input) => {
      expect(await codeOf(adminRegisterStudent(w.admin, input, ctx))).toBe("VALIDATION");
      expect(await rows()).toHaveLength(0);
    });

    it("reports an unknown section as NOT_FOUND and writes nothing", async () => {
      expect(await codeOf(adminRegisterStudent(w.admin, { studentId: w.s1, sectionId: "no-such-section" }, ctx))).toBe("NOT_FOUND");
      expect(await rows()).toHaveLength(0);
    });
  });

  describe("the registration window does not apply to an administrator", () => {
    it.each<[string, Date]>([
      ["one millisecond before it opens", plusMs(T1_OPENS, -1)],
      ["at the exact closing instant", T1_CLOSES],
      ["long after it closes", new Date("2030-01-01T00:00:00.000Z")],
    ])("registers %s", async (_label, moment) => {
      expect(await codeOf(adminRegisterStudent(w.admin, { studentId: w.s1, sectionId: w.secB }, at(moment)))).toBe("OK");
    });

    it("registers into a section whose term has not opened yet, and one whose term has long closed", async () => {
      expect(await codeOf(adminRegisterStudent(w.admin, { studentId: w.s1, sectionId: w.secFuture }, ctx))).toBe("OK");
      expect(await codeOf(adminRegisterStudent(w.admin, { studentId: w.s2, sectionId: w.secClosed }, ctx))).toBe("OK");
    });
  });

  describe("nothing else is bypassed", () => {
    it("refuses a draft section and a cancelled section", async () => {
      expect(await codeOf(adminRegisterStudent(w.admin, { studentId: w.s1, sectionId: w.secDraft }, ctx))).toBe("SECTION_NOT_OPEN");
      expect(await codeOf(adminRegisterStudent(w.admin, { studentId: w.s1, sectionId: w.secCancelled }, ctx))).toBe("SECTION_NOT_OPEN");
      expect(await rows()).toHaveLength(0);
    });

    it("refuses a full section, even outside the registration window", async () => {
      await adminRegisterStudent(w.admin, { studentId: w.s1, sectionId: w.secA }, ctx);
      await adminRegisterStudent(w.admin, { studentId: w.s2, sectionId: w.secA }, ctx);
      expect(await codeOf(adminRegisterStudent(w.admin, { studentId: w.s3, sectionId: w.secA }, at(new Date("2030-01-01T00:00:00.000Z"))))).toBe(
        "SECTION_FULL",
      );
      expect(await rows({ sectionId: w.secA, status: "ACTIVE" })).toHaveLength(2);
    });

    it("refuses a second registration in the same section", async () => {
      await adminRegisterStudent(w.admin, { studentId: w.s1, sectionId: w.secB }, ctx);
      expect(await codeOf(adminRegisterStudent(w.admin, { studentId: w.s1, sectionId: w.secB }, ctx))).toBe("ALREADY_REGISTERED");
      // also when the student registered themself
      await registerForSection(w.s2, { sectionId: w.secB }, ctx);
      expect(await codeOf(adminRegisterStudent(w.admin, { studentId: w.s2, sectionId: w.secB }, ctx))).toBe("ALREADY_REGISTERED");
      expect(await rows()).toHaveLength(2);
    });

    it("refuses another section of the same course in the same term", async () => {
      await adminRegisterStudent(w.admin, { studentId: w.s1, sectionId: w.secB }, ctx);
      expect(await codeOf(adminRegisterStudent(w.admin, { studentId: w.s1, sectionId: w.secA }, ctx))).toBe("SAME_COURSE_REGISTERED");
      expect(await rows()).toHaveLength(1);
    });

    it("a cancelled registration frees both the seat and the course slot", async () => {
      const first = await adminRegisterStudent(w.admin, { studentId: w.s1, sectionId: w.secB }, ctx);
      await adminCancelRegistration(w.admin, first.id, ctx);
      expect(await codeOf(adminRegisterStudent(w.admin, { studentId: w.s1, sectionId: w.secA }, ctx))).toBe("OK");
    });
  });
});

// --- cancelling a registration ---------------------------------------------------------------------------

describe("adminCancelRegistration", () => {
  it("cancels a registration and keeps it as history, with the administrator recorded", async () => {
    const registered = await registerForSection(w.s1, { sectionId: w.secB }, ctx);
    const later = plusMs(NOW, 60_000);
    const dto = await adminCancelRegistration(w.admin, registered.id, at(later));

    expect(dto).toMatchObject({
      id: registered.id,
      status: "CANCELLED",
      cancelReason: "ADMIN",
      cancelledBy: { id: w.admin, name: "Test Admin" },
      registeredBy: { id: w.s1 },
      source: "STUDENT",
    });
    const [row] = await rows();
    expect(row).toMatchObject({ id: registered.id, status: "CANCELLED", cancelReason: "ADMIN", cancelledById: w.admin });
    expect(row!.cancelledAt!.toISOString()).toBe(later.toISOString());
    expect(await rows()).toHaveLength(1); // not deleted
  });

  it("can cancel at any time, also after the registration window has closed (a student could not)", async () => {
    const registered = await registerForSection(w.s1, { sectionId: w.secB }, ctx);
    expect(await codeOf(cancelMyRegistration(w.s1, registered.id, at(T1_CLOSES)))).toBe("CANCELLATION_CLOSED");
    expect(await codeOf(adminCancelRegistration(w.admin, registered.id, at(T1_CLOSES)))).toBe("OK");
  });

  it("frees the seat for someone else", async () => {
    const a = await adminRegisterStudent(w.admin, { studentId: w.s1, sectionId: w.secA }, ctx);
    await adminRegisterStudent(w.admin, { studentId: w.s2, sectionId: w.secA }, ctx);
    expect(await codeOf(adminRegisterStudent(w.admin, { studentId: w.s3, sectionId: w.secA }, ctx))).toBe("SECTION_FULL");
    await adminCancelRegistration(w.admin, a.id, ctx);
    expect(await codeOf(adminRegisterStudent(w.admin, { studentId: w.s3, sectionId: w.secA }, ctx))).toBe("OK");
  });

  it("refuses to cancel twice, and does not change the first cancellation", async () => {
    const registered = await registerForSection(w.s1, { sectionId: w.secB }, ctx);
    await adminCancelRegistration(w.admin, registered.id, at(plusMs(NOW, 1_000)));
    expect(await codeOf(adminCancelRegistration(w.admin, registered.id, at(plusMs(NOW, 5_000))))).toBe("REGISTRATION_NOT_ACTIVE");
    expect((await rows())[0]!.cancelledAt!.toISOString()).toBe(plusMs(NOW, 1_000).toISOString());
  });

  it("treats an unknown id and a malformed id alike: NOT_FOUND", async () => {
    expect(await codeOf(adminCancelRegistration(w.admin, "no-such-registration", ctx))).toBe("NOT_FOUND");
    for (const bad of [null, undefined, 5, "", "   ", {}]) {
      expect(await codeOf(adminCancelRegistration(w.admin, bad, ctx))).toBe("NOT_FOUND");
    }
  });
});

// --- roster and overview ---------------------------------------------------------------------------------

describe("getSectionRoster", () => {
  async function seedRoster() {
    // secA (capacity 2): s1 registers and then cancels, s2 is registered by an administrator, s3 registers.
    const first = await registerForSection(w.s1, { sectionId: w.secA }, at(plusMs(NOW, 1_000)));
    await adminCancelRegistration(w.admin, first.id, at(plusMs(NOW, 2_000)));
    const second = await adminRegisterStudent(w.admin, { studentId: w.s2, sectionId: w.secA }, at(plusMs(NOW, 3_000)));
    const third = await registerForSection(w.s3, { sectionId: w.secA }, at(plusMs(NOW, 4_000)));
    return { first, second, third };
  }

  it("lists active registrations first and the history after, each newest first, with the count taken from the rows", async () => {
    const { first, second, third } = await seedRoster();
    const roster = await getSectionRoster(w.admin, w.secA, ctx);

    expect(roster.registrations.map((r) => r.id)).toEqual([third.id, second.id, first.id]);
    expect(roster.registrations.map((r) => r.status)).toEqual(["ACTIVE", "ACTIVE", "CANCELLED"]);
    expect(roster.section).toMatchObject({
      id: w.secA,
      sectionCode: "A",
      status: "PUBLISHED",
      capacity: 2,
      activeRegistrations: 2,
      seatsRemaining: 0,
      windowState: "OPEN",
    });
    expect(roster.section.activeRegistrations).toBe(roster.registrations.filter((r) => r.status === "ACTIVE").length);
  });

  it("shows who registered, who cancelled and why, for every row", async () => {
    const { first, second, third } = await seedRoster();
    const byId = Object.fromEntries((await getSectionRoster(w.admin, w.secA, ctx)).registrations.map((r) => [r.id, r]));

    expect(byId[third.id]).toMatchObject({ source: "STUDENT", registeredBy: { id: w.s3 }, student: { id: w.s3 }, cancelledBy: null });
    expect(byId[second.id]).toMatchObject({ source: "ADMIN", registeredBy: { id: w.admin }, student: { id: w.s2 }, cancelledBy: null });
    expect(byId[first.id]).toMatchObject({ source: "STUDENT", cancelReason: "ADMIN", cancelledBy: { id: w.admin }, student: { id: w.s1 } });
  });

  it("states the registration window at the given moment and the section's exact window", async () => {
    const open = await getSectionRoster(w.admin, w.secB, ctx);
    expect(open.section.windowState).toBe("OPEN");
    expect(open.section.registrationOpensAt).toBe(T1_OPENS.toISOString());
    expect(open.section.registrationClosesAt).toBe(T1_CLOSES.toISOString());
    expect((await getSectionRoster(w.admin, w.secB, at(T1_CLOSES))).section.windowState).toBe("CLOSED");
    expect((await getSectionRoster(w.admin, w.secFuture, ctx)).section.windowState).toBe("NOT_OPEN_YET");
  });

  it("returns an empty roster for a section nobody joined, and the roster of a draft or cancelled section", async () => {
    expect((await getSectionRoster(w.admin, w.secC, ctx)).registrations).toEqual([]);
    expect((await getSectionRoster(w.admin, w.secDraft, ctx)).section.status).toBe("DRAFT");
    expect((await getSectionRoster(w.admin, w.secCancelled, ctx)).section.status).toBe("CANCELLED");
  });

  it("does not include other sections' registrations", async () => {
    await seedRoster();
    await registerForSection(w.s1, { sectionId: w.secC }, ctx);
    expect((await getSectionRoster(w.admin, w.secC, ctx)).registrations).toHaveLength(1);
  });

  it("reports an unknown or malformed section id as NOT_FOUND", async () => {
    expect(await codeOf(getSectionRoster(w.admin, "no-such-section", ctx))).toBe("NOT_FOUND");
    for (const bad of [null, undefined, 5, "", {}]) expect(await codeOf(getSectionRoster(w.admin, bad, ctx))).toBe("NOT_FOUND");
  });
});

describe("listEnrollmentOverview", () => {
  it("lists every section, newest term first, then course code and section code", async () => {
    const overview = await listEnrollmentOverview(w.admin);
    expect(overview.map((r) => r.sectionId)).toEqual([w.secFuture, w.secA, w.secB, w.secDraft, w.secC, w.secCancelled, w.secClosed]);
  });

  it("counts active and cancelled registrations and the seats left", async () => {
    const a = await registerForSection(w.s1, { sectionId: w.secA }, ctx);
    await registerForSection(w.s2, { sectionId: w.secA }, ctx);
    await adminCancelRegistration(w.admin, a.id, ctx);
    await registerForSection(w.s3, { sectionId: w.secA }, ctx);

    const byId = Object.fromEntries((await listEnrollmentOverview(w.admin)).map((r) => [r.sectionId, r]));
    expect(byId[w.secA]).toMatchObject({ capacity: 2, activeRegistrations: 2, cancelledRegistrations: 1, seatsRemaining: 0, status: "PUBLISHED" });
    expect(byId[w.secB]).toMatchObject({ capacity: 30, activeRegistrations: 0, cancelledRegistrations: 0, seatsRemaining: 30 });
    expect(byId[w.secDraft]).toMatchObject({ status: "DRAFT", activeRegistrations: 0 });
    expect(byId[w.secCancelled]).toMatchObject({ status: "CANCELLED" });
  });

  it("filters by term, and an unknown term matches nothing", async () => {
    const overview = await listEnrollmentOverview(w.admin, { termId: w.t1 });
    expect(overview.map((r) => r.sectionId)).toEqual([w.secA, w.secB, w.secDraft, w.secC, w.secCancelled]);
    expect(await listEnrollmentOverview(w.admin, { termId: "no-such-term" })).toEqual([]);
  });

  it("counts a filtered term's registrations only", async () => {
    await registerForSection(w.s1, { sectionId: w.secB }, ctx);
    await adminRegisterStudent(w.admin, { studentId: w.s2, sectionId: w.secFuture }, ctx);
    const future = await listEnrollmentOverview(w.admin, { termId: w.tFuture });
    expect(future).toHaveLength(1);
    expect(future[0]).toMatchObject({ sectionId: w.secFuture, activeRegistrations: 1 });
  });

  it("exposes only the overview fields", async () => {
    const [first] = await listEnrollmentOverview(w.admin);
    expect(Object.keys(first!).sort()).toEqual(
      ["activeRegistrations", "cancelledRegistrations", "capacity", "course", "sectionCode", "sectionId", "seatsRemaining", "status", "term"].sort(),
    );
  });
});

// --- finding a student -----------------------------------------------------------------------------------

describe("findStudents: exact matches only", () => {
  const ids = (found: { id: string }[]) => found.map((s) => s.id);

  it("finds a student by email, whatever the letter case", async () => {
    expect(ids(await findStudents(w.admin, "s1@example.com"))).toEqual([w.s1]);
    expect(ids(await findStudents(w.admin, "S1@EXAMPLE.COM"))).toEqual([w.s1]);
    expect(ids(await findStudents(w.admin, "  s1@example.com  "))).toEqual([w.s1]);
  });

  it("finds a student by the EduSchedule ID (any letter case) or by a legacy ID, exactly", async () => {
    const sys = (await prisma.user.findUniqueOrThrow({ where: { id: w.s1 } })).systemStudentId!;
    expect(ids(await findStudents(w.admin, sys))).toEqual([w.s1]);
    expect(ids(await findStudents(w.admin, sys.toLowerCase()))).toEqual([w.s1]);
    expect(await findStudents(w.admin, sys.slice(0, -1))).toEqual([]); // not a partial match
    await prisma.user.create({ data: { id: "legacy", name: "Old Timer", email: "old@example.com", role: "STUDENT", studentType: "EXTERNAL", studentCode: "EXT-2025-0042", externalStudentId: "EXT-2025-0042" } });
    expect(ids(await findStudents(w.admin, "EXT-2025-0042"))).toEqual(["legacy"]);
  });

  it("finds a student by University ID, exactly, with the letter case as stored", async () => {
    expect(ids(await findStudents(w.admin, "BBU-bbu1"))).toEqual([w.bbu]);
    expect(await findStudents(w.admin, "bbu-bbu1")).toEqual([]); // wrong case: not a match
    expect(await findStudents(w.admin, "BBU-BBU1")).toEqual([]);
  });

  it("returns exactly the summary fields", async () => {
    const [bbu] = await findStudents(w.admin, "BBU-bbu1");
    expect(Object.keys(bbu!).sort()).toEqual(["email", "id", "name", "studentType", "systemStudentId", "universityStudentId"]);
    expect(bbu).toMatchObject({ id: w.bbu, studentType: "BBU", universityStudentId: "BBU-bbu1", email: "bbu1@example.com" });
  });

  it.each([
    ["a part of an email", "s1@example"],
    ["the start of an email", "s1@"],
    ["the name part only", "s1"],
    ["the domain only", "example.com"],
    ["a part of a BBU ID", "BBU-bbu"],
    ["a name", "Student s1"],
    ["a percent sign", "%"],
    ["an underscore pattern", "s_@example.com"],
    ["a wildcard", "s%@example.com"],
    ["a part of an EduSchedule ID", "EDU-EXT"],
    ["an EduSchedule ID wildcard", "EDU-%"],
    ["a regular expression", ".*"],
  ])("never matches %s (no partial search)", async (_label, query) => {
    expect(await findStudents(w.admin, query)).toEqual([]);
  });

  it("never returns an administrator, even by their exact email", async () => {
    expect(await findStudents(w.admin, "adm1@example.com")).toEqual([]);
  });

  it("returns both when one text is one student's email and another student's BBU ID, ordered by name", async () => {
    await createStudent("zed");
    await prisma.user.create({
      data: {
        id: "amy", name: "Amy BBU", email: "amy@example.com", role: "STUDENT", studentType: "BBU",
        universityStudentId: "zed@example.com", bbuVerifiedAt: new Date("2026-11-01T00:00:00.000Z"), bbuVerifiedById: w.admin,
      },
    });
    expect(ids(await findStudents(w.admin, "zed@example.com"))).toEqual(["amy", "zed"]); // "Amy BBU" before "Student zed"
  });

  it("reports blank, non-string and over-long searches as invalid", async () => {
    for (const bad of ["", "   ", null, undefined, 5, {}, "x".repeat(255)]) {
      expect(await codeOf(findStudents(w.admin, bad))).toBe("VALIDATION");
    }
  });
});
