import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { cancelSection } from "@/features/catalog/sections";
import { adminCancelRegistration, adminChangeSection, adminRegisterStudent, getSectionRoster, getSectionRosterView } from "@/features/registration/admin";
import { RegistrationError } from "@/features/registration/errors";
import { cancelMyRegistration, registerForSection } from "@/features/registration/registrations";
import { prisma } from "@/server/db";
import { assertConnectedToTestDatabase } from "../support/db-name";
import { buildWorld, fixedClock, NOW, plusMs, resetRegistrationData, type World } from "../support/registration-fixtures";

// Real PostgreSQL. The roster page's data: admin only, the right students, only ACTIVE registrations counted, the seat arithmetic, and
// nothing more than the page shows.

let w: World;
const at = (ms: number) => ({ clock: fixedClock(plusMs(NOW, ms)) });
const ctx = { clock: fixedClock(NOW) };

beforeAll(async () => {
  await assertConnectedToTestDatabase(prisma);
});

beforeEach(async () => {
  await resetRegistrationData();
  await prisma.$executeRawUnsafe('TRUNCATE TABLE "department" CASCADE');
  w = await buildWorld();
});

async function codeOf(work: Promise<unknown>): Promise<string> {
  try {
    await work;
    return "OK";
  } catch (error) {
    return error instanceof RegistrationError ? error.code : `THROWN:${String(error)}`;
  }
}

const reg = (student: string, sectionId: string, ms = 0) => registerForSection(student, { sectionId }, at(ms));

describe("who may read a roster", () => {
  it("an administrator can; a student, a BBU student, an administrator with a temporary password and an unknown account cannot", async () => {
    await reg(w.s1, w.secA);
    expect(await codeOf(getSectionRosterView(w.admin, w.secA))).toBe("OK");
    for (const actor of [w.s1, w.s2, w.bbu, w.pending, "nobody", ""]) {
      expect(await codeOf(getSectionRosterView(actor, w.secA)), `actor ${actor}`).toBe("FORBIDDEN");
    }
    await prisma.user.update({ where: { id: w.admin }, data: { mustChangePassword: true } });
    expect(await codeOf(getSectionRosterView(w.admin, w.secA))).toBe("FORBIDDEN");
  });

  it("is checked before the section is looked up: a student learns nothing about which section ids exist", async () => {
    expect(await codeOf(getSectionRosterView(w.s1, "no-such-section"))).toBe("FORBIDDEN");
    expect(await codeOf(getSectionRosterView(w.s1, w.secA))).toBe("FORBIDDEN");
  });

  it("reports an unknown or malformed section id as NOT_FOUND", async () => {
    expect(await codeOf(getSectionRosterView(w.admin, "no-such-section"))).toBe("NOT_FOUND");
    for (const bad of [null, undefined, 5, "", {}]) expect(await codeOf(getSectionRosterView(w.admin, bad))).toBe("NOT_FOUND");
  });
});

describe("the section and its numbers", () => {
  it("shows the course, term, section, instructor, capacity, active registrations and seats left", async () => {
    await prisma.section.update({ where: { id: w.secA }, data: { instructorName: "Dr. Chan Dara" } });
    await reg(w.s1, w.secA);
    const { section } = await getSectionRosterView(w.admin, w.secA);
    expect(section).toEqual({
      id: w.secA,
      sectionCode: "A",
      status: "PUBLISHED",
      instructorName: "Dr. Chan Dara",
      capacity: 2,
      activeRegistrations: 1,
      seatsRemaining: 1,
      course: { code: "C-1", titleEn: "Course C-1", titleKm: "វគ្គ C-1" },
      term: { code: "T-1", nameEn: "Term T-1", nameKm: null },
    });
  });

  it("has no instructor when none is set, and 0 seats left when the section is full", async () => {
    await reg(w.s1, w.secA);
    await reg(w.s2, w.secA);
    const { section } = await getSectionRosterView(w.admin, w.secA);
    expect(section.instructorName).toBeNull();
    expect(section).toMatchObject({ capacity: 2, activeRegistrations: 2, seatsRemaining: 0 });
  });

  it("counts the seats of a section with room: capacity 30, three registered, 27 left", async () => {
    for (const s of [w.s1, w.s2, w.s3]) await reg(s, w.secB);
    expect((await getSectionRosterView(w.admin, w.secB)).section).toMatchObject({ capacity: 30, activeRegistrations: 3, seatsRemaining: 27 });
  });

  it("a draft and a cancelled section can be opened too", async () => {
    expect((await getSectionRosterView(w.admin, w.secDraft)).section.status).toBe("DRAFT");
    expect((await getSectionRosterView(w.admin, w.secCancelled)).section.status).toBe("CANCELLED");
  });
});

describe("the students", () => {
  it("lists the active students by name with their ID, type, department and status", async () => {
    const cs = await prisma.department.create({ data: { name: "Computer Science" } });
    await prisma.user.update({ where: { id: w.s2 }, data: { departmentId: cs.id } });
    await adminRegisterStudent(w.admin, { studentId: w.bbu, sectionId: w.secB }, ctx);
    await reg(w.s2, w.secB, 1_000);
    await reg(w.s1, w.secB, 2_000);

    const { students } = await getSectionRosterView(w.admin, w.secB);
    expect(students.map((r) => r.name)).toEqual(["BBU bbu1", "Student s1", "Student s2"]); // by name, not by when they registered
    const [bbu, s1, s2] = students as [(typeof students)[number], (typeof students)[number], (typeof students)[number]];
    expect(bbu).toMatchObject({ systemStudentId: expect.stringMatching(/^EDU-BBU-\d{4}-\d{6}$/), studentType: "BBU", department: null, status: "ACTIVE", source: "ADMIN", studentId: w.bbu });
    expect(s1).toMatchObject({ studentType: "EXTERNAL", department: null, status: "ACTIVE", source: "STUDENT", studentId: w.s1 });
    expect(s1.systemStudentId).toMatch(/^EDU-EXT-\d{4}-\d{6}$/);
    expect(s2).toMatchObject({ studentType: "EXTERNAL", department: "Computer Science", status: "ACTIVE" });
    expect(new Date(s2.registeredAt).getTime()).toBe(NOW.getTime() + 1_000);
    expect(students.every((r) => r.cancelledAt === null && r.cancelReason === null)).toBe(true);
  });

  it("shows the student's CURRENT department", async () => {
    const a = await prisma.department.create({ data: { name: "Business" } });
    const b = await prisma.department.create({ data: { name: "Law" } });
    await prisma.user.update({ where: { id: w.s1 }, data: { departmentId: a.id } });
    await reg(w.s1, w.secB);
    expect((await getSectionRosterView(w.admin, w.secB)).students[0]!.department).toBe("Business");
    await prisma.user.update({ where: { id: w.s1 }, data: { departmentId: b.id } });
    expect((await getSectionRosterView(w.admin, w.secB)).students[0]!.department).toBe("Law");
  });

  it("only the section's own registrations appear", async () => {
    await reg(w.s1, w.secB);
    await reg(w.s1, w.secC);
    await reg(w.s2, w.secC);
    expect((await getSectionRosterView(w.admin, w.secB)).students.map((r) => r.studentId)).toEqual([w.s1]);
    expect((await getSectionRosterView(w.admin, w.secC)).students.map((r) => r.studentId)).toEqual([w.s1, w.s2]);
  });
});

describe("the empty roster", () => {
  it("is empty, with the full capacity free, when nobody is registered", async () => {
    const view = await getSectionRosterView(w.admin, w.secB);
    expect(view.students).toEqual([]);
    expect(view.history).toEqual([]);
    expect(view.section).toMatchObject({ capacity: 30, activeRegistrations: 0, seatsRemaining: 30 });
  });

  it("is empty again once the only student cancels (the registration moves to the history)", async () => {
    const r = await reg(w.s1, w.secB);
    await cancelMyRegistration(w.s1, r.id, at(5_000));
    const view = await getSectionRosterView(w.admin, w.secB);
    expect(view.students).toEqual([]);
    expect(view.history).toHaveLength(1);
    expect(view.section).toMatchObject({ activeRegistrations: 0, seatsRemaining: 30 });
  });
});

describe("cancelled registrations are not active", () => {
  it("a cancelled registration is in the history, not the roster, and frees its seat", async () => {
    const first = await reg(w.s1, w.secA, 1_000); // cancelled by the student
    await cancelMyRegistration(w.s1, first.id, at(2_000));
    const second = await reg(w.s2, w.secA, 3_000); // cancelled by an administrator
    await adminCancelRegistration(w.admin, second.id, at(4_000));
    await reg(w.s3, w.secA, 5_000); // still active

    const view = await getSectionRosterView(w.admin, w.secA);
    expect(view.students.map((r) => r.name)).toEqual(["Student s3"]);
    expect(view.section).toMatchObject({ capacity: 2, activeRegistrations: 1, seatsRemaining: 1 });
    expect(view.history.map((r) => [r.name, r.status, r.cancelReason])).toEqual([
      ["Student s2", "CANCELLED", "ADMIN"], // cancelled last: first in the history
      ["Student s1", "CANCELLED", "STUDENT"],
    ]);
    expect(view.history.every((r) => r.cancelledAt !== null)).toBe(true);
    expect(view.students.some((r) => r.status !== "ACTIVE")).toBe(false);
  });

  it("a student who registers again after cancelling is listed once as active, with the old registration in the history", async () => {
    const first = await reg(w.s1, w.secB, 1_000);
    await cancelMyRegistration(w.s1, first.id, at(2_000));
    await reg(w.s1, w.secB, 3_000);
    const view = await getSectionRosterView(w.admin, w.secB);
    expect(view.students.map((r) => r.studentId)).toEqual([w.s1]);
    expect(view.history.map((r) => r.studentId)).toEqual([w.s1]);
    expect(view.section.activeRegistrations).toBe(1);
  });

  it("an administrator's section change moves the student to the new section's roster and leaves the old one in the history", async () => {
    const r = await reg(w.s1, w.secA, 1_000);
    await adminChangeSection(w.admin, r.id, { newSectionId: w.secB, reason: "OTHER" }, at(2_000));
    const oldRoster = await getSectionRosterView(w.admin, w.secA);
    const newRoster = await getSectionRosterView(w.admin, w.secB);
    expect(oldRoster.students).toEqual([]);
    expect(oldRoster.section.activeRegistrations).toBe(0);
    expect(oldRoster.history.map((x) => x.studentId)).toEqual([w.s1]);
    expect(newRoster.students.map((x) => x.studentId)).toEqual([w.s1]);
    expect(newRoster.section.activeRegistrations).toBe(1);
  });

  it("cancelling the section ends every registration: nobody is active, all are history with the section-cancelled reason", async () => {
    await reg(w.s1, w.secA, 1_000);
    await reg(w.s2, w.secA, 2_000);
    await cancelSection(w.admin, w.secA, at(3_000));
    const view = await getSectionRosterView(w.admin, w.secA);
    expect(view.section.status).toBe("CANCELLED");
    expect(view.students).toEqual([]);
    expect(view.section.activeRegistrations).toBe(0);
    expect(view.history.map((r) => r.cancelReason)).toEqual(["SECTION_CANCELLED", "SECTION_CANCELLED"]);
  });
});

describe("what leaves the server", () => {
  it("has exactly the fields the page shows, and no email or authentication field", async () => {
    await reg(w.s1, w.secA);
    const r = await reg(w.s2, w.secA, 1_000);
    await cancelMyRegistration(w.s2, r.id, at(2_000));
    const view = await getSectionRosterView(w.admin, w.secA);

    expect(Object.keys(view).sort()).toEqual(["history", "section", "students"]);
    expect(Object.keys(view.section).sort()).toEqual(["activeRegistrations", "capacity", "course", "id", "instructorName", "seatsRemaining", "sectionCode", "status", "term"]);
    const rowKeys = ["cancelReason", "cancelledAt", "department", "name", "photoFile", "registeredAt", "registrationId", "source", "status", "studentId", "studentType", "systemStudentId"];
    for (const row of [...view.students, ...view.history]) expect(Object.keys(row).sort()).toEqual(rowKeys);

    const text = JSON.stringify(view);
    expect(text).not.toMatch(/@example\.com/);
    expect(text).not.toMatch(/email|password|hash|token|secret|session|phone|address|birth|gender|photo(?!File)/i);
    for (const row of [...view.students, ...view.history]) expect(row.photoFile).toBeNull(); // here nobody has a photo; when one has, the field is a bare file name
  });

  it("does not write anything", async () => {
    await reg(w.s1, w.secA);
    const before = { r: await prisma.registration.count(), u: await prisma.user.count(), s: await prisma.section.count(), a: await prisma.studentActivity.count() };
    await getSectionRosterView(w.admin, w.secA);
    await getSectionRosterView(w.admin, w.secC);
    expect({ r: await prisma.registration.count(), u: await prisma.user.count(), s: await prisma.section.count(), a: await prisma.studentActivity.count() }).toEqual(before);
  });
});

describe("it agrees with the existing getSectionRoster", () => {
  it("lists the same active registrations and the same numbers, in every state", async () => {
    const first = await reg(w.s1, w.secA, 1_000);
    await cancelMyRegistration(w.s1, first.id, at(2_000));
    await adminRegisterStudent(w.admin, { studentId: w.s2, sectionId: w.secA }, at(3_000));
    await reg(w.s3, w.secA, 4_000);
    for (const id of [w.secA, w.secB, w.secDraft, w.secCancelled]) {
      const old = await getSectionRoster(w.admin, id, ctx);
      const view = await getSectionRosterView(w.admin, id);
      expect(view.section.activeRegistrations).toBe(old.section.activeRegistrations);
      expect(view.section.seatsRemaining).toBe(old.section.seatsRemaining);
      expect(view.section.capacity).toBe(old.section.capacity);
      expect(new Set(view.students.map((r) => r.registrationId))).toEqual(new Set(old.registrations.filter((r) => r.status === "ACTIVE").map((r) => r.id)));
      expect(new Set(view.history.map((r) => r.registrationId))).toEqual(new Set(old.registrations.filter((r) => r.status !== "ACTIVE").map((r) => r.id)));
    }
  });
});
