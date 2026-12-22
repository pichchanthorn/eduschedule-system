import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createClassroom, findClassroom, listClassrooms, updateClassroom } from "@/features/catalog/classrooms";
import { CatalogError } from "@/features/catalog/errors";
import { cancelSection, createSection, findSection, publishSection, updateSection } from "@/features/catalog/sections";
import { updateTerm } from "@/features/catalog/terms";
import { utcToCambodiaLocal } from "@/domain/timezone";
import { prisma } from "@/server/db";
import { createAdminUser, createClassroomRow, createCourseRow, createExternalStudent, createTermRow, resetCatalogTables, sectionInput } from "../support/catalog-fixtures";
import { waitUntilBlocked, withOpenTransaction } from "../support/concurrency";
import { assertConnectedToTestDatabase } from "../support/db-name";

// Real PostgreSQL. The list of classrooms, and the rule that one classroom never holds two classes at the same time.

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

describe("the list of classrooms", () => {
  it("adds, reads and changes a classroom", async () => {
    const admin = (await createAdminUser()).id;
    const created = await createClassroom(admin, { name: " 101 ", building: "A", capacity: 40 });
    expect(created).toEqual({ id: created.id, name: "101", building: "A", capacity: 40, isActive: true });
    const updated = await updateClassroom(admin, created.id, { name: "102", building: "", capacity: null, isActive: false });
    expect(updated).toEqual({ id: created.id, name: "102", building: null, capacity: null, isActive: false });
    expect(await findClassroom(admin, created.id)).toEqual(updated);
    expect(await findClassroom(admin, "missing")).toBeNull();
    expect(await codeOf(updateClassroom(admin, "missing", { name: "1" }))).toBe("NOT_FOUND");
  });

  it("sorts by building and then by name, numbers in their natural order, no building last", async () => {
    const admin = (await createAdminUser()).id;
    for (const [name, building] of [["10", "A"], ["Hall", null], ["1", "B"], ["2", "A"]] as const) await createClassroomRow(name, { building });
    expect((await listClassrooms(admin)).map((c) => `${c.building}/${c.name}`)).toEqual(["A/2", "A/10", "B/1", "null/Hall"]);
  });

  it("refuses the same name in the same building, whatever the capitals; another building is fine", async () => {
    const admin = (await createAdminUser()).id;
    await createClassroom(admin, { name: "Lab", building: "North" });
    expect(await codeOf(createClassroom(admin, { name: "LAB", building: "north" }))).toBe("CLASSROOM_TAKEN");
    const other = await createClassroom(admin, { name: "Lab", building: "South" });
    expect(await codeOf(updateClassroom(admin, other.id, { name: "lab", building: "North" }))).toBe("CLASSROOM_TAKEN");
    await createClassroom(admin, { name: "Lab" });
    expect(await codeOf(createClassroom(admin, { name: "lab" }))).toBe("CLASSROOM_TAKEN");
    expect(await prisma.classroom.count()).toBe(3);
  });

  it("is for administrators only", async () => {
    const student = (await createExternalStudent()).id;
    const room = await createClassroomRow();
    expect(await codeOf(listClassrooms(student))).toBe("FORBIDDEN");
    expect(await codeOf(findClassroom(student, room.id))).toBe("FORBIDDEN");
    expect(await codeOf(createClassroom(student, { name: "9" }))).toBe("FORBIDDEN");
    expect(await codeOf(updateClassroom(student, room.id, { name: "9" }))).toBe("FORBIDDEN");
    expect(await prisma.classroom.findMany({ select: { name: true } })).toEqual([{ name: "101" }]);
  });

  it("the database refuses blank text, zero seats, a classroom together with a typed place, and deleting a classroom in use", async () => {
    const insert = (name: string, building: string | null, capacity: number | null) =>
      prisma.$executeRawUnsafe(`INSERT INTO "classroom" ("id","name","building","capacity") VALUES (gen_random_uuid()::text,$1,$2,$3)`, name, building, capacity);
    await expect(insert(" ", null, null)).rejects.toThrow();
    await expect(insert("1", " ", null)).rejects.toThrow();
    await expect(insert("1", null, 0)).rejects.toThrow();
    const { admin, input, room } = await setup();
    await createSection(admin, input("A", [at(room.id)]));
    await expect(prisma.$executeRawUnsafe(`UPDATE "section_meeting" SET "room" = '5'`)).rejects.toThrow();
    await expect(prisma.$executeRawUnsafe(`DELETE FROM "classroom"`)).rejects.toThrow();
  });
});

// --- Booking -----------------------------------------------------------------------------------------------------

const at = (classroomId: string | null, over: Record<string, unknown> = {}) => ({ day: 1, startTime: "09:00", endTime: "10:30", classroomId, room: null, building: null, ...over });

async function setup() {
  const admin = (await createAdminUser()).id;
  const course = await createCourseRow("C-1");
  const term = await createTermRow("T-1"); // 2027-01-10, 100 days
  const room = await createClassroomRow("101");
  const input = (sectionCode: string, meetings: unknown[], termId = term.id) => ({ ...sectionInput(course.id, termId, { sectionCode }), meetings });
  return { admin, course, term, room, input };
}

describe("a section in a classroom", () => {
  it("shows the classroom's current name, stores no copy of it, and ignores typed text", async () => {
    const { admin, room, input } = await setup();
    const created = await createSection(admin, input("A", [at(room.id, { room: "typed", building: "typed" })]));
    expect(created.meetings[0]).toMatchObject({ classroomId: room.id, room: "101", building: "A" });
    expect(await prisma.sectionMeeting.findFirst({ select: { room: true, building: true } })).toEqual({ room: null, building: null });
    await updateClassroom(admin, room.id, { name: "999", building: "Z" });
    expect((await findSection(admin, created.id))?.meetings[0]).toMatchObject({ room: "999", building: "Z" });
  });

  it("is refused when another class has the classroom at that time, says which class, and saves nothing", async () => {
    const { admin, room, input } = await setup();
    await createSection(admin, input("A", [at(room.id)]));
    const error = await errorOf(createSection(admin, input("B", [at(room.id, { startTime: "10:00", endTime: "11:00" })])));
    expect(error.code).toBe("CLASSROOM_CONFLICT");
    expect(error.classroomClash).toEqual({
      classroomName: "101",
      classroomBuilding: "A",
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

  it("is fine back to back, on another day, in another classroom, or in a place typed by hand", async () => {
    const { admin, room, input } = await setup();
    const other = await createClassroomRow("102");
    await createSection(admin, input("A", [at(room.id)]));
    await createSection(admin, input("B", [at(room.id, { startTime: "10:30", endTime: "12:00" })]));
    await createSection(admin, input("C", [at(room.id, { day: 2 })]));
    await createSection(admin, input("D", [at(other.id)]));
    await createSection(admin, input("E", [at(null, { room: "101", building: "A" })]));
    await createSection(admin, input("F", [at(null, { room: "101", building: "A" })]));
    expect(await prisma.section.count()).toBe(6);
  });

  it("compares the dates of the terms: two terms that never run together may share a classroom, two that do may not", async () => {
    const { admin, room, input } = await setup();
    const later = await createTermRow("T-LATER", "2027-04-21"); // the day after T-1 ends (10 January + 100 days = 20 April)
    const during = await createTermRow("T-DURING", "2027-04-20"); // T-1's last day
    await createSection(admin, input("A", [at(room.id)]));
    const error = await errorOf(createSection(admin, input("C", [at(room.id)], during.id)));
    expect(error.classroomClash?.termCode).toBe("T-1");
    await expect(createSection(admin, input("B", [at(room.id)], later.id))).resolves.toMatchObject({ sectionCode: "B" });
  });

  it("can move only to a free classroom, as a draft and after publishing; a refused save changes nothing", async () => {
    const { admin, room, input } = await setup();
    const other = await createClassroomRow("102");
    await createSection(admin, input("A", [at(room.id)]));
    const b = await createSection(admin, input("B", [at(other.id)]));
    const move = () => updateSection(admin, b.id, { ...input("B", [at(room.id)]), capacity: 77 });

    expect(await codeOf(move())).toBe("CLASSROOM_CONFLICT");
    await publishSection(admin, b.id);
    expect(await codeOf(move())).toBe("CLASSROOM_CONFLICT");
    expect(await findSection(admin, b.id)).toMatchObject({ capacity: 30, meetings: [{ classroomId: other.id }] });

    const third = await createClassroomRow("103");
    const moved = await updateSection(admin, b.id, input("B", [at(third.id)]));
    expect(moved.meetings[0]).toMatchObject({ classroomId: third.id, room: "103" });
    // And back to a typed place.
    expect((await updateSection(admin, b.id, input("B", [at(null, { room: "Garden" })]))).meetings[0]).toMatchObject({ classroomId: null, room: "Garden" });
  });

  it("does not clash with itself when it is saved again", async () => {
    const { admin, room, input } = await setup();
    const a = await createSection(admin, input("A", [at(room.id), at(room.id, { day: 3 })]));
    await expect(updateSection(admin, a.id, input("A", [at(room.id), at(room.id, { day: 3 })]))).resolves.toMatchObject({ id: a.id });
    await publishSection(admin, a.id);
    await expect(updateSection(admin, a.id, input("A", [at(room.id), at(room.id, { day: 3 })]))).resolves.toMatchObject({ id: a.id });
  });

  it("checks the first schedule of a published section too", async () => {
    const { admin, room, input } = await setup();
    await createSection(admin, input("A", [at(room.id)]));
    const b = await createSection(admin, input("B", []));
    await publishSection(admin, b.id);
    expect(await codeOf(updateSection(admin, b.id, input("B", [at(room.id)])))).toBe("CLASSROOM_CONFLICT");
    expect((await findSection(admin, b.id))?.meetings).toEqual([]);
  });

  it("frees its classroom when it is cancelled", async () => {
    const { admin, room, input } = await setup();
    const a = await createSection(admin, input("A", [at(room.id)]));
    await cancelSection(admin, a.id);
    await expect(createSection(admin, input("B", [at(room.id)]))).resolves.toMatchObject({ sectionCode: "B" });
  });

  it("refuses a classroom that does not exist, or is inactive; a section that already uses it keeps it", async () => {
    const { admin, room, input } = await setup();
    const a = await createSection(admin, input("A", [at(room.id)]));
    await updateClassroom(admin, room.id, { name: "101", building: "A", isActive: false });
    expect((await errorOf(createSection(admin, input("B", [at("missing")])))).fieldErrors).toEqual({ meetings: "invalidChoice" });
    expect((await errorOf(createSection(admin, input("B", [at(room.id, { day: 5 })])))).fieldErrors).toEqual({ meetings: "classroomInactive" });
    await expect(updateSection(admin, a.id, { ...input("A", [at(room.id)]), capacity: 5 })).resolves.toMatchObject({ capacity: 5 });
  });

  it("still reports a course or a term that does not exist on its own field", async () => {
    const { admin, room, input } = await setup();
    expect((await errorOf(createSection(admin, input("A", [at(room.id)], "missing")))).fieldErrors).toEqual({ termId: "invalidChoice" });
    expect((await errorOf(createSection(admin, { ...input("A", [at(room.id)]), courseId: "missing" }))).fieldErrors).toEqual({ courseId: "invalidChoice" });
  });
});

describe("moving a term's dates", () => {
  const termInput = (term: { code: string; nameEn: string; registrationOpensAt: Date; registrationClosesAt: Date }, startDate: string, endDate: string) => ({
    code: term.code,
    nameEn: term.nameEn,
    nameKm: null,
    startDate,
    endDate,
    registrationOpensAt: utcToCambodiaLocal(term.registrationOpensAt),
    registrationClosesAt: utcToCambodiaLocal(term.registrationClosesAt),
  });

  it("is refused when two classes would then share a classroom, and allowed when they would not", async () => {
    const { admin, room, input } = await setup();
    const next = await createTermRow("T-2", "2027-06-01");
    await createSection(admin, input("A", [at(room.id)]));
    const b = await createSection(admin, input("B", [at(room.id)], next.id));

    const error = await errorOf(updateTerm(admin, next.id, termInput(next, "2027-04-01", "2027-09-01")));
    expect(error.code).toBe("CLASSROOM_CONFLICT");
    expect(error.classroomClash).toMatchObject({ termCode: "T-1", sectionCode: "A" });
    expect((await prisma.term.findUniqueOrThrow({ where: { id: next.id } })).startDate.toISOString().slice(0, 10)).toBe("2027-06-01");

    await expect(updateTerm(admin, next.id, termInput(next, "2027-05-01", "2027-09-01"))).resolves.toMatchObject({ startDate: "2027-05-01" });
    await cancelSection(admin, b.id);
    await expect(updateTerm(admin, next.id, termInput(next, "2027-04-01", "2027-09-01"))).resolves.toMatchObject({ startDate: "2027-04-01" });
  });
});

describe("two administrators at the same time", () => {
  const CLASSROOM_WAITERS = { like1: '%FROM "classroom"%', like2: "%FOR NO KEY UPDATE%" } as const;

  it("only one of several sections that want the same classroom and time is saved", async () => {
    const { admin, room, input } = await setup();
    // Everyone is made to wait at the classroom's lock first, so the requests really do overlap.
    const results = await withOpenTransaction(
      async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "classroom" WHERE "id" = ${room.id} FOR NO KEY UPDATE`;
      },
      async (holder) => {
        const calls = ["A", "B", "C", "D"].map((code) => createSection(admin, input(code, [at(room.id)])).then(() => "OK", (e: unknown) => (e instanceof CatalogError ? e.code : String(e))));
        await waitUntilBlocked(4, CLASSROOM_WAITERS);
        holder.release();
        return Promise.all(calls);
      },
    );
    expect(results.sort()).toEqual(["CLASSROOM_CONFLICT", "CLASSROOM_CONFLICT", "CLASSROOM_CONFLICT", "OK"]);
    expect(await prisma.section.count()).toBe(1);
  });

  it("two sections that want the same two classrooms in opposite order do not deadlock", async () => {
    const { admin, room, input } = await setup();
    const other = await createClassroomRow("102");
    const results = await Promise.all([
      createSection(admin, input("A", [at(room.id), at(other.id, { day: 2 })])),
      createSection(admin, input("B", [at(other.id, { day: 4 }), at(room.id, { day: 5 })])),
    ]);
    expect(results.map((s) => s.sectionCode)).toEqual(["A", "B"]);
  });

  it("a wait that lasts too long is BUSY, and nothing is written", async () => {
    const { admin, room, input } = await setup();
    await withOpenTransaction(
      async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "classroom" WHERE "id" = ${room.id} FOR NO KEY UPDATE`;
      },
      async () => {
        expect(await codeOf(createSection(admin, input("A", [at(room.id)]), { lockTimeoutMs: 100 }))).toBe("BUSY");
      },
    );
    expect(await prisma.section.count()).toBe(0);
  });
});
