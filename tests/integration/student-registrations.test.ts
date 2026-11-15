import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  adminCancelRegistration,
  adminChangeSection,
  adminRegisterStudent,
  getSectionRoster,
  listSectionChoices,
  listStudentRegistrations,
} from "@/features/registration/admin";
import { RegistrationError } from "@/features/registration/errors";
import { cancelMyRegistration, registerForSection, type RegistrationOptions } from "@/features/registration/registrations";
import { cancelSection } from "@/features/catalog/sections";
import { prisma } from "@/server/db";
import { assertConnectedToTestDatabase } from "../support/db-name";
import {
  buildWorld,
  createSection,
  fixedClock,
  insertActiveRegistration,
  NOW,
  resetRegistrationData,
  type World,
} from "../support/registration-fixtures";

// Registration management from a student's profile, against the real eduschedule_test database: adding, cancelling
// and changing a section as an administrator, the records and notifications those leave, suspension, and the rules
// an administrator cannot bypass. Every call uses a fixed clock, so nothing depends on the real time.

let w: World;
const ctx: RegistrationOptions = { clock: fixedClock(NOW) };

beforeAll(async () => {
  await assertConnectedToTestDatabase(prisma);
});

beforeEach(async () => {
  await resetRegistrationData();
  w = await buildWorld();
});

async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    return "OK";
  } catch (error) {
    return error instanceof RegistrationError ? error.code : `THROWN:${error instanceof Error ? error.message : String(error)}`;
  }
}

const suspend = (id: string) =>
  prisma.user.update({ where: { id }, data: { accountStatus: "SUSPENDED", suspendedAt: new Date(NOW), suspensionReason: "POLICY_VIOLATION" } });

// The fixed clock gives records made in one test the same time, so these are ordered by type (enum order) to stay deterministic.
const activities = (studentId: string) => prisma.studentActivity.findMany({ where: { studentId }, orderBy: [{ createdAt: "asc" }, { type: "asc" }] });
const notices = (studentId: string) => prisma.notification.findMany({ where: { studentId }, orderBy: [{ createdAt: "asc" }, { type: "asc" }] });

/** s1 registered in secA through the real admin function. */
const placeInA = (studentId = w.s1) => adminRegisterStudent(w.admin, { studentId, sectionId: w.secA }, ctx);

describe("adding a registration (administrator)", () => {
  it("registers the student, records who did it, and tells the student", async () => {
    const dto = await placeInA();
    expect(dto.status).toBe("ACTIVE");
    expect(dto.source).toBe("ADMIN");

    const log = await activities(w.s1);
    expect(log.map((a) => a.type)).toEqual(["REGISTRATION_ADDED"]);
    expect(log[0]!.actorId).toBe(w.admin);
    expect(log[0]!.details).toMatchObject({ registrationId: dto.id, sectionId: w.secA, courseCode: "C-1", sectionCode: "A", source: "ADMIN" });

    const list = await notices(w.s1);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ type: "REGISTRATION_SUCCESS", category: "REGISTRATION", priority: "MEDIUM", relatedKind: "registration", relatedId: dto.id });
    expect(list[0]!.readAt).toBeNull();
    expect(list[0]!.messageEn).toContain("C-1");
    expect(list[0]!.messageKm).toContain("C-1");
  });

  it("an administrator may register after the window closed, but the student may not", async () => {
    expect(await codeOf(registerForSection(w.s1, { sectionId: w.secClosed }, ctx))).toBe("REGISTRATION_CLOSED");
    expect(await codeOf(adminRegisterStudent(w.admin, { studentId: w.s1, sectionId: w.secClosed }, ctx))).toBe("OK");
  });

  it("an administrator cannot bypass capacity, duplicates, or a section that is not published", async () => {
    await placeInA(w.s1);
    await placeInA(w.s2); // secA now has 2 of 2
    expect(await codeOf(adminRegisterStudent(w.admin, { studentId: w.s3, sectionId: w.secA }, ctx))).toBe("SECTION_FULL");
    expect(await codeOf(adminRegisterStudent(w.admin, { studentId: w.s1, sectionId: w.secA }, ctx))).toBe("ALREADY_REGISTERED");
    expect(await codeOf(adminRegisterStudent(w.admin, { studentId: w.s1, sectionId: w.secB }, ctx))).toBe("SAME_COURSE_REGISTERED");
    expect(await codeOf(adminRegisterStudent(w.admin, { studentId: w.s3, sectionId: w.secDraft }, ctx))).toBe("SECTION_NOT_OPEN");
    expect(await codeOf(adminRegisterStudent(w.admin, { studentId: w.s3, sectionId: w.secCancelled }, ctx))).toBe("SECTION_NOT_OPEN");
    // The refusals wrote nothing for the students who were refused.
    expect(await activities(w.s3)).toEqual([]);
    expect(await notices(w.s3)).toEqual([]);
  });

  it("a student registering for themself leaves a record and a notice too", async () => {
    const dto = await registerForSection(w.s1, { sectionId: w.secC }, ctx);
    const log = await activities(w.s1);
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ type: "REGISTRATION_ADDED", actorId: w.s1 });
    expect(log[0]!.details).toMatchObject({ source: "STUDENT", registrationId: dto.id });
    expect((await notices(w.s1)).map((n) => n.type)).toEqual(["REGISTRATION_SUCCESS"]);
  });
});

describe("cancelling a registration", () => {
  it("an administrator's cancellation is kept as history, recorded, and the student is told", async () => {
    const reg = await placeInA();
    const cancelled = await adminCancelRegistration(w.admin, reg.id, ctx);
    expect(cancelled.status).toBe("CANCELLED");
    expect(cancelled.cancelReason).toBe("ADMIN");
    expect(await prisma.registration.count({ where: { studentId: w.s1 } })).toBe(1); // never deleted

    const log = await activities(w.s1);
    expect(log.map((a) => a.type)).toEqual(["REGISTRATION_ADDED", "REGISTRATION_CANCELLED"]);
    expect(log[1]).toMatchObject({ actorId: w.admin, reason: "ADMIN" });
    const list = await notices(w.s1);
    // Same moment under the fixed clock, so they come back in enum order (SUCCESS is declared before CANCELLED).
    expect(list.map((n) => n.type)).toEqual(["REGISTRATION_SUCCESS", "REGISTRATION_CANCELLED"]);
    expect(list[1]!.messageEn).toContain("administrator");
  });

  it("a student's own cancellation is recorded with the student as the actor", async () => {
    const reg = await registerForSection(w.s1, { sectionId: w.secC }, ctx);
    await cancelMyRegistration(w.s1, reg.id, ctx);
    const log = await activities(w.s1);
    expect(log.map((a) => a.type)).toEqual(["REGISTRATION_ADDED", "REGISTRATION_CANCELLED"]);
    expect(log[1]).toMatchObject({ actorId: w.s1, reason: "STUDENT" });
  });

  it("cancelling a section cancels each registration in it and tells each student, with a High priority notice", async () => {
    const a = await placeInA(w.s1);
    const b = await placeInA(w.s2);
    await cancelSection(w.admin, w.secA, ctx);

    for (const [studentId, regId] of [[w.s1, a.id], [w.s2, b.id]] as const) {
      const reg = await prisma.registration.findUniqueOrThrow({ where: { id: regId } });
      expect(reg).toMatchObject({ status: "CANCELLED", cancelReason: "SECTION_CANCELLED" });
      const list = (await notices(studentId)).filter((n) => n.type === "SECTION_CANCELLED");
      expect(list).toHaveLength(1);
      expect(list[0]).toMatchObject({ priority: "HIGH", category: "SECTION", relatedId: regId });
      const log = (await activities(studentId)).filter((x) => x.type === "REGISTRATION_CANCELLED");
      expect(log).toHaveLength(1);
      expect(log[0]).toMatchObject({ actorId: w.admin, reason: "SECTION_CANCELLED" });
    }
  });
});

describe("suspension and registrations", () => {
  it("a suspended student cannot be registered, cannot register, and cannot cancel; nothing is lost", async () => {
    const reg = await placeInA(w.s1);
    await suspend(w.s1);

    expect(await codeOf(adminRegisterStudent(w.admin, { studentId: w.s1, sectionId: w.secC }, ctx))).toBe("STUDENT_SUSPENDED");
    expect(await codeOf(registerForSection(w.s1, { sectionId: w.secC }, ctx))).toBe("STUDENT_SUSPENDED");
    expect(await codeOf(cancelMyRegistration(w.s1, reg.id, ctx))).toBe("STUDENT_SUSPENDED");

    // The existing registration and its seat are untouched.
    const roster = await getSectionRoster(w.admin, w.secA, ctx);
    expect(roster.section.activeRegistrations).toBe(1);
    expect(roster.section.seatsRemaining).toBe(1);
    expect((await prisma.registration.findUniqueOrThrow({ where: { id: reg.id } })).status).toBe("ACTIVE");
  });

  it("an administrator can still cancel a suspended student's registration", async () => {
    const reg = await placeInA(w.s1);
    await suspend(w.s1);
    expect(await codeOf(adminCancelRegistration(w.admin, reg.id, ctx))).toBe("OK");
  });

  it("a suspended student cannot be moved to another section", async () => {
    const reg = await placeInA(w.s1);
    await suspend(w.s1);
    expect(await codeOf(adminChangeSection(w.admin, reg.id, { newSectionId: w.secB, reason: "OTHER" }, ctx))).toBe("STUDENT_SUSPENDED");
    expect((await prisma.registration.findUniqueOrThrow({ where: { id: reg.id } })).status).toBe("ACTIVE");
  });
});

describe("changing a section", () => {
  it("moves the student atomically, keeps the history, and records the reason, note and both sections", async () => {
    const old = await placeInA();
    const moved = await adminChangeSection(w.admin, old.id, { newSectionId: w.secB, reason: "SCHEDULE_CONFLICT", note: "Works on Tuesdays" }, ctx);

    expect(moved.status).toBe("ACTIVE");
    expect(moved.section.id).toBe(w.secB);
    expect(moved.registeredBy.id).toBe(w.admin);

    const before = await prisma.registration.findUniqueOrThrow({ where: { id: old.id } });
    expect(before).toMatchObject({ status: "CANCELLED", cancelReason: "ADMIN", cancelledById: w.admin });
    const after = await prisma.registration.findUniqueOrThrow({ where: { id: moved.id } });
    expect(after.previousRegistrationId).toBe(old.id);

    // Exactly one active registration; the seat moved with the student.
    expect(await prisma.registration.count({ where: { studentId: w.s1, status: "ACTIVE" } })).toBe(1);
    expect((await getSectionRoster(w.admin, w.secA, ctx)).section.activeRegistrations).toBe(0);
    expect((await getSectionRoster(w.admin, w.secB, ctx)).section.activeRegistrations).toBe(1);

    const log = (await activities(w.s1)).filter((a) => a.type === "SECTION_CHANGED");
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ actorId: w.admin, reason: "SCHEDULE_CONFLICT" });
    expect(log[0]!.details).toMatchObject({
      note: "Works on Tuesdays",
      before: { sectionId: w.secA, sectionCode: "A" },
      after: { sectionId: w.secB, sectionCode: "B" },
    });

    const notice = (await notices(w.s1)).filter((n) => n.type === "SECTION_CHANGED");
    expect(notice).toHaveLength(1);
    expect(notice[0]).toMatchObject({ category: "SECTION", relatedId: moved.id });
    expect(notice[0]!.messageEn).toContain("A");
    // No separate "registration cancelled" / "registration successful" notice for the move itself.
    expect((await notices(w.s1)).map((n) => n.type)).toEqual(["REGISTRATION_SUCCESS", "SECTION_CHANGED"]);
  });

  it("an administrator may change a section after the registration window closed", async () => {
    const other = await createSection({ courseId: w.c1, termId: w.tClosed, sectionCode: "B" });
    const first = await adminRegisterStudent(w.admin, { studentId: w.s1, sectionId: w.secClosed }, ctx);
    expect(await codeOf(adminChangeSection(w.admin, first.id, { newSectionId: other.id, reason: "ADMINISTRATIVE_CORRECTION" }, ctx))).toBe("OK");
  });

  it("refuses the same section, another course, an unpublished section, and a full section, leaving the student where they were", async () => {
    const reg = await placeInA();
    const cancelledTarget = await createSection({ courseId: w.c1, termId: w.t1, sectionCode: "Z", status: "CANCELLED" });
    const full = await createSection({ courseId: w.c1, termId: w.t1, sectionCode: "F", capacity: 1 });
    await insertActiveRegistration({ studentId: w.s2, sectionId: full.id, courseId: w.c1, termId: w.t1 });

    const refusals: [string, string][] = [
      [w.secA, "SAME_SECTION"],
      [w.secC, "VALIDATION"], // a section of another course
      [w.secDraft, "SECTION_NOT_OPEN"],
      [cancelledTarget.id, "SECTION_NOT_OPEN"],
      [full.id, "SECTION_FULL"],
      ["no-such-section", "NOT_FOUND"],
    ];
    for (const [target, expected] of refusals) {
      expect(await codeOf(adminChangeSection(w.admin, reg.id, { newSectionId: target, reason: "OTHER" }, ctx)), target).toBe(expected);
    }

    // Atomic: after every refusal the student still has the original registration, and nothing else was written.
    expect((await prisma.registration.findUniqueOrThrow({ where: { id: reg.id } })).status).toBe("ACTIVE");
    expect(await prisma.registration.count({ where: { studentId: w.s1 } })).toBe(1);
    expect((await activities(w.s1)).map((a) => a.type)).toEqual(["REGISTRATION_ADDED"]);
    expect((await notices(w.s1)).map((n) => n.type)).toEqual(["REGISTRATION_SUCCESS"]);
  });

  it("refuses a registration that is no longer active, an unknown one, and a missing reason", async () => {
    const reg = await placeInA();
    expect(await codeOf(adminChangeSection(w.admin, reg.id, { newSectionId: w.secB }, ctx))).toBe("VALIDATION");
    expect(await codeOf(adminChangeSection(w.admin, reg.id, { newSectionId: w.secB, reason: "BECAUSE" }, ctx))).toBe("VALIDATION");
    expect(await codeOf(adminChangeSection(w.admin, "ghost", { newSectionId: w.secB, reason: "OTHER" }, ctx))).toBe("NOT_FOUND");
    await adminCancelRegistration(w.admin, reg.id, ctx);
    expect(await codeOf(adminChangeSection(w.admin, reg.id, { newSectionId: w.secB, reason: "OTHER" }, ctx))).toBe("REGISTRATION_NOT_ACTIVE");
  });

  it("a student cannot change a section, and neither can an unknown account", async () => {
    const reg = await placeInA();
    expect(await codeOf(adminChangeSection(w.s1, reg.id, { newSectionId: w.secB, reason: "OTHER" }, ctx))).toBe("FORBIDDEN");
    expect(await codeOf(adminChangeSection("ghost", reg.id, { newSectionId: w.secB, reason: "OTHER" }, ctx))).toBe("FORBIDDEN");
    expect((await prisma.registration.findUniqueOrThrow({ where: { id: reg.id } })).sectionId).toBe(w.secA);
  });

  it("two students racing for the last seat: exactly one moves, the other keeps the original seat", async () => {
    const last = await createSection({ courseId: w.c1, termId: w.t1, sectionCode: "L", capacity: 1 });
    const r1 = await placeInA(w.s1);
    const r2 = await placeInA(w.s2);
    const results = await Promise.all([
      codeOf(adminChangeSection(w.admin, r1.id, { newSectionId: last.id, reason: "OTHER" }, ctx)),
      codeOf(adminChangeSection(w.admin, r2.id, { newSectionId: last.id, reason: "OTHER" }, ctx)),
    ]);
    expect([...results].sort()).toEqual(["OK", "SECTION_FULL"]);
    expect((await getSectionRoster(w.admin, last.id, ctx)).section.activeRegistrations).toBe(1);
    // Nobody ended up with zero or two seats.
    for (const studentId of [w.s1, w.s2]) {
      expect(await prisma.registration.count({ where: { studentId, status: "ACTIVE" } })).toBe(1);
    }
  });

  it("two moves in opposite directions at once do not deadlock", async () => {
    const x = await placeInA(w.s1);
    const yReg = await adminRegisterStudent(w.admin, { studentId: w.s2, sectionId: w.secB }, ctx);
    const results = await Promise.all([
      codeOf(adminChangeSection(w.admin, x.id, { newSectionId: w.secB, reason: "OTHER" }, ctx)),
      codeOf(adminChangeSection(w.admin, yReg.id, { newSectionId: w.secA, reason: "OTHER" }, ctx)),
    ]);
    expect(results).toEqual(["OK", "OK"]);
    const sectionOf = async (studentId: string) =>
      (await prisma.registration.findFirstOrThrow({ where: { studentId, status: "ACTIVE" } })).sectionId;
    expect(await sectionOf(w.s1)).toBe(w.secB);
    expect(await sectionOf(w.s2)).toBe(w.secA);
  });
});

describe("a student's registrations and the choices for them", () => {
  it("lists the active registration first, then the history, with the section-change links", async () => {
    const old = await placeInA();
    const moved = await adminChangeSection(w.admin, old.id, { newSectionId: w.secB, reason: "OTHER" }, ctx);
    const list = await listStudentRegistrations(w.admin, w.s1);
    expect(list.map((r) => r.id)).toEqual([moved.id, old.id]);
    expect(list[0]).toMatchObject({ status: "ACTIVE", replacesRegistrationId: old.id, replacedByRegistrationId: null });
    expect(list[1]).toMatchObject({ status: "CANCELLED", replacesRegistrationId: null, replacedByRegistrationId: moved.id });
  });

  it("offers only published sections, and says which ones already hold or block the student", async () => {
    await placeInA();
    const choices = await listSectionChoices(w.admin, w.s1, ctx);
    const ids = choices.map((c) => c.id);
    expect(ids).toContain(w.secA);
    expect(ids).not.toContain(w.secDraft);
    expect(ids).not.toContain(w.secCancelled);
    const a = choices.find((c) => c.id === w.secA)!;
    const b = choices.find((c) => c.id === w.secB)!;
    const c = choices.find((c) => c.id === w.secC)!;
    expect(a).toMatchObject({ studentInSection: true, studentInCourseTerm: true, seatsRemaining: 1 });
    expect(b).toMatchObject({ studentInSection: false, studentInCourseTerm: true });
    expect(c).toMatchObject({ studentInSection: false, studentInCourseTerm: false });
  });

  it("only an administrator can read them", async () => {
    expect(await codeOf(listStudentRegistrations(w.s1, w.s1))).toBe("FORBIDDEN");
    expect(await codeOf(listSectionChoices(w.s1, w.s1, ctx))).toBe("FORBIDDEN");
    expect(await codeOf(listStudentRegistrations("ghost", w.s1))).toBe("FORBIDDEN");
  });
});

describe("what is recorded never contains a secret", () => {
  it("no activity detail key looks like a password, token or hash", async () => {
    const reg = await placeInA();
    await adminChangeSection(w.admin, reg.id, { newSectionId: w.secB, reason: "OTHER", note: "n" }, ctx);
    const all = await prisma.studentActivity.findMany();
    expect(all.length).toBeGreaterThan(0);
    expect(JSON.stringify(all.map((a) => a.details))).not.toMatch(/pass(word)?|secret|token|hash|cookie/i);
  });
});
