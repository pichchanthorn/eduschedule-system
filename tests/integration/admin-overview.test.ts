import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { CatalogError } from "@/features/catalog/errors";
import { getAdminOverview, RECENT_SECTIONS_LIMIT } from "@/features/catalog/overview";
import { prisma } from "@/server/db";
import { createAdminUser } from "../support/catalog-fixtures";
import { assertConnectedToTestDatabase } from "../support/db-name";
import {
  createAdmin,
  createCourse,
  createSection,
  createStudent,
  createTerm,
  fixedClock,
  insertActiveRegistration,
  NOW,
  plusMs,
  resetRegistrationData,
} from "../support/registration-fixtures";

// The dashboard's figures, against the real eduschedule_test database. Time-dependent figures use a fixed clock.

const HOUR = 60 * 60 * 1000;
const clock = { clock: fixedClock(NOW) };

beforeAll(async () => {
  await assertConnectedToTestDatabase(prisma);
});

beforeEach(async () => {
  await resetRegistrationData();
});

async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    return "OK";
  } catch (error) {
    return error instanceof CatalogError ? error.code : `THROWN:${error instanceof Error ? error.message : String(error)}`;
  }
}

describe("who may read the overview", () => {
  it("refuses a student, an admin with a temporary password, and an unknown user", async () => {
    await createAdminUser("pending-admin", { mustChangePassword: true });
    await createStudent("s1");
    for (const actor of ["s1", "pending-admin", "ghost"]) {
      expect(await codeOf(getAdminOverview(actor, clock)), actor).toBe("FORBIDDEN");
    }
  });

  it("an administrator may", async () => {
    const admin = await createAdmin();
    expect(await codeOf(getAdminOverview(admin.id, clock))).toBe("OK");
  });
});

describe("an empty system", () => {
  it("is all zeros, and an empty recent list", async () => {
    const admin = await createAdmin();
    expect(await getAdminOverview(admin.id, clock)).toEqual({
      students: { total: 0, bbu: 0, external: 0 },
      courses: 0,
      terms: { total: 0, registrationOpen: 0 },
      sections: { published: 0, draft: 0, cancelled: 0 },
      activeRegistrations: 0,
      seats: { filled: 0, capacity: 0 },
      recentSections: [],
    });
  });
});

describe("the figures", () => {
  /** A small world with a known answer for every figure. */
  async function world() {
    const admin = await createAdmin();
    const sBbu = await createStudent("s-bbu", { bbuVerifiedById: admin.id });
    const sExt1 = await createStudent("s-ext1");
    const sExt2 = await createStudent("s-ext2");
    const c1 = await createCourse("C-1");
    const c2 = await createCourse("C-2");
    const c3 = await createCourse("C-3");

    const open = await createTerm("T-OPEN", plusMs(NOW, -HOUR), plusMs(NOW, HOUR), "2027-02-01");
    const opensNow = await createTerm("T-OPENS-NOW", NOW, plusMs(NOW, HOUR), "2027-03-01");
    const closesNow = await createTerm("T-CLOSES-NOW", plusMs(NOW, -HOUR), NOW, "2027-04-01");
    const future = await createTerm("T-FUTURE", plusMs(NOW, HOUR), plusMs(NOW, 2 * HOUR), "2027-05-01");

    const pub1 = await createSection({ courseId: c1.id, termId: open.id, sectionCode: "A", capacity: 10, status: "PUBLISHED" });
    const pub2 = await createSection({ courseId: c2.id, termId: open.id, sectionCode: "A", capacity: 20, status: "PUBLISHED" });
    const draft = await createSection({ courseId: c3.id, termId: open.id, sectionCode: "A", capacity: 100, status: "DRAFT" });
    const cancelled = await createSection({ courseId: c1.id, termId: future.id, sectionCode: "A", capacity: 50, status: "CANCELLED" });

    // Three active registrations in published sections, one active in a draft section, one cancelled.
    await insertActiveRegistration({ studentId: sBbu.id, sectionId: pub1.id, courseId: c1.id, termId: open.id });
    await insertActiveRegistration({ studentId: sExt1.id, sectionId: pub1.id, courseId: c1.id, termId: open.id });
    await insertActiveRegistration({ studentId: sBbu.id, sectionId: pub2.id, courseId: c2.id, termId: open.id });
    await insertActiveRegistration({ studentId: sExt2.id, sectionId: draft.id, courseId: c3.id, termId: open.id });
    await prisma.registration.create({
      data: {
        studentId: sExt2.id,
        sectionId: cancelled.id,
        courseId: c1.id,
        termId: future.id,
        status: "CANCELLED",
        source: "STUDENT",
        registeredById: sExt2.id,
        registeredAt: NOW,
        cancelledAt: NOW,
        cancelledById: admin.id,
        cancelReason: "ADMIN",
      },
    });
    return { admin, opensNow, closesNow };
  }

  it("counts students by type, and never counts an administrator", async () => {
    const { admin } = await world();
    expect((await getAdminOverview(admin.id, clock)).students).toEqual({ total: 3, bbu: 1, external: 2 });
  });

  it("counts courses and terms, and the terms whose registration is open now (opens inclusive, closes exclusive)", async () => {
    const { admin } = await world();
    const { courses, terms } = await getAdminOverview(admin.id, clock);
    expect(courses).toBe(3);
    // T-OPEN and T-OPENS-NOW are open; T-CLOSES-NOW (closes exactly now) and T-FUTURE are not.
    expect(terms).toEqual({ total: 4, registrationOpen: 2 });
  });

  it("the registration-open count moves with the clock, at exact instants", async () => {
    const { admin } = await world();
    const open = async (moment: Date) => (await getAdminOverview(admin.id, { clock: fixedClock(moment) })).terms.registrationOpen;
    expect(await open(plusMs(NOW, -1))).toBe(2); // T-OPEN and T-CLOSES-NOW (still open a millisecond before it closes)
    expect(await open(NOW)).toBe(2);
    expect(await open(plusMs(NOW, HOUR))).toBe(1); // T-FUTURE opens exactly now; T-OPEN and T-OPENS-NOW close exactly now
  });

  it("counts sections by status", async () => {
    const { admin } = await world();
    expect((await getAdminOverview(admin.id, clock)).sections).toEqual({ published: 2, draft: 1, cancelled: 1 });
  });

  it("active registrations count only ACTIVE ones, in any section", async () => {
    const { admin } = await world();
    expect((await getAdminOverview(admin.id, clock)).activeRegistrations).toBe(4);
  });

  it("seats count only published sections: capacity against the active registrations in them", async () => {
    const { admin } = await world();
    // capacity 10 + 20 (the draft's 100 and the cancelled one's 50 are not counted); 3 active registrations in them.
    expect((await getAdminOverview(admin.id, clock)).seats).toEqual({ filled: 3, capacity: 30 });
  });
});

describe("recent sections", () => {
  it("shows the most recently changed published or draft sections, newest first, at most five, and never a cancelled one", async () => {
    const admin = await createAdmin();
    const term = await createTerm("T-1", plusMs(NOW, -HOUR), plusMs(NOW, HOUR), "2027-02-01");
    const made: { id: string; code: string }[] = [];
    for (let i = 1; i <= RECENT_SECTIONS_LIMIT + 2; i++) {
      const course = await createCourse(`R-${i}`);
      const section = await createSection({ courseId: course.id, termId: term.id, sectionCode: "A", status: i % 2 === 0 ? "DRAFT" : "PUBLISHED" });
      await prisma.section.update({ where: { id: section.id }, data: { updatedAt: plusMs(NOW, i * HOUR) } });
      made.push({ id: section.id, code: `R-${i}` });
    }
    // A cancelled section changed more recently than any of them: it must still be left out.
    const course = await createCourse("R-CANCELLED");
    const cancelled = await createSection({ courseId: course.id, termId: term.id, sectionCode: "A", status: "CANCELLED" });
    await prisma.section.update({ where: { id: cancelled.id }, data: { updatedAt: plusMs(NOW, 100 * HOUR) } });

    const { recentSections } = await getAdminOverview(admin.id, clock);
    expect(recentSections).toHaveLength(RECENT_SECTIONS_LIMIT);
    expect(recentSections.map((s) => s.course.code)).toEqual(["R-7", "R-6", "R-5", "R-4", "R-3"]);
    expect(recentSections.some((s) => s.status === "CANCELLED")).toBe(false);
    expect(recentSections[0]).toMatchObject({ sectionCode: "A", term: { code: "T-1" }, status: "PUBLISHED" });
  });

  it("carries only what the panel shows: no registrations, no student names", async () => {
    const admin = await createAdmin();
    const course = await createCourse("C-1");
    const term = await createTerm("T-1", plusMs(NOW, -HOUR), plusMs(NOW, HOUR), "2027-02-01");
    await createSection({ courseId: course.id, termId: term.id, sectionCode: "A" });
    const { recentSections } = await getAdminOverview(admin.id, clock);
    expect(Object.keys(recentSections[0] ?? {}).sort()).toEqual(["course", "id", "sectionCode", "status", "term"]);
  });
});
