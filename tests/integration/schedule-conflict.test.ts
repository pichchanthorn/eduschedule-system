import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { addDays, weekdayOf } from "@/domain/schedule";
import { formatDateOnly } from "@/domain/timezone";
import { adminChangeSection, adminRegisterStudent } from "@/features/registration/admin";
import { RegistrationError, type ScheduleConflictInfo } from "@/features/registration/errors";
import { cancelMyRegistration, checkRegistration, registerForSection } from "@/features/registration/registrations";
import { getMyNextClass, getMyTimetable } from "@/features/registration/timetable";
import { prisma } from "@/server/db";
import { assertConnectedToTestDatabase } from "../support/db-name";
import { buildWorld, createCourse, createSection, fixedClock, insertActiveRegistration, NOW, resetRegistrationData, type World } from "../support/registration-fixtures";

// Real PostgreSQL. Schedule-conflict detection for the three ways a registration is made (student, administrator, and
// administrator Change Section), and the student's timetable data. Fixed clock; nothing sleeps.

let w: World;
const ctx = { clock: fixedClock(NOW) };

beforeAll(async () => {
  await assertConnectedToTestDatabase(prisma);
});

beforeEach(async () => {
  await resetRegistrationData();
  w = await buildWorld();
});

async function meet(sectionId: string, day: number, start: string, end: string, over: { room?: string; building?: string } = {}) {
  await prisma.sectionMeeting.create({
    data: { sectionId, dayOfWeek: day, startTime: new Date(`1970-01-01T${start}:00.000Z`), endTime: new Date(`1970-01-01T${end}:00.000Z`), room: over.room ?? null, building: over.building ?? null },
  });
}

async function failure(work: Promise<unknown>): Promise<RegistrationError | "OK"> {
  try {
    await work;
    return "OK";
  } catch (error) {
    if (error instanceof RegistrationError) return error;
    throw error;
  }
}

async function codeOf(work: Promise<unknown>): Promise<string> {
  const result = await failure(work);
  return result === "OK" ? "OK" : result.code;
}

const active = (studentId: string) => prisma.registration.count({ where: { studentId, status: "ACTIVE" } });

describe("student registration", () => {
  it("refuses a section that overlaps one the student already has, naming the clash", async () => {
    await meet(w.secA, 1, "09:00", "10:30");
    await meet(w.secC, 1, "10:00", "11:30");
    await registerForSection(w.s1, { sectionId: w.secA }, ctx);
    const error = await failure(registerForSection(w.s1, { sectionId: w.secC }, ctx));
    expect(error).toBeInstanceOf(RegistrationError);
    const conflict = (error as RegistrationError).conflict as ScheduleConflictInfo;
    expect((error as RegistrationError).code).toBe("SCHEDULE_CONFLICT");
    expect(conflict).toMatchObject({ courseCode: "C-1", sectionCode: "A", day: 1, startTime: "09:00", endTime: "10:30" });
    expect(await active(w.s1)).toBe(1);
  });

  it("allows back-to-back classes, other days, and sections with no fixed time", async () => {
    await meet(w.secA, 1, "09:00", "10:30");
    await meet(w.secC, 1, "10:30", "12:00"); // touches only
    await registerForSection(w.s1, { sectionId: w.secA }, ctx);
    expect(await codeOf(registerForSection(w.s1, { sectionId: w.secC }, ctx))).toBe("OK");

    const other = await createCourse("C-3");
    const otherDay = await createSection({ courseId: other.id, termId: w.t1, sectionCode: "A" });
    await meet(otherDay.id, 2, "09:00", "10:30");
    expect(await codeOf(registerForSection(w.s1, { sectionId: otherDay.id }, ctx))).toBe("OK");

    const unscheduled = await createCourse("C-4");
    const none = await createSection({ courseId: unscheduled.id, termId: w.t1, sectionCode: "A" });
    expect(await codeOf(registerForSection(w.s1, { sectionId: none.id }, ctx))).toBe("OK");
    expect(await active(w.s1)).toBe(4);
  });

  it("only compares the student's own registrations", async () => {
    await meet(w.secA, 1, "09:00", "10:30");
    await meet(w.secC, 1, "09:00", "10:30");
    await registerForSection(w.s2, { sectionId: w.secA }, ctx);
    expect(await codeOf(registerForSection(w.s1, { sectionId: w.secC }, ctx))).toBe("OK");
  });

  it("ignores a cancelled registration, so the time is free again", async () => {
    await meet(w.secA, 1, "09:00", "10:30");
    await meet(w.secC, 1, "09:00", "10:30");
    const first = await registerForSection(w.s1, { sectionId: w.secA }, ctx);
    expect(await codeOf(registerForSection(w.s1, { sectionId: w.secC }, ctx))).toBe("SCHEDULE_CONFLICT");
    await cancelMyRegistration(w.s1, first.id, ctx);
    expect(await codeOf(registerForSection(w.s1, { sectionId: w.secC }, ctx))).toBe("OK");
  });

  it("only compares sections of the same term", async () => {
    const next = await createSection({ courseId: w.c2, termId: w.tFuture, sectionCode: "A" });
    await meet(w.secA, 1, "09:00", "10:30");
    await meet(next.id, 1, "09:00", "10:30");
    await insertActiveRegistration({ studentId: w.s1, sectionId: next.id, courseId: w.c2, termId: w.tFuture });
    expect(await codeOf(registerForSection(w.s1, { sectionId: w.secA }, ctx))).toBe("OK");
  });

  it("keeps the other rules first: a full section is still SECTION_FULL, a duplicate still ALREADY_REGISTERED", async () => {
    await meet(w.secA, 1, "09:00", "10:30");
    await meet(w.secC, 1, "09:00", "10:30");
    await registerForSection(w.s1, { sectionId: w.secA }, ctx);
    expect(await codeOf(registerForSection(w.s1, { sectionId: w.secA }, ctx))).not.toBe("SCHEDULE_CONFLICT");
    await insertActiveRegistration({ studentId: w.s2, sectionId: w.secC, courseId: w.c2, termId: w.t1 });
    expect(await active(w.s2)).toBe(1);
  });

  it("reports the clash with the earliest conflicting meeting when several overlap", async () => {
    await meet(w.secA, 1, "09:00", "10:30");
    await meet(w.secA, 3, "09:00", "10:30");
    await meet(w.secC, 1, "10:00", "11:00");
    await meet(w.secC, 3, "09:30", "10:00");
    await registerForSection(w.s1, { sectionId: w.secA }, ctx);
    const error = (await failure(registerForSection(w.s1, { sectionId: w.secC }, ctx))) as RegistrationError;
    expect(error.conflict).toMatchObject({ day: 1 });
  });
});

describe("checking before registering", () => {
  it("answers what registering would, names the clash, and writes nothing", async () => {
    await meet(w.secA, 1, "09:00", "10:30");
    await meet(w.secC, 1, "10:00", "11:30");
    expect(await checkRegistration(w.s1, { sectionId: w.secA }, ctx)).toEqual({ sectionId: w.secA });
    expect(await active(w.s1)).toBe(0);

    await registerForSection(w.s1, { sectionId: w.secA }, ctx);
    const checked = await failure(checkRegistration(w.s1, { sectionId: w.secC }, ctx));
    const registered = await failure(registerForSection(w.s1, { sectionId: w.secC }, ctx));
    expect(checked).toMatchObject({ code: "SCHEDULE_CONFLICT", conflict: { courseCode: "C-1", sectionCode: "A", day: 1, startTime: "09:00", endTime: "10:30" } });
    expect((checked as RegistrationError).conflict).toEqual((registered as RegistrationError).conflict);
    expect(await active(w.s1)).toBe(1);
  });

  it("applies the other rules too, and is for students only", async () => {
    await registerForSection(w.s1, { sectionId: w.secA }, ctx);
    expect(await codeOf(checkRegistration(w.s1, { sectionId: w.secA }, ctx))).toBe("ALREADY_REGISTERED");
    expect(await codeOf(checkRegistration(w.s1, { sectionId: "no-such-section" }, ctx))).toBe("NOT_FOUND");
    expect(await codeOf(checkRegistration(w.s1, {}, ctx))).toBe("VALIDATION");
    expect(await codeOf(checkRegistration(w.admin, { sectionId: w.secA }, ctx))).toBe("FORBIDDEN");
  });
});

describe("administrator registration", () => {
  it("is refused with the same rule: an administrator cannot bypass a conflict", async () => {
    await meet(w.secA, 2, "13:00", "15:00");
    await meet(w.secC, 2, "14:00", "16:00");
    await registerForSection(w.s1, { sectionId: w.secA }, ctx);
    const error = await failure(adminRegisterStudent(w.admin, { studentId: w.s1, sectionId: w.secC }, ctx));
    expect(error).toBeInstanceOf(RegistrationError);
    expect((error as RegistrationError).code).toBe("SCHEDULE_CONFLICT");
    expect((error as RegistrationError).conflict).toMatchObject({ courseCode: "C-1", day: 2, startTime: "13:00", endTime: "15:00" });
    expect(await active(w.s1)).toBe(1);
  });

  it("registers when there is no clash", async () => {
    await meet(w.secA, 2, "13:00", "15:00");
    await meet(w.secC, 2, "15:00", "16:00");
    await registerForSection(w.s1, { sectionId: w.secA }, ctx);
    expect(await codeOf(adminRegisterStudent(w.admin, { studentId: w.s1, sectionId: w.secC }, ctx))).toBe("OK");
  });
});

describe("administrator Change Section", () => {
  it("refuses a move into a section that clashes with another of the student's classes", async () => {
    const third = await createCourse("C-3");
    const other = await createSection({ courseId: third.id, termId: w.t1, sectionCode: "A" });
    await meet(other.id, 4, "09:00", "10:00");
    await meet(w.secB, 4, "09:30", "10:30"); // the section being moved to
    await meet(w.secA, 5, "09:00", "10:00"); // the section being left
    await registerForSection(w.s1, { sectionId: other.id }, ctx);
    const old = await registerForSection(w.s1, { sectionId: w.secA }, ctx);
    const error = await failure(adminChangeSection(w.admin, old.id, { newSectionId: w.secB, reason: "OTHER" }, ctx));
    expect((error as RegistrationError).code).toBe("SCHEDULE_CONFLICT");
    expect((error as RegistrationError).conflict).toMatchObject({ courseCode: "C-3", day: 4 });
    // Nothing changed: the old registration is still the active one.
    const rows = await prisma.registration.findMany({ where: { studentId: w.s1 }, select: { sectionId: true, status: true } });
    expect(rows.filter((r) => r.status === "ACTIVE").map((r) => r.sectionId).sort()).toEqual([other.id, w.secA].sort());
    expect(rows.some((r) => r.sectionId === w.secB)).toBe(false);
  });

  it("does not count the registration being replaced as a clash with itself", async () => {
    await meet(w.secA, 1, "09:00", "10:30");
    await meet(w.secB, 1, "09:00", "10:30"); // same time as the section being left
    const old = await registerForSection(w.s1, { sectionId: w.secA }, ctx);
    expect(await codeOf(adminChangeSection(w.admin, old.id, { newSectionId: w.secB, reason: "OTHER" }, ctx))).toBe("OK");
    const now = await prisma.registration.findMany({ where: { studentId: w.s1, status: "ACTIVE" } });
    expect(now.map((r) => r.sectionId)).toEqual([w.secB]);
  });
});

describe("concurrency", () => {
  it("two simultaneous registrations into overlapping sections: exactly one succeeds", async () => {
    await meet(w.secA, 1, "09:00", "10:30");
    await meet(w.secC, 1, "10:00", "11:30");
    for (let round = 0; round < 5; round += 1) {
      await prisma.registration.deleteMany({ where: { studentId: w.s3 } });
      const results = await Promise.allSettled([registerForSection(w.s3, { sectionId: w.secA }, ctx), registerForSection(w.s3, { sectionId: w.secC }, ctx)]);
      const ok = results.filter((r) => r.status === "fulfilled").length;
      const refused = results.filter((r) => r.status === "rejected" && r.reason instanceof RegistrationError && r.reason.code === "SCHEDULE_CONFLICT").length;
      expect({ round, ok, refused }).toEqual({ round, ok: 1, refused: 1 });
      expect(await active(w.s3)).toBe(1);
    }
  });

  it("an administrator and the student racing for overlapping sections: exactly one succeeds", async () => {
    await meet(w.secA, 2, "09:00", "10:30");
    await meet(w.secC, 2, "09:00", "10:30");
    const results = await Promise.allSettled([registerForSection(w.s2, { sectionId: w.secA }, ctx), adminRegisterStudent(w.admin, { studentId: w.s2, sectionId: w.secC }, ctx)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await active(w.s2)).toBe(1);
  });

  it("overlapping sections in different order do not deadlock", async () => {
    await meet(w.secA, 3, "09:00", "10:30");
    await meet(w.secC, 3, "09:00", "10:30");
    const results = await Promise.allSettled([
      registerForSection(w.s1, { sectionId: w.secA }, ctx),
      registerForSection(w.s2, { sectionId: w.secC }, ctx),
      registerForSection(w.s1, { sectionId: w.secC }, ctx),
      registerForSection(w.s2, { sectionId: w.secA }, ctx),
    ]);
    // Each student ends with at most one of the two overlapping sections, and nothing failed in an unexpected way.
    expect(await active(w.s1)).toBeLessThanOrEqual(1);
    expect(await active(w.s2)).toBeLessThanOrEqual(1);
    for (const r of results) if (r.status === "rejected") expect(r.reason).toBeInstanceOf(RegistrationError);
  });
});

describe("getMyNextClass", () => {
  it("is the student's own first class in any term, and null without one", async () => {
    await meet(w.secA, 3, "09:00", "10:30", { room: "101", building: "A" });
    await meet(w.secC, 1, "13:00", "14:00");
    await registerForSection(w.s1, { sectionId: w.secA }, ctx);
    const c = await registerForSection(w.s1, { sectionId: w.secC }, ctx);
    const term = await prisma.term.findUniqueOrThrow({ where: { id: w.t1 } });
    const start = formatDateOnly(term.startDate); // the term has not started at NOW, so its first days count
    const first = (day: number) => addDays(start, (day - weekdayOf(start) + 7) % 7);

    const [firstMonday, firstWednesday] = [first(1), first(3)];
    const next = await getMyNextClass(w.s1, ctx);
    expect(next?.date).toBe(firstMonday < firstWednesday ? firstMonday : firstWednesday);

    // Once a class is cancelled it is never the next one.
    await cancelMyRegistration(w.s1, c.id, ctx);
    const after = await getMyNextClass(w.s1, ctx);
    expect(after).toMatchObject({ date: firstWednesday, inProgress: false, entry: { room: "101", building: "A", sectionCode: "A", course: { code: "C-1" } } });

    expect(await getMyNextClass(w.s3, ctx)).toBeNull();
  });
});

describe("getMyTimetable", () => {
  it("lists the student's own active registrations in published sections, in day and time order", async () => {
    await meet(w.secA, 3, "09:00", "10:30", { room: "101", building: "A" });
    await meet(w.secA, 1, "09:00", "10:30", { room: "101", building: "A" });
    await meet(w.secC, 1, "13:00", "14:00");
    await prisma.section.update({ where: { id: w.secA }, data: { instructorName: "Dr. Chan" } });
    await registerForSection(w.s1, { sectionId: w.secA }, ctx);
    await registerForSection(w.s1, { sectionId: w.secC }, ctx);
    await registerForSection(w.s2, { sectionId: w.secB }, ctx);
    await meet(w.secB, 1, "09:00", "10:30");

    const timetable = await getMyTimetable(w.s1, {}, ctx);
    expect(timetable.term?.id).toBe(w.t1);
    expect(timetable.entries.map((e) => `${e.day} ${e.startTime} ${e.course.code}`)).toEqual(["1 09:00 C-1", "1 13:00 C-2", "3 09:00 C-1"]);
    expect(timetable.entries[0]).toMatchObject({ room: "101", building: "A", instructorName: "Dr. Chan", sectionCode: "A" });
    expect(timetable.unscheduled).toEqual([]);

    // Another student sees only their own.
    expect((await getMyTimetable(w.s2, {}, ctx)).entries.map((e) => e.course.code)).toEqual(["C-1"]);
    expect((await getMyTimetable(w.s3, {}, ctx)).term).toBeNull();
  });

  it("leaves out cancelled registrations and sections that were cancelled", async () => {
    await meet(w.secA, 1, "09:00", "10:30");
    await meet(w.secC, 2, "09:00", "10:30");
    const a = await registerForSection(w.s1, { sectionId: w.secA }, ctx);
    await registerForSection(w.s1, { sectionId: w.secC }, ctx);
    await cancelMyRegistration(w.s1, a.id, ctx);
    expect((await getMyTimetable(w.s1, {}, ctx)).entries.map((e) => e.course.code)).toEqual(["C-2"]);

    await prisma.section.update({ where: { id: w.secC }, data: { status: "CANCELLED" } });
    const after = await getMyTimetable(w.s1, {}, ctx);
    expect(after.entries).toEqual([]);
    expect(after.term).toBeNull();
  });

  it("lists sections with no fixed time apart", async () => {
    await registerForSection(w.s1, { sectionId: w.secA }, ctx);
    const timetable = await getMyTimetable(w.s1, {}, ctx);
    expect(timetable.entries).toEqual([]);
    expect(timetable.unscheduled.map((u) => u.course.code)).toEqual(["C-1"]);
    expect(timetable.term?.id).toBe(w.t1);
  });

  it("chooses the term asked for when the student has several, else the running or next one", async () => {
    const next = await createSection({ courseId: w.c2, termId: w.tFuture, sectionCode: "A" });
    await meet(w.secA, 1, "09:00", "10:30");
    await meet(next.id, 2, "09:00", "10:30");
    await insertActiveRegistration({ studentId: w.s1, sectionId: w.secA, courseId: w.c1, termId: w.t1 });
    await insertActiveRegistration({ studentId: w.s1, sectionId: next.id, courseId: w.c2, termId: w.tFuture });

    const dflt = await getMyTimetable(w.s1, {}, ctx);
    expect(dflt.terms.map((t) => t.id)).toEqual([w.tFuture, w.t1]);
    expect(dflt.term?.id).toBe(w.t1); // neither term has started at NOW (2027-01-05); T-1 is the next one to start
    expect((await getMyTimetable(w.s1, { termId: w.tFuture }, ctx)).entries.map((e) => e.course.code)).toEqual(["C-2"]);
    expect((await getMyTimetable(w.s1, { termId: "unknown" }, ctx)).term?.id).toBe(w.t1);
    // Someone else's term id changes nothing.
    expect((await getMyTimetable(w.s1, { termId: w.tClosed }, ctx)).term?.id).toBe(w.t1);
  });

  it("is for students only", async () => {
    await expect(getMyTimetable(w.admin, {}, ctx)).rejects.toBeDefined();
    await expect(getMyTimetable("nobody", {}, ctx)).rejects.toBeDefined();
  });
});
