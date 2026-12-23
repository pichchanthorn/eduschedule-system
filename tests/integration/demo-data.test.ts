import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { registerForSection } from "@/features/registration/registrations";
import { listSections, updateSection } from "@/features/catalog/sections";
import { prisma } from "@/server/db";
import { DEMO_ADMIN_EMAIL, DEMO_INSTRUCTOR_EMAIL, DEMO_NEW_STUDENT_EMAIL, DEMO_STUDENT_EMAIL, DemoSeedRefused, seedDemoData } from "../../scripts/demo-data";
import { addMaterial, listMyMaterials } from "@/features/materials/materials";

import { getGradebook, listMyResults } from "@/features/gradebook/gradebook";
import { getMyClassList, getMyTeaching } from "@/features/teaching/teaching";
import { createAdminUser, resetCatalogTables } from "../support/catalog-fixtures";
import { assertConnectedToTestDatabase } from "../support/db-name";

// The demo data must load, and every step of docs/demo.md must do what the script says it does.

const PASSWORD = "demo-data-test-password";

beforeAll(async () => {
  await assertConnectedToTestDatabase(prisma);
});

beforeEach(async () => {
  await resetCatalogTables();
  await prisma.$executeRawUnsafe('TRUNCATE TABLE "department" RESTART IDENTITY CASCADE');
});

const codeOf = (work: Promise<unknown>) => work.then(() => "OK", (e: unknown) => (e as { code?: string }).code ?? String(e));

describe("the demo data", () => {
  // Any day of the week, the end of a year and a leap day: every date is worked out from "today".
  it.each(["2026-12-22T03:00:00Z", "2026-12-31T18:00:00Z", "2028-02-29T03:00:00Z"])("loads on %s", async (now) => {
    await seedDemoData({ password: PASSWORD, now: new Date(now) });
    expect(await prisma.section.count({ where: { status: "PUBLISHED" } })).toBe(9);
    expect(await prisma.registration.count({ where: { status: "ACTIVE" } })).toBe(22);
  });

  it("supports the steps of the demo script", async () => {
    await seedDemoData({ password: PASSWORD });
    const user = (email: string) => prisma.user.findUniqueOrThrow({ where: { email } });
    const admin = await user(DEMO_ADMIN_EMAIL);
    const student = await user(DEMO_STUDENT_EMAIL);
    expect(admin).toMatchObject({ role: "ADMIN", mustChangePassword: false });
    expect(student).toMatchObject({ role: "STUDENT", mustChangePassword: false });
    expect(await user(DEMO_NEW_STUDENT_EMAIL)).toMatchObject({ mustChangePassword: true });

    const sections = await listSections(admin.id);
    const find = (course: string, code: string) => sections.find((s) => s.course.code === course && s.sectionCode === code && s.term.code === "SEM-2")!;
    const register = (course: string, code: string) => codeOf(registerForSection(student.id, { sectionId: find(course, code).id }));
    expect(await register("NET203", "A")).toBe("SCHEDULE_CONFLICT");
    expect(await register("WEB202", "A")).toBe("SECTION_FULL");
    expect(await register("NET203", "B")).toBe("OK");

    // The instructor signs in and opens the class list of SAD301, their only class.
    const teacher = await user(DEMO_INSTRUCTOR_EMAIL);
    expect(teacher).toMatchObject({ role: "INSTRUCTOR", mustChangePassword: false });
    expect((await getMyTeaching(teacher.id)).sections.map((s) => [s.course.code, s.studentCount])).toEqual([["SAD301", 4]]);
    expect((await getMyClassList(teacher.id, find("SAD301", "A").id)).students.map((s) => s.name)).toEqual(["Chea Sophea", "Kong Dara", "Lim Bopha", "Nuon Rithy"]);

    // The instructor adds a link, and the registered student sees it after the two that were loaded.
    await addMaterial(teacher.id, find("SAD301", "A").id, { title: "Week 3: Use cases", url: "https://en.wikipedia.org/wiki/Use_case", kind: "SLIDES" });
    expect((await listMyMaterials(student.id, find("SAD301", "A").id))?.map((m) => m.title)).toEqual(["Week 1: What is systems analysis?", "Week 2: UML diagrams", "Week 3: Use cases"]);
    expect(await listMyMaterials(student.id, find("WEB202", "A").id)).toBeNull();

    // Attendance and scores: SAD301 has its first marks, and Sophea's finished English class has every score.
    expect((await getGradebook(teacher.id, find("SAD301", "A").id)).sessions.length).toBeGreaterThan(0);
    const english = (await listMyResults(student.id)).find((r) => r.section.course.code === "ENG101" && r.section.term.code === "SEM-1");
    expect(english?.result).toMatchObject({ marked: 30, attendancePercent: 93, total: 87, standing: "OK" });
    const rows = (await getGradebook(admin.id, english!.section.id)).students;
    expect(rows).toHaveLength(5);

    // The administrator completes the draft: Room 101 is taken on Monday morning, Lab 1 is free. Dr. Sok Vanna teaches then, Mr. Keo Samnang does not.
    const draft = find("PRG102", "A");
    expect(draft.status).toBe("DRAFT");
    const monday = (classroomId: string, instructorId: string | null = null) => ({ ...draft, instructorId, meetings: [{ day: 1, startTime: "08:00", endTime: "09:30", classroomId }] });
    const rooms = Object.fromEntries((await prisma.classroom.findMany()).map((r) => [r.name, r.id]));
    expect(await codeOf(updateSection(admin.id, draft.id, monday(rooms["101"]!)))).toBe("CLASSROOM_CONFLICT");
    const people = Object.fromEntries((await prisma.instructor.findMany()).map((i) => [i.name, i.id]));
    expect(await codeOf(updateSection(admin.id, draft.id, monday(rooms["Lab 1"]!, people["Dr. Sok Vanna"]!)))).toBe("INSTRUCTOR_CONFLICT");
    expect(await codeOf(updateSection(admin.id, draft.id, monday(rooms["Lab 1"]!, people["Mr. Keo Samnang"]!)))).toBe("OK");
  });

  it("refuses a database that already holds data, and changes nothing", async () => {
    await createAdminUser();
    await expect(seedDemoData({ password: PASSWORD })).rejects.toBeInstanceOf(DemoSeedRefused);
    expect(await prisma.user.count()).toBe(1);
    expect(await prisma.course.count()).toBe(0);
  });
});
