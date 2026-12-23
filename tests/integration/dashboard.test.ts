import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getDashboard } from "@/features/dashboard/dashboard";
import { TREND_DAYS } from "@/features/dashboard/rules";
import { prisma } from "@/server/db";
import { assertConnectedToTestDatabase } from "../support/db-name";
import { createAdmin, createCourse, createSection, createStudent, createTerm, fixedClock, insertActiveRegistration, NOW, plusMs, resetRegistrationData } from "../support/registration-fixtures";

// What the dashboard reads, against the real eduschedule_test database. The rules themselves are in tests/unit/dashboard-rules.test.ts.

const DAY = 86_400_000;
const clock = { clock: fixedClock(NOW) };

beforeAll(async () => {
  await assertConnectedToTestDatabase(prisma);
});

beforeEach(async () => {
  await resetRegistrationData();
  await prisma.instructor.deleteMany();
});

describe("getDashboard", () => {
  it("refuses anybody but an administrator", async () => {
    await createStudent("s1");
    await expect(getDashboard("s1", clock)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(getDashboard("ghost", clock)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("an empty system has nothing to show, and every day of the chart is still there", async () => {
    const admin = await createAdmin();
    const dashboard = await getDashboard(admin.id, clock);
    expect(dashboard).toMatchObject({ today: "2027-01-05", term: null, banner: { state: "NONE" }, seats: [], week: [], attention: [], courses: [], departments: { named: [], others: 0 }, instructors: { active: 0, withAccount: 0 } });
    expect(dashboard.days).toHaveLength(TREND_DAYS);
    expect(dashboard.days.every((d) => d.active === 0)).toBe(true);
  });

  it("counts by Cambodia day, over all terms, and reads the running term's seats and week", async () => {
    const admin = await createAdmin();
    const [s1, s2] = [await createStudent("s1"), await createStudent("s2", { mustChangePassword: true })];
    const [c1, c2] = [await createCourse("C-1"), await createCourse("C-2")];
    const past = await createTerm("T-PAST", plusMs(NOW, -300 * DAY), plusMs(NOW, -290 * DAY), "2026-03-01");
    const running = await createTerm("T-NOW", plusMs(NOW, -20 * DAY), plusMs(NOW, 20 * DAY), "2027-01-01");
    const old = await createSection({ courseId: c1.id, termId: past.id, sectionCode: "A" });
    const full = await createSection({ courseId: c1.id, termId: running.id, sectionCode: "A", capacity: 1 });
    const draft = await createSection({ courseId: c2.id, termId: running.id, sectionCode: "A", status: "DRAFT" });
    await prisma.sectionMeeting.create({ data: { sectionId: full.id, dayOfWeek: 2, startTime: new Date("1970-01-01T08:00:00.000Z"), endTime: new Date("1970-01-01T09:30:00.000Z"), room: "101" } });

    const before = await insertActiveRegistration({ studentId: s1.id, sectionId: old.id, courseId: c1.id, termId: past.id });
    const recent = await insertActiveRegistration({ studentId: s2.id, sectionId: full.id, courseId: c1.id, termId: running.id });
    await prisma.registration.update({ where: { id: before.id }, data: { registeredAt: plusMs(NOW, -200 * DAY) } });
    // 18:00 UTC on 3 January is already 4 January in Cambodia.
    await prisma.registration.update({ where: { id: recent.id }, data: { registeredAt: new Date("2027-01-03T18:00:00.000Z") } });

    await prisma.instructor.createMany({ data: [{ name: "Teaches" }, { name: "Left", isActive: false }] });

    const dashboard = await getDashboard(admin.id, clock);
    expect(dashboard.instructors).toEqual({ active: 1, withAccount: 0 });
    // Only the running term's registration; the past term's is not in this chart.
    expect(dashboard.courses.map((c) => [c.code, c.bbu, c.external])).toEqual([["C-1", 0, 1]]);
    expect(dashboard.departments).toMatchObject({ named: [{ name: null, students: 2 }], others: 0 });
    expect(dashboard.term?.id).toBe(running.id);
    expect(dashboard.banner).toMatchObject({ state: "OPEN", daysLeft: 20, elapsedPercent: 50 });
    expect(dashboard.days.filter((d) => d.registrations > 0)).toEqual([{ day: "2027-01-04", registrations: 1, cancellations: 0, active: 2 }]);
    expect(dashboard.days[0]!.active).toBe(1);
    expect(dashboard.seats.map((s) => [s.id, s.active, s.seats])).toEqual([[full.id, 1, "FULL"]]);
    expect(dashboard.week[1]!.classes).toMatchObject([{ startTime: "08:00", endTime: "09:30", room: "101", section: { id: full.id } }]);
    expect(dashboard.attention.map((i) => [i.kind, i.sections.map((s) => s.id)])).toEqual([["FULL", [full.id]], ["DRAFT", [draft.id]], ["NO_INSTRUCTOR", [full.id]], ["NEW_ACCOUNTS", []]]);
  });
});
