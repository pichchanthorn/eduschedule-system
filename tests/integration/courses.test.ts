import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createCourse, findCourse, listCourses, updateCourse } from "@/features/catalog/courses";
import { CatalogError, type CatalogErrorCode } from "@/features/catalog/errors";
import { prisma } from "@/server/db";
import { createAdminUser, createExternalStudent, resetCatalogTables, validCourse } from "../support/catalog-fixtures";
import { assertConnectedToTestDatabase } from "../support/db-name";

// Real PostgreSQL, real Prisma. These call the data functions directly, which is where the
// authorization, validation and persistence rules live (the server actions are thin wrappers
// and are covered in course-actions.test.ts).

beforeAll(async () => {
  await assertConnectedToTestDatabase(prisma);
});

beforeEach(async () => {
  await resetCatalogTables();
});

async function catalogErrorOf(work: Promise<unknown>): Promise<CatalogError> {
  try {
    await work;
  } catch (error) {
    if (error instanceof CatalogError) return error;
    throw error;
  }
  throw new Error("Expected a CatalogError, but the call succeeded");
}

async function expectCode(work: Promise<unknown>, code: CatalogErrorCode) {
  expect((await catalogErrorOf(work)).code).toBe(code);
}

const courseCount = () => prisma.course.count();

describe("createCourse", () => {
  it("creates a course for an admin and returns only the safe fields", async () => {
    const admin = await createAdminUser();
    const created = await createCourse(admin.id, { ...validCourse, titleKm: "ការវិភាគប្រព័ន្ធ", description: "Intro" });

    expect(created).toMatchObject({
      code: "SAD101",
      titleEn: "Systems Analysis and Design",
      titleKm: "ការវិភាគប្រព័ន្ធ",
      description: "Intro",
      credits: 3,
    });
    expect(created.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(Object.keys(created).sort()).toEqual(["code", "credits", "description", "id", "titleEn", "titleKm"]);
    expect(await courseCount()).toBe(1);
  });

  it("stores trimmed text and NULL (not an empty string) for blank optional fields", async () => {
    const admin = await createAdminUser();
    await createCourse(admin.id, { code: "  SAD101 ", titleEn: " Title ", titleKm: "   ", description: "", credits: 3 });

    const rows = await prisma.$queryRawUnsafe<{ code: string; title_en: string; title_km: string | null; description: string | null }[]>(
      `SELECT code, title_en, title_km, description FROM course`,
    );
    expect(rows).toEqual([{ code: "SAD101", title_en: "Title", title_km: null, description: null }]);
  });

  it("generates the id itself and ignores any id, timestamp or other field the caller sends", async () => {
    const admin = await createAdminUser();
    const created = await createCourse(admin.id, { ...validCourse, id: "attacker-chosen", createdAt: new Date(0) });
    expect(created.id).not.toBe("attacker-chosen");
    expect(await prisma.course.findUnique({ where: { id: "attacker-chosen" } })).toBeNull();
  });

  it("refuses a student and writes nothing", async () => {
    const student = await createExternalStudent();
    await expectCode(createCourse(student.id, validCourse), "FORBIDDEN");
    expect(await courseCount()).toBe(0);
  });

  it("refuses an actor id that does not exist and writes nothing", async () => {
    await expectCode(createCourse("no-such-user", validCourse), "FORBIDDEN");
    expect(await courseCount()).toBe(0);
  });

  it("refuses an admin who has not yet replaced a temporary password", async () => {
    const pending = await createAdminUser("admin-pending", { mustChangePassword: true });
    await expectCode(createCourse(pending.id, validCourse), "FORBIDDEN");
    expect(await courseCount()).toBe(0);
  });

  it("checks authorization before validating, so a non-admin learns nothing about the rules", async () => {
    const student = await createExternalStudent();
    const error = await catalogErrorOf(createCourse(student.id, { credits: 0 }));
    expect(error.code).toBe("FORBIDDEN");
    expect(error.fieldErrors).toBeUndefined();
  });

  it("validates on the server even if the browser checks were bypassed", async () => {
    const admin = await createAdminUser();
    const error = await catalogErrorOf(createCourse(admin.id, { code: "", titleEn: "", credits: 0 }));
    expect(error.code).toBe("VALIDATION");
    expect(error.fieldErrors).toEqual({ code: "required", titleEn: "required", credits: "positiveInteger" });
    expect(await courseCount()).toBe(0);
  });

  it.each([
    ["zero credits", { credits: 0 }, "credits"],
    ["fractional credits", { credits: 2.5 }, "credits"],
    ["a control character in the code", { code: "SAD\t101" }, "code"],
    ["an over-long code", { code: "x".repeat(33) }, "code"],
    ["credits larger than the database allows", { credits: 2_147_483_648 }, "credits"],
  ])("rejects %s before it can reach the database", async (_label, patch, field) => {
    const admin = await createAdminUser();
    const error = await catalogErrorOf(createCourse(admin.id, { ...validCourse, ...patch }));
    expect(error.code).toBe("VALIDATION");
    expect(Object.keys(error.fieldErrors ?? {})).toEqual([field]);
    expect(await courseCount()).toBe(0);
  });

  it("rejects a duplicate code with COURSE_CODE_TAKEN and keeps one row", async () => {
    const admin = await createAdminUser();
    await createCourse(admin.id, validCourse);
    await expectCode(createCourse(admin.id, { ...validCourse, titleEn: "Another title" }), "COURSE_CODE_TAKEN");
    expect(await courseCount()).toBe(1);
  });

  it("lets only one of two simultaneous creates with the same code win", async () => {
    const admin = await createAdminUser();
    const results = await Promise.allSettled([createCourse(admin.id, validCourse), createCourse(admin.id, validCourse)]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]!.reason).toBeInstanceOf(CatalogError);
    expect((rejected[0]!.reason as CatalogError).code).toBe("COURSE_CODE_TAKEN");
    expect(await courseCount()).toBe(1);
  });

  it("treats codes that differ only by letter case as different (matching is exact; no case rule is assumed)", async () => {
    const admin = await createAdminUser();
    await createCourse(admin.id, { ...validCourse, code: "sad101" });
    await createCourse(admin.id, { ...validCourse, code: "SAD101" });
    expect(await courseCount()).toBe(2);
  });
});

describe("updateCourse", () => {
  it("changes every editable field and returns the new values", async () => {
    const admin = await createAdminUser();
    const { id } = await createCourse(admin.id, validCourse);

    const updated = await updateCourse(admin.id, id, {
      code: "SAD102",
      titleEn: "New title",
      titleKm: "ចំណងជើងថ្មី",
      description: "New description",
      credits: 4,
    });

    expect(updated).toEqual({
      id,
      code: "SAD102",
      titleEn: "New title",
      titleKm: "ចំណងជើងថ្មី",
      description: "New description",
      credits: 4,
    });
    expect(await findCourse(admin.id, id)).toEqual(updated);
    expect(await courseCount()).toBe(1);
  });

  it("can clear the optional fields back to NULL", async () => {
    const admin = await createAdminUser();
    const { id } = await createCourse(admin.id, { ...validCourse, titleKm: "ខ្មែរ", description: "d" });
    const updated = await updateCourse(admin.id, id, { ...validCourse, titleKm: "", description: "  " });
    expect(updated.titleKm).toBeNull();
    expect(updated.description).toBeNull();
  });

  it("allows saving a course that keeps its own code", async () => {
    const admin = await createAdminUser();
    const { id } = await createCourse(admin.id, validCourse);
    const updated = await updateCourse(admin.id, id, { ...validCourse, credits: 5 });
    expect(updated.credits).toBe(5);
  });

  it("rejects a code that another course already uses and leaves the course unchanged", async () => {
    const admin = await createAdminUser();
    await createCourse(admin.id, { ...validCourse, code: "A-100" });
    const second = await createCourse(admin.id, { ...validCourse, code: "B-200" });

    await expectCode(updateCourse(admin.id, second.id, { ...validCourse, code: "A-100", credits: 9 }), "COURSE_CODE_TAKEN");
    expect(await findCourse(admin.id, second.id)).toMatchObject({ code: "B-200", credits: 3 });
  });

  it("fails with NOT_FOUND for an unknown id and never creates a course", async () => {
    const admin = await createAdminUser();
    await expectCode(updateCourse(admin.id, "no-such-course", validCourse), "NOT_FOUND");
    expect(await courseCount()).toBe(0);
  });

  it("refuses a student and leaves the course untouched", async () => {
    const admin = await createAdminUser();
    const student = await createExternalStudent();
    const { id } = await createCourse(admin.id, validCourse);

    await expectCode(updateCourse(student.id, id, { ...validCourse, titleEn: "Hijacked", credits: 1 }), "FORBIDDEN");
    expect(await findCourse(admin.id, id)).toMatchObject({ titleEn: "Systems Analysis and Design", credits: 3 });
  });

  it("rejects invalid input and leaves the course untouched", async () => {
    const admin = await createAdminUser();
    const { id } = await createCourse(admin.id, validCourse);

    const error = await catalogErrorOf(updateCourse(admin.id, id, { ...validCourse, credits: 0 }));
    expect(error.code).toBe("VALIDATION");
    expect(error.fieldErrors).toEqual({ credits: "positiveInteger" });
    expect(await findCourse(admin.id, id)).toMatchObject({ credits: 3 });
  });
});

describe("listCourses and findCourse", () => {
  it("lists every course ordered by code", async () => {
    const admin = await createAdminUser();
    for (const code of ["C-300", "A-100", "B-200"]) {
      await createCourse(admin.id, { ...validCourse, code });
    }
    expect((await listCourses(admin.id)).map((course) => course.code)).toEqual(["A-100", "B-200", "C-300"]);
  });

  it("returns an empty list when there are no courses", async () => {
    const admin = await createAdminUser();
    expect(await listCourses(admin.id)).toEqual([]);
  });

  it("returns only the safe fields", async () => {
    const admin = await createAdminUser();
    await createCourse(admin.id, validCourse);
    const [course] = await listCourses(admin.id);
    expect(Object.keys(course!).sort()).toEqual(["code", "credits", "description", "id", "titleEn", "titleKm"]);
  });

  it("finds a course by id, and returns null for an unknown id", async () => {
    const admin = await createAdminUser();
    const { id } = await createCourse(admin.id, validCourse);
    expect(await findCourse(admin.id, id)).toMatchObject({ id, code: "SAD101" });
    expect(await findCourse(admin.id, "no-such-course")).toBeNull();
  });

  it("refuses a student for both list and find", async () => {
    const admin = await createAdminUser();
    const student = await createExternalStudent();
    const { id } = await createCourse(admin.id, validCourse);
    await expectCode(listCourses(student.id), "FORBIDDEN");
    await expectCode(findCourse(student.id, id), "FORBIDDEN");
  });
});
