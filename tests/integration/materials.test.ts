import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { MATERIALS_PER_SECTION } from "@/domain/materials";
import { addMaterialAction } from "@/features/materials/actions";
import { addMaterial, listMyMaterials, listSectionMaterials, removeMaterial, updateMaterial } from "@/features/materials/materials";
import { registerForSection } from "@/features/registration/registrations";
import { getMyClassList } from "@/features/teaching/teaching";
import { prisma } from "@/server/db";
import { createAdminUser, createCourseRow, createExternalStudent, createInstructorRow, createTermRow, resetCatalogTables } from "../support/catalog-fixtures";
import { assertConnectedToTestDatabase } from "../support/db-name";

// Real PostgreSQL. Who can see a section's materials, who can change them, and what happens on a site without the table.

vi.mock("@/server/session", () => ({ getCurrentUser: async () => null }));

beforeAll(async () => {
  await assertConnectedToTestDatabase(prisma);
});

const codeOf = (work: Promise<unknown>) => work.then(() => "OK", (e: unknown) => (e as { code?: string }).code ?? String(e));
const link = (title = "Week 1", over: Record<string, unknown> = {}) => ({ title, url: "https://drive.google.com/a", note: "", kind: "SLIDES", ...over });

async function createTeacher(id: string, name: string) {
  await prisma.user.create({ data: { id, name, email: `${id}@example.com`, role: "INSTRUCTOR", studentType: null } });
  const { id: instructorId } = await createInstructorRow(name, { email: `${id}@example.com` });
  await prisma.instructor.update({ where: { id: instructorId }, data: { userId: id } });
  return { userId: id, instructorId };
}

let admin: string;
let teacher: { userId: string; instructorId: string };
let other: { userId: string; instructorId: string };
let student: string;
let outsider: string;
let section: string;
let draft: string;
let cancelled: string;
let theirs: string;
let courseId: string;
let termId: string;

beforeEach(async () => {
  await resetCatalogTables();
  admin = (await createAdminUser()).id;
  teacher = await createTeacher("teacher-1", "Dr. Sok Vanna");
  other = await createTeacher("teacher-2", "Mr. Keo Samnang");
  student = (await createExternalStudent("s-1")).id;
  outsider = (await createExternalStudent("s-2")).id;
  courseId = (await createCourseRow()).id;
  termId = (await createTermRow()).id;
  const create = async (sectionCode: string, instructorId: string, status: "DRAFT" | "PUBLISHED" | "CANCELLED") =>
    (await prisma.section.create({ data: { courseId, termId, sectionCode, capacity: 30, instructorId, status, publishedAt: status === "DRAFT" ? null : new Date() } })).id;
  section = await create("A", teacher.instructorId, "PUBLISHED");
  draft = await create("B", teacher.instructorId, "DRAFT");
  cancelled = await create("C", teacher.instructorId, "CANCELLED");
  theirs = await create("D", other.instructorId, "PUBLISHED");
});

const register = (studentId = student, sectionId = section) =>
  prisma.registration.create({ data: { studentId, sectionId, courseId, termId, registeredById: studentId, source: "STUDENT" } });

describe("what a student sees", () => {
  beforeEach(async () => {
    await addMaterial(teacher.userId, section, link("Week 1", { note: "Read before class" }));
    await addMaterial(admin, section, link("Week 2", { url: "https://youtu.be/b", kind: "VIDEO" }));
  });

  it("the materials of a section they are registered in, in the order they were added", async () => {
    await register();
    expect(await listMyMaterials(student, section)).toEqual([
      { id: expect.any(String), title: "Week 1", url: "https://drive.google.com/a", note: "Read before class", kind: "SLIDES" },
      { id: expect.any(String), title: "Week 2", url: "https://youtu.be/b", note: null, kind: "VIDEO" },
    ]);
  });

  it("nothing without an active registration in that very section", async () => {
    expect(await listMyMaterials(student, section)).toBeNull();
    await register(outsider, theirs);
    expect(await listMyMaterials(outsider, section)).toBeNull();
    expect(await listMyMaterials(outsider, theirs)).toEqual([]);
    expect(await listMyMaterials(student, "missing")).toBeNull();
  });

  it("nothing any more once the registration or the section is cancelled", async () => {
    const { id } = await register();
    await prisma.section.update({ where: { id: section }, data: { status: "CANCELLED" } });
    expect(await listMyMaterials(student, section)).toBeNull();
    await prisma.section.update({ where: { id: section }, data: { status: "PUBLISHED" } });
    expect(await listMyMaterials(student, section)).toHaveLength(2);
    await prisma.registration.update({ where: { id }, data: { status: "CANCELLED", cancelledAt: new Date(), cancelledById: student, cancelReason: "STUDENT" } });
    expect(await listMyMaterials(student, section)).toBeNull();
  });

  it("nothing through the functions of the people who manage them, and no way to change them", async () => {
    await register();
    const { id } = (await listMyMaterials(student, section))![0]!;
    expect(await codeOf(listSectionMaterials(student, section))).toBe("FORBIDDEN");
    expect(await codeOf(addMaterial(student, section, link()))).toBe("FORBIDDEN");
    expect(await codeOf(updateMaterial(student, section, id, link("Mine now")))).toBe("FORBIDDEN");
    expect(await codeOf(removeMaterial(student, section, id))).toBe("FORBIDDEN");
    expect((await listMyMaterials(student, section))!.map((m) => m.title)).toEqual(["Week 1", "Week 2"]);
    for (const actor of [teacher.userId, admin, "nobody"]) expect(await codeOf(listMyMaterials(actor, section))).toBe("FORBIDDEN");
  });
});

describe("who can change them", () => {
  it("the section's instructor adds, edits and removes", async () => {
    const { id } = await addMaterial(teacher.userId, section, link());
    await updateMaterial(teacher.userId, section, id, link("Week 1, corrected", { url: "https://example.com/new", kind: "READING" }));
    expect(await listSectionMaterials(teacher.userId, section)).toEqual([{ id, title: "Week 1, corrected", url: "https://example.com/new", note: null, kind: "READING" }]);
    await removeMaterial(teacher.userId, section, id);
    expect(await listSectionMaterials(teacher.userId, section)).toEqual([]);
    expect(await codeOf(removeMaterial(teacher.userId, section, id))).toBe("NOT_FOUND");
  });

  it("an instructor reaches only the published sections they teach", async () => {
    const { id } = await addMaterial(other.userId, theirs, link("Theirs"));
    for (const sectionId of [theirs, draft, cancelled, "missing"]) {
      expect(await codeOf(listSectionMaterials(teacher.userId, sectionId)), sectionId).toBe("NOT_FOUND");
      expect(await codeOf(addMaterial(teacher.userId, sectionId, link())), sectionId).toBe("NOT_FOUND");
    }
    // Naming their own section does not open another section's material.
    expect(await codeOf(updateMaterial(teacher.userId, section, id, link("Changed")))).toBe("NOT_FOUND");
    expect(await codeOf(removeMaterial(teacher.userId, section, id))).toBe("NOT_FOUND");
    expect((await listSectionMaterials(other.userId, theirs))!.map((m) => m.title)).toEqual(["Theirs"]);

    await prisma.section.update({ where: { id: section }, data: { instructorId: other.instructorId } });
    expect(await codeOf(addMaterial(teacher.userId, section, link()))).toBe("NOT_FOUND");
  });

  it("an administrator prepares drafts too, but a cancelled section stays as it was", async () => {
    expect(await codeOf(addMaterial(admin, draft, link()))).toBe("OK");
    expect(await codeOf(addMaterial(admin, theirs, link()))).toBe("OK");
    expect(await codeOf(addMaterial(admin, cancelled, link()))).toBe("SECTION_CANCELLED");
    expect(await listSectionMaterials(admin, cancelled)).toEqual([]);
  });

  it("nobody with a temporary password or a suspended account, and nobody signed out", async () => {
    await prisma.user.update({ where: { id: teacher.userId }, data: { mustChangePassword: true } });
    expect(await codeOf(addMaterial(teacher.userId, section, link()))).toBe("FORBIDDEN");
    expect(await codeOf(addMaterial("nobody", section, link()))).toBe("FORBIDDEN");
    expect(await addMaterialAction(section, link())).toEqual({ ok: false, error: { code: "UNAUTHENTICATED" } });
    expect(await prisma.sectionMaterial.count()).toBe(0);
  });
});

describe("limits", () => {
  it("refuses an unsafe link and saves nothing", async () => {
    await expect(addMaterial(teacher.userId, section, link("", { url: "javascript:alert(1)" }))).rejects.toMatchObject({ code: "VALIDATION", fieldErrors: { title: "required", url: "invalidLink" } });
    expect(await codeOf(addMaterial(teacher.userId, section, null))).toBe("VALIDATION");
    expect(await prisma.sectionMaterial.count()).toBe(0);
  });

  it("the database refuses one too, whoever writes it", async () => {
    const save = (data: { title?: string; url?: string; note?: string }) =>
      prisma.sectionMaterial.create({ data: { sectionId: section, title: "x", url: "https://example.com/", ...data } }).then(() => "saved", (e: unknown) => String(e));
    expect(await save({ url: "javascript:alert(1)" })).toMatch(/section_material_url_chk/);
    expect(await save({ url: "http://example.com/" })).toMatch(/section_material_url_chk/);
    expect(await save({ title: " " })).toMatch(/section_material_title_chk/);
    expect(await save({ note: "" })).toMatch(/section_material_note_chk/);
    expect(await save({})).toBe("saved");
  });

  it("holds the maximum even when two people add the last one together", async () => {
    await prisma.sectionMaterial.createMany({ data: Array.from({ length: MATERIALS_PER_SECTION - 1 }, (_, i) => ({ sectionId: section, title: `Week ${i}`, url: "https://example.com/" })) });
    const results = await Promise.all([codeOf(addMaterial(teacher.userId, section, link())), codeOf(addMaterial(admin, section, link()))]);
    expect(results.sort()).toEqual(["MATERIALS_FULL", "OK"]);
    expect(await prisma.sectionMaterial.count()).toBe(MATERIALS_PER_SECTION);
  });
});

describe("a site that has not run the migration", () => {
  it("shows nothing, refuses changes, and everything else works", async () => {
    await register();
    await prisma.$executeRawUnsafe('ALTER TABLE "section_material" RENAME TO "section_material_away"');
    try {
      expect(await listMyMaterials(student, section)).toBeNull();
      expect(await listSectionMaterials(teacher.userId, section)).toBeNull();
      expect(await listSectionMaterials(admin, section)).toBeNull();
      expect(await codeOf(addMaterial(teacher.userId, section, link()))).toBe("MATERIALS_NOT_READY");
      expect(await codeOf(getMyClassList(teacher.userId, section))).toBe("OK");
      expect(await codeOf(registerForSection(outsider, { sectionId: section }, { clock: () => new Date("2026-12-15T03:00:00Z") }))).toBe("OK");
    } finally {
      await prisma.$executeRawUnsafe('ALTER TABLE "section_material_away" RENAME TO "section_material"');
    }
    expect(await listMyMaterials(student, section)).toEqual([]);
  });
});
