import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { utcToCambodiaLocal } from "@/domain/timezone";
import { CatalogError } from "@/features/catalog/errors";
import { createInstructor, findInstructor, listInstructors, updateInstructor } from "@/features/catalog/instructors";
import { cancelSection, createSection, findSection, publishSection, updateSection } from "@/features/catalog/sections";
import { updateTerm } from "@/features/catalog/terms";
import { getSectionRosterView } from "@/features/registration/admin";
import { prisma } from "@/server/db";
import { createAdminUser, createClassroomRow, createCourseRow, createExternalStudent, createInstructorRow, createTermRow, resetCatalogTables, sectionInput } from "../support/catalog-fixtures";
import { waitUntilBlocked, withOpenTransaction } from "../support/concurrency";
import { assertConnectedToTestDatabase } from "../support/db-name";

// Real PostgreSQL. The list of instructors, and the rule that one instructor never teaches two classes at the same time.

beforeAll(async () => {
  await assertConnectedToTestDatabase(prisma);
});

beforeEach(async () => {
  await resetCatalogTables();
});

async function errorOf(work: Promise<unknown>): Promise<CatalogError> {
  try {
    await work;
  } catch (error) {
    if (error instanceof CatalogError) return error;
    throw error;
  }
  throw new Error("expected a CatalogError, but the call succeeded");
}
const codeOf = async (work: Promise<unknown>) => (await errorOf(work)).code;

describe("the list of instructors", () => {
  it("adds, reads and changes an instructor", async () => {
    const admin = (await createAdminUser()).id;
    const created = await createInstructor(admin, { name: " Dr. Sok Vanna ", email: "Vanna@Example.com" });
    expect(created).toEqual({ id: created.id, name: "Dr. Sok Vanna", email: "vanna@example.com", isActive: true });
    const updated = await updateInstructor(admin, created.id, { name: "Prof. Sok Vanna", email: "", isActive: false });
    expect(updated).toEqual({ id: created.id, name: "Prof. Sok Vanna", email: null, isActive: false });
    expect(await findInstructor(admin, created.id)).toEqual(updated);
    expect(await findInstructor(admin, "missing")).toBeNull();
    expect(await codeOf(updateInstructor(admin, "missing", { name: "A" }))).toBe("NOT_FOUND");
  });

  it("sorts by name, whatever the capitals", async () => {
    const admin = (await createAdminUser()).id;
    for (const name of ["Chan", "bopha", "Anan"]) await createInstructorRow(name);
    expect((await listInstructors(admin)).map((i) => i.name)).toEqual(["Anan", "bopha", "Chan"]);
  });

  it("refuses an email address twice, and a name twice unless the email addresses differ", async () => {
    const admin = (await createAdminUser()).id;
    await createInstructor(admin, { name: "Chan Lina" });
    expect(await codeOf(createInstructor(admin, { name: "chan lina" }))).toBe("INSTRUCTOR_TAKEN");
    const second = await createInstructor(admin, { name: "Chan Lina", email: "lina@example.com" });
    expect(await codeOf(createInstructor(admin, { name: "Someone Else", email: "LINA@example.com" }))).toBe("INSTRUCTOR_TAKEN");
    expect(await codeOf(updateInstructor(admin, second.id, { name: "Chan Lina" }))).toBe("INSTRUCTOR_TAKEN");
    expect(await prisma.instructor.count()).toBe(2);
  });

  it("is for administrators only", async () => {
    const student = (await createExternalStudent()).id;
    const person = await createInstructorRow();
    expect(await codeOf(listInstructors(student))).toBe("FORBIDDEN");
    expect(await codeOf(findInstructor(student, person.id))).toBe("FORBIDDEN");
    expect(await codeOf(createInstructor(student, { name: "A" }))).toBe("FORBIDDEN");
    expect(await codeOf(updateInstructor(student, person.id, { name: "A" }))).toBe("FORBIDDEN");
    expect(await prisma.instructor.findMany({ select: { name: true } })).toEqual([{ name: "Dr. Sok Vanna" }]);
  });

  it("the database refuses a blank name, an email in capitals, an instructor together with a typed name, and deleting one who teaches", async () => {
    const insert = (name: string, email: string | null) => prisma.$executeRawUnsafe(`INSERT INTO "instructor" ("id","name","email") VALUES (gen_random_uuid()::text,$1,$2)`, name, email);
    await expect(insert(" ", null)).rejects.toThrow();
    await expect(insert("A", "A@example.com")).rejects.toThrow();
    const { admin, input } = await setup();
    await createSection(admin, input("A", [at()]));
    await expect(prisma.$executeRawUnsafe(`UPDATE "section" SET "instructor_name" = 'typed'`)).rejects.toThrow();
    await expect(prisma.$executeRawUnsafe(`DELETE FROM "instructor"`)).rejects.toThrow();
  });
});

// --- Teaching ----------------------------------------------------------------------------------------------------

const at = (over: Record<string, unknown> = {}) => ({ day: 1, startTime: "09:00", endTime: "10:30", ...over });

async function setup() {
  const admin = (await createAdminUser()).id;
  const course = await createCourseRow("C-1");
  const term = await createTermRow("T-1"); // 2027-01-10, 100 days
  const person = await createInstructorRow("Dr. Sok Vanna");
  const input = (sectionCode: string, meetings: unknown[], over: { termId?: string; instructorId?: string | null; instructorName?: string } = {}) => ({
    ...sectionInput(course.id, over.termId ?? term.id, { sectionCode }),
    instructorId: over.instructorId === undefined ? person.id : over.instructorId,
    instructorName: over.instructorName ?? null,
    meetings,
  });
  return { admin, course, term, person, input };
}

describe("a section with an instructor", () => {
  it("shows the instructor's current name, stores no copy of it, and ignores typed text", async () => {
    const { admin, person, input } = await setup();
    const created = await createSection(admin, input("A", [at()], { instructorName: "typed" }));
    expect(created).toMatchObject({ instructorId: person.id, instructorName: "Dr. Sok Vanna" });
    expect(await prisma.section.findFirst({ select: { instructorName: true } })).toEqual({ instructorName: null });
    await updateInstructor(admin, person.id, { name: "Prof. Sok Vanna" });
    expect((await findSection(admin, created.id))?.instructorName).toBe("Prof. Sok Vanna");
    expect((await getSectionRosterView(admin, created.id)).section.instructorName).toBe("Prof. Sok Vanna");
  });

  it("is refused when the instructor teaches another class at that time, says which class, and saves nothing", async () => {
    const { admin, input } = await setup();
    await createSection(admin, input("A", [at()]));
    const error = await errorOf(createSection(admin, input("B", [at({ startTime: "10:00", endTime: "11:00" })])));
    expect(error.code).toBe("INSTRUCTOR_CONFLICT");
    expect(error.instructorClash).toEqual({
      instructorName: "Dr. Sok Vanna",
      courseCode: "C-1",
      courseTitleEn: "Course C-1",
      courseTitleKm: null,
      sectionCode: "A",
      termCode: "T-1",
      day: 1,
      startTime: "09:00",
      endTime: "10:30",
    });
    expect(await prisma.section.count()).toBe(1);
  });

  it("is fine back to back, on another day, with no fixed time, with another instructor, or with a typed name", async () => {
    const { admin, input } = await setup();
    const other = await createInstructorRow("Ms. Chan Lina");
    await createSection(admin, input("A", [at()]));
    await createSection(admin, input("B", [at({ startTime: "10:30", endTime: "12:00" })]));
    await createSection(admin, input("C", [at({ day: 2 })]));
    await createSection(admin, input("D", []));
    await createSection(admin, input("E", [at()], { instructorId: other.id }));
    await createSection(admin, input("F", [at()], { instructorId: null, instructorName: "Dr. Sok Vanna" }));
    await createSection(admin, input("G", [at()], { instructorId: null, instructorName: "Dr. Sok Vanna" }));
    expect(await prisma.section.count()).toBe(7);
  });

  it("compares the dates of the terms: classes in terms that never run together do not clash", async () => {
    const { admin, input } = await setup();
    const later = await createTermRow("T-LATER", "2027-04-21"); // the day after T-1 ends
    const during = await createTermRow("T-DURING", "2027-04-20"); // T-1's last day
    await createSection(admin, input("A", [at()]));
    expect((await errorOf(createSection(admin, input("C", [at()], { termId: during.id })))).instructorClash?.termCode).toBe("T-1");
    await expect(createSection(admin, input("B", [at()], { termId: later.id }))).resolves.toMatchObject({ sectionCode: "B" });
  });

  it("can only be given to an instructor who is free, as a draft and after publishing; a refused save changes nothing", async () => {
    const { admin, person, input } = await setup();
    const other = await createInstructorRow("Ms. Chan Lina");
    await createSection(admin, input("A", [at()]));
    const b = await createSection(admin, input("B", [at()], { instructorId: other.id }));
    const give = () => updateSection(admin, b.id, { ...input("B", [at()]), capacity: 77 });

    expect(await codeOf(give())).toBe("INSTRUCTOR_CONFLICT");
    await publishSection(admin, b.id);
    expect(await codeOf(give())).toBe("INSTRUCTOR_CONFLICT");
    expect(await findSection(admin, b.id)).toMatchObject({ capacity: 30, instructorId: other.id });

    // A free instructor, then a typed name, then nobody.
    const third = await createInstructorRow("Mr. Keo Samnang");
    expect(await updateSection(admin, b.id, input("B", [at()], { instructorId: third.id }))).toMatchObject({ instructorId: third.id, instructorName: "Mr. Keo Samnang" });
    expect(await updateSection(admin, b.id, input("B", [at()], { instructorId: null, instructorName: "Guest" }))).toMatchObject({ instructorId: null, instructorName: "Guest" });
    expect(await updateSection(admin, b.id, input("B", [at()], { instructorId: null }))).toMatchObject({ instructorId: null, instructorName: null });
    expect(person.id).not.toBe(third.id);
  });

  it("cannot move a draft to a time when its instructor teaches", async () => {
    const { admin, input } = await setup();
    await createSection(admin, input("A", [at()]));
    const b = await createSection(admin, input("B", [at({ day: 2 })]));
    expect(await codeOf(updateSection(admin, b.id, input("B", [at()])))).toBe("INSTRUCTOR_CONFLICT");
    expect((await findSection(admin, b.id))?.meetings[0]?.day).toBe(2);
  });

  it("does not clash with itself when it is saved again", async () => {
    const { admin, input } = await setup();
    const a = await createSection(admin, input("A", [at(), at({ day: 3 })]));
    await expect(updateSection(admin, a.id, input("A", [at(), at({ day: 3 })]))).resolves.toMatchObject({ id: a.id });
    await publishSection(admin, a.id);
    await expect(updateSection(admin, a.id, input("A", [at(), at({ day: 3 })]))).resolves.toMatchObject({ id: a.id });
  });

  it("checks the first schedule of a published section too", async () => {
    const { admin, input } = await setup();
    await createSection(admin, input("A", [at()]));
    const b = await createSection(admin, input("B", []));
    await publishSection(admin, b.id);
    expect(await codeOf(updateSection(admin, b.id, input("B", [at()])))).toBe("INSTRUCTOR_CONFLICT");
    expect((await findSection(admin, b.id))?.meetings).toEqual([]);
  });

  it("frees its instructor when it is cancelled", async () => {
    const { admin, input } = await setup();
    const a = await createSection(admin, input("A", [at()]));
    await cancelSection(admin, a.id);
    await expect(createSection(admin, input("B", [at()]))).resolves.toMatchObject({ sectionCode: "B" });
  });

  it("refuses an instructor who does not exist, or is inactive; a section that already has them keeps them", async () => {
    const { admin, person, input } = await setup();
    const a = await createSection(admin, input("A", [at()]));
    await updateInstructor(admin, person.id, { name: person.name, isActive: false });
    expect((await errorOf(createSection(admin, input("B", [], { instructorId: "missing" })))).fieldErrors).toEqual({ instructorId: "invalidChoice" });
    expect((await errorOf(updateSection(admin, a.id, input("A", [at()], { instructorId: "missing" })))).fieldErrors).toEqual({ instructorId: "invalidChoice" });
    expect((await errorOf(createSection(admin, input("B", [])))).fieldErrors).toEqual({ instructorId: "instructorInactive" });
    const c = await createSection(admin, input("C", [], { instructorId: null }));
    expect((await errorOf(updateSection(admin, c.id, input("C", [])))).fieldErrors).toEqual({ instructorId: "instructorInactive" });
    await expect(updateSection(admin, a.id, { ...input("A", [at()]), capacity: 5 })).resolves.toMatchObject({ capacity: 5, instructorId: person.id });
    await publishSection(admin, a.id);
    await expect(updateSection(admin, a.id, { ...input("A", [at()]), capacity: 6 })).resolves.toMatchObject({ capacity: 6, instructorId: person.id });
  });

  it("still reports a course or a term that does not exist on its own field", async () => {
    const { admin, input } = await setup();
    expect((await errorOf(createSection(admin, input("A", [at()], { termId: "missing" })))).fieldErrors).toEqual({ termId: "invalidChoice" });
    expect((await errorOf(createSection(admin, { ...input("A", [at()]), courseId: "missing" }))).fieldErrors).toEqual({ courseId: "invalidChoice" });
  });
});

describe("moving a term's dates", () => {
  it("is refused when an instructor would then have two classes at once, and allowed when not", async () => {
    const { admin, input } = await setup();
    const next = await createTermRow("T-2", "2027-06-01");
    const dates = (startDate: string) => ({
      code: next.code,
      nameEn: next.nameEn,
      nameKm: null,
      startDate,
      endDate: "2027-09-01",
      registrationOpensAt: utcToCambodiaLocal(next.registrationOpensAt),
      registrationClosesAt: utcToCambodiaLocal(next.registrationClosesAt),
    });
    await createSection(admin, input("A", [at()]));
    const b = await createSection(admin, input("B", [at()], { termId: next.id }));

    const error = await errorOf(updateTerm(admin, next.id, dates("2027-04-01")));
    expect(error.code).toBe("INSTRUCTOR_CONFLICT");
    expect(error.instructorClash).toMatchObject({ instructorName: "Dr. Sok Vanna", termCode: "T-1", sectionCode: "A" });
    expect((await prisma.term.findUniqueOrThrow({ where: { id: next.id } })).startDate.toISOString().slice(0, 10)).toBe("2027-06-01");

    await expect(updateTerm(admin, next.id, dates("2027-05-01"))).resolves.toMatchObject({ startDate: "2027-05-01" });
    await cancelSection(admin, b.id);
    await expect(updateTerm(admin, next.id, dates("2027-04-01"))).resolves.toMatchObject({ startDate: "2027-04-01" });
  });
});

describe("two administrators at the same time", () => {
  const INSTRUCTOR_WAITERS = { like1: '%FROM "instructor"%', like2: "%FOR NO KEY UPDATE%" } as const;
  const lock = (id: string) => async (tx: { $queryRaw: typeof prisma.$queryRaw }) => {
    await tx.$queryRaw`SELECT "id" FROM "instructor" WHERE "id" = ${id} FOR NO KEY UPDATE`;
  };

  it("only one of several sections that want the same instructor and time is saved", async () => {
    const { admin, person, input } = await setup();
    // Everyone is made to wait at the instructor's lock first, so the requests really do overlap.
    const results = await withOpenTransaction(lock(person.id), async (holder) => {
      const calls = ["A", "B", "C", "D"].map((code) => createSection(admin, input(code, [at()])).then(() => "OK", (e: unknown) => (e instanceof CatalogError ? e.code : String(e))));
      await waitUntilBlocked(4, INSTRUCTOR_WAITERS);
      holder.release();
      return Promise.all(calls);
    });
    expect(results.sort()).toEqual(["INSTRUCTOR_CONFLICT", "INSTRUCTOR_CONFLICT", "INSTRUCTOR_CONFLICT", "OK"]);
    expect(await prisma.section.count()).toBe(1);
  });

  it("sections that swap instructors and classrooms do not deadlock", async () => {
    const { admin, person, input } = await setup();
    const other = await createInstructorRow("Ms. Chan Lina");
    const [r1, r2] = [await createClassroomRow("101"), await createClassroomRow("102")];
    const a = await createSection(admin, input("A", [at({ classroomId: r1.id })]));
    const b = await createSection(admin, input("B", [at({ day: 2, classroomId: r2.id })], { instructorId: other.id }));
    const results = await Promise.all([
      updateSection(admin, a.id, input("A", [at({ classroomId: r2.id })], { instructorId: other.id })),
      updateSection(admin, b.id, input("B", [at({ day: 2, classroomId: r1.id })], { instructorId: person.id })),
    ]);
    expect(results.map((s) => s.instructorName)).toEqual(["Ms. Chan Lina", "Dr. Sok Vanna"]);
  });

  it("a wait that lasts too long is BUSY, and nothing is written", async () => {
    const { admin, person, input } = await setup();
    await withOpenTransaction(lock(person.id), async () => {
      expect(await codeOf(createSection(admin, input("A", [at()]), { lockTimeoutMs: 100 }))).toBe("BUSY");
    });
    expect(await prisma.section.count()).toBe(0);
  });
});
