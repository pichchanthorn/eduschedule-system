import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { CatalogError, type SectionScheduleClash } from "@/features/catalog/errors";
import { findSection, updateSection } from "@/features/catalog/sections";
import { adminChangeSection } from "@/features/registration/admin";
import { RegistrationError } from "@/features/registration/errors";
import { cancelMyRegistration, registerForSection } from "@/features/registration/registrations";
import { prisma } from "@/server/db";
import { assertConnectedToTestDatabase } from "../support/db-name";
import { buildWorld, createCourse, createSection, fixedClock, insertActiveRegistration, NOW, resetRegistrationData, type World } from "../support/registration-fixtures";

// Real PostgreSQL. A published section that has no meetings can be given its FIRST schedule. It is checked against every student who is
// already registered in it, in one transaction, and saved only if nobody ends up with two classes at once.

let w: World;
const ctx = { clock: fixedClock(NOW) };

beforeAll(async () => {
  await assertConnectedToTestDatabase(prisma);
});

beforeEach(async () => {
  await resetRegistrationData();
  w = await buildWorld();
});

const slot = (day: number, start: string, end: string) => ({ day, startTime: start, endTime: end, room: null, building: null });

async function meet(sectionId: string, day: number, start: string, end: string) {
  await prisma.sectionMeeting.create({
    data: { sectionId, dayOfWeek: day, startTime: new Date(`1970-01-01T${start}:00.000Z`), endTime: new Date(`1970-01-01T${end}:00.000Z`) },
  });
}

/** The save an administrator makes from the section form for secA/secB/secC (all published, no meetings, in the standard world). */
function saveSchedule(sectionId: string, meetings: ReturnType<typeof slot>[], over: { capacity?: number } = {}) {
  const row = { [w.secA]: { courseId: w.c1, sectionCode: "A", capacity: 2 }, [w.secB]: { courseId: w.c1, sectionCode: "B", capacity: 30 }, [w.secC]: { courseId: w.c2, sectionCode: "A", capacity: 30 } }[sectionId]!;
  return updateSection(w.admin, sectionId, { ...row, capacity: over.capacity ?? row.capacity, termId: w.t1, instructorName: null, meetings });
}

async function clashOf(work: Promise<unknown>): Promise<SectionScheduleClash | "OK" | string> {
  try {
    await work;
    return "OK";
  } catch (error) {
    if (error instanceof CatalogError) return error.clash ?? error.code;
    throw error;
  }
}

const meetingCount = (sectionId: string) => prisma.sectionMeeting.count({ where: { sectionId } });

describe("giving a published section its first schedule, with students already registered", () => {
  it("saves it when nobody clashes, and the registrations stay as they were", async () => {
    await registerForSection(w.s1, { sectionId: w.secA }, ctx);
    await registerForSection(w.s2, { sectionId: w.secA }, ctx);
    await meet(w.secC, 1, "09:00", "10:30"); // another class of s1, on Monday morning
    await registerForSection(w.s1, { sectionId: w.secC }, ctx);

    const saved = await saveSchedule(w.secA, [slot(1, "10:30", "12:00"), slot(3, "09:00", "10:30")]); // starts when the other ends
    expect(saved.meetings).toHaveLength(2);
    expect(await prisma.registration.count({ where: { sectionId: w.secA, status: "ACTIVE" } })).toBe(2);
  });

  it("refuses it when a registered student already has a class at that time, naming the student and the class, and writes nothing", async () => {
    await registerForSection(w.s1, { sectionId: w.secA }, ctx);
    await meet(w.secC, 2, "13:00", "15:00");
    await registerForSection(w.s1, { sectionId: w.secC }, ctx);

    const result = await clashOf(saveSchedule(w.secA, [slot(2, "14:00", "16:00")], { capacity: 20 }));
    expect(result).toMatchObject({ studentCount: 1, studentName: "Student s1", courseCode: "C-2", sectionCode: "A", day: 2, startTime: "13:00", endTime: "15:00" });
    expect(await meetingCount(w.secA)).toBe(0);
    expect((await findSection(w.admin, w.secA))?.capacity).toBe(2); // the capacity in the same request was not saved either
  });

  it("counts every student it would put in two places, and reports one of them", async () => {
    await registerForSection(w.s1, { sectionId: w.secA }, ctx);
    await registerForSection(w.s2, { sectionId: w.secA }, ctx);
    await meet(w.secC, 4, "08:00", "09:00");
    await registerForSection(w.s1, { sectionId: w.secC }, ctx);
    await registerForSection(w.s2, { sectionId: w.secC }, ctx);
    const result = (await clashOf(saveSchedule(w.secA, [slot(4, "08:30", "09:30")]))) as SectionScheduleClash;
    expect(result.studentCount).toBe(2);
    expect(["Student s1", "Student s2"]).toContain(result.studentName);
    expect(await meetingCount(w.secA)).toBe(0);
  });

  it("ignores a cancelled registration, a class in another term, a student who is not in this section, and a section with no fixed time", async () => {
    await registerForSection(w.s1, { sectionId: w.secA }, ctx);
    // s1 had a clashing class in this term, but cancelled it.
    await meet(w.secC, 1, "09:00", "10:00");
    const c = await registerForSection(w.s1, { sectionId: w.secC }, ctx);
    await cancelMyRegistration(w.s1, c.id, ctx);
    // s1 has a clashing class, but in ANOTHER term.
    const other = await createSection({ courseId: w.c2, termId: w.tFuture, sectionCode: "Z" });
    await meet(other.id, 1, "09:00", "10:00");
    await insertActiveRegistration({ studentId: w.s1, sectionId: other.id, courseId: w.c2, termId: w.tFuture });
    // s2 has a clashing class, but is not registered in secA.
    const third = await createCourse("C-3");
    const busy = await createSection({ courseId: third.id, termId: w.t1, sectionCode: "A" });
    await meet(busy.id, 1, "09:00", "10:00");
    await registerForSection(w.s2, { sectionId: busy.id }, ctx);
    // s1 also has a section with no fixed time.
    const fourth = await createCourse("C-4");
    const none = await createSection({ courseId: fourth.id, termId: w.t1, sectionCode: "A" });
    await registerForSection(w.s1, { sectionId: none.id }, ctx);

    expect((await saveSchedule(w.secA, [slot(1, "09:00", "10:00")])).meetings).toHaveLength(1);
  });

  it("a section with registrations but an empty request is simply saved without a schedule", async () => {
    await registerForSection(w.s1, { sectionId: w.secA }, ctx);
    expect((await saveSchedule(w.secA, [], { capacity: 5 })).capacity).toBe(5);
    expect(await meetingCount(w.secA)).toBe(0);
  });

  it("once saved the days and times are locked even for an administrator who sends a different schedule", async () => {
    await registerForSection(w.s1, { sectionId: w.secA }, ctx);
    await saveSchedule(w.secA, [slot(1, "09:00", "10:00")]);
    expect(await clashOf(saveSchedule(w.secA, [slot(1, "11:00", "12:00")]))).toBe("PUBLISHED_LOCKED");
    expect(await meetingCount(w.secA)).toBe(1);
  });

  it("the new schedule protects later changes too: Change Section into it is checked like any other", async () => {
    await meet(w.secC, 5, "09:00", "10:00");
    await registerForSection(w.s1, { sectionId: w.secC }, ctx);
    const old = await registerForSection(w.s1, { sectionId: w.secA }, ctx);
    await saveSchedule(w.secB, [slot(5, "09:30", "10:30")]);
    try {
      await adminChangeSection(w.admin, old.id, { newSectionId: w.secB, reason: "OTHER" }, ctx);
      throw new Error("expected a refusal");
    } catch (error) {
      expect(error).toBeInstanceOf(RegistrationError);
      expect((error as RegistrationError).code).toBe("SCHEDULE_CONFLICT");
    }
  });
});

describe("first schedule: concurrency", () => {
  it("a student registering into a clashing section at the same moment: either the schedule or the registration is refused, never both", async () => {
    // s1 is registered in secA (no schedule yet). Another section, secC, already meets on Monday 09:00-10:00.
    await meet(w.secC, 1, "09:00", "10:00");
    await registerForSection(w.s1, { sectionId: w.secA }, ctx);
    for (let round = 0; round < 6; round += 1) {
      await prisma.sectionMeeting.deleteMany({ where: { sectionId: w.secA } });
      await prisma.registration.deleteMany({ where: { studentId: w.s1, sectionId: w.secC } });
      const results = await Promise.allSettled([saveSchedule(w.secA, [slot(1, "09:30", "10:30")]), registerForSection(w.s1, { sectionId: w.secC }, ctx)]);
      const scheduled = (await meetingCount(w.secA)) === 1;
      const registered = (await prisma.registration.count({ where: { studentId: w.s1, sectionId: w.secC, status: "ACTIVE" } })) === 1;
      expect({ round, both: scheduled && registered }).toEqual({ round, both: false });
      expect({ round, one: scheduled || registered }).toEqual({ round, one: true });
      // Whichever lost was refused for the right reason, not by an unexpected failure.
      for (const r of results) {
        if (r.status === "rejected") {
          const code = r.reason instanceof CatalogError || r.reason instanceof RegistrationError ? r.reason.code : `THROWN:${String(r.reason)}`;
          expect(["STUDENT_SCHEDULE_CONFLICT", "SCHEDULE_CONFLICT"]).toContain(code);
        }
      }
    }
  });

  it("two administrators giving the same section different first schedules: one wins, the other is told it is locked", async () => {
    const results = await Promise.allSettled([saveSchedule(w.secB, [slot(1, "09:00", "10:00")]), saveSchedule(w.secB, [slot(2, "09:00", "10:00")])]);
    const ok = results.filter((r) => r.status === "fulfilled").length;
    const locked = results.filter((r) => r.status === "rejected" && r.reason instanceof CatalogError && r.reason.code === "PUBLISHED_LOCKED").length;
    expect({ ok, locked }).toEqual({ ok: 1, locked: 1 });
    expect(await meetingCount(w.secB)).toBe(1);
  });

  it("scheduling a section while its students register elsewhere does not deadlock", async () => {
    await registerForSection(w.s1, { sectionId: w.secA }, ctx);
    await registerForSection(w.s2, { sectionId: w.secA }, ctx);
    await meet(w.secC, 3, "09:00", "10:00");
    const results = await Promise.allSettled([
      saveSchedule(w.secA, [slot(6, "09:00", "10:00")]),
      registerForSection(w.s1, { sectionId: w.secC }, ctx),
      registerForSection(w.s2, { sectionId: w.secC }, ctx),
    ]);
    for (const r of results) expect(r.status).toBe("fulfilled"); // no clash is possible: Saturday against Wednesday
  });
});
