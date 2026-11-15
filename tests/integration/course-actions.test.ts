import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createPosterUpload } from "@/features/catalog/poster-upload/posters";
import type { ProcessedPoster } from "@/features/catalog/poster-upload/process-image";
import { prisma } from "@/server/db";
import { createAdminUser, createExternalStudent, resetCatalogTables, validCourse } from "../support/catalog-fixtures";
import { assertConnectedToTestDatabase } from "../support/db-name";

// Only the session lookup is replaced: a real sign-in cookie needs a request context. The actions,
// the authorization checks, validation, Prisma and PostgreSQL below it are all real.
const session = vi.hoisted(() => ({ current: null as { id: string; mustChangePassword: boolean } | null }));
vi.mock("@/server/session", () => ({ getCurrentUser: async () => session.current }));

const { createCourseAction, discardPosterUploadAction, updateCourseAction } = await import("@/features/catalog/actions");

beforeAll(async () => {
  await assertConnectedToTestDatabase(prisma);
});

beforeEach(async () => {
  await resetCatalogTables();
  session.current = null;
});

afterEach(() => {
  vi.restoreAllMocks();
});

const courseCount = () => prisma.course.count();

describe("createCourseAction", () => {
  it("returns UNAUTHENTICATED when nobody is signed in, and writes nothing", async () => {
    session.current = null;
    expect(await createCourseAction(validCourse)).toEqual({ ok: false, error: { code: "UNAUTHENTICATED" } });
    expect(await courseCount()).toBe(0);
  });

  it("returns FORBIDDEN for an admin who must still change a temporary password", async () => {
    const admin = await createAdminUser("admin-pending", { mustChangePassword: true });
    session.current = { id: admin.id, mustChangePassword: true };
    expect(await createCourseAction(validCourse)).toEqual({ ok: false, error: { code: "FORBIDDEN" } });
    expect(await courseCount()).toBe(0);
  });

  it("returns FORBIDDEN for a signed-in student, and writes nothing", async () => {
    const student = await createExternalStudent();
    session.current = { id: student.id, mustChangePassword: false };
    expect(await createCourseAction(validCourse)).toEqual({ ok: false, error: { code: "FORBIDDEN" } });
    expect(await courseCount()).toBe(0);
  });

  it("does not trust the session alone: a stale session for a user who is no longer an admin is refused", async () => {
    const demoted = await createExternalStudent("was-admin");
    session.current = { id: demoted.id, mustChangePassword: false };
    expect(await createCourseAction(validCourse)).toEqual({ ok: false, error: { code: "FORBIDDEN" } });
  });

  it("creates a course for an admin and returns it", async () => {
    const admin = await createAdminUser();
    session.current = { id: admin.id, mustChangePassword: false };

    const result = await createCourseAction({ ...validCourse, titleKm: "ការវិភាគប្រព័ន្ធ" });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data).toMatchObject({ code: "SAD101", titleKm: "ការវិភាគប្រព័ន្ធ", credits: 3 });
    }
    expect(await courseCount()).toBe(1);
  });

  it("returns VALIDATION with one message key per invalid field", async () => {
    const admin = await createAdminUser();
    session.current = { id: admin.id, mustChangePassword: false };

    const result = await createCourseAction({ code: " ", titleEn: "", credits: 0 });
    expect(result).toEqual({
      ok: false,
      error: { code: "VALIDATION", fieldErrors: { code: "required", titleEn: "required", credits: "positiveInteger" } },
    });
    expect(await courseCount()).toBe(0);
  });

  it("returns VALIDATION for input that is not even an object", async () => {
    const admin = await createAdminUser();
    session.current = { id: admin.id, mustChangePassword: false };
    for (const junk of [null, undefined, "SAD101", 42, []]) {
      const result = await createCourseAction(junk);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.code).toBe("VALIDATION");
    }
    expect(await courseCount()).toBe(0);
  });

  it("returns COURSE_CODE_TAKEN for a duplicate code", async () => {
    const admin = await createAdminUser();
    session.current = { id: admin.id, mustChangePassword: false };
    await createCourseAction(validCourse);
    expect(await createCourseAction(validCourse)).toEqual({ ok: false, error: { code: "COURSE_CODE_TAKEN" } });
    expect(await courseCount()).toBe(1);
  });

  it("returns UNKNOWN, and logs only the error type, when something unexpected fails", async () => {
    const admin = await createAdminUser();
    session.current = { id: admin.id, mustChangePassword: false };
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(prisma.course, "create").mockRejectedValueOnce(new Error("connection details: secret-host"));

    const result = await createCourseAction(validCourse);

    expect(result).toEqual({ ok: false, error: { code: "UNKNOWN" } });
    expect(log).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(log.mock.calls)).not.toContain("secret-host");
  });
});

describe("updateCourseAction", () => {
  it("returns UNAUTHENTICATED when nobody is signed in, even for a malformed id", async () => {
    expect(await updateCourseAction("whatever", validCourse)).toEqual({ ok: false, error: { code: "UNAUTHENTICATED" } });
    expect(await updateCourseAction(undefined, validCourse)).toEqual({ ok: false, error: { code: "UNAUTHENTICATED" } });
  });

  it("returns FORBIDDEN for a student and leaves the course unchanged", async () => {
    const admin = await createAdminUser();
    const student = await createExternalStudent();
    session.current = { id: admin.id, mustChangePassword: false };
    const created = await createCourseAction(validCourse);
    if (!created.ok) throw new Error("setup failed");

    session.current = { id: student.id, mustChangePassword: false };
    expect(await updateCourseAction(created.data.id, { ...validCourse, credits: 1 })).toEqual({
      ok: false,
      error: { code: "FORBIDDEN" },
    });
    expect(await prisma.course.findUnique({ where: { id: created.data.id } })).toMatchObject({ credits: 3 });
  });

  it("updates a course for an admin", async () => {
    const admin = await createAdminUser();
    session.current = { id: admin.id, mustChangePassword: false };
    const created = await createCourseAction(validCourse);
    if (!created.ok) throw new Error("setup failed");

    const result = await updateCourseAction(created.data.id, { ...validCourse, titleEn: "Renamed", credits: 4 });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data).toMatchObject({ id: created.data.id, titleEn: "Renamed", credits: 4 });
  });

  it("returns NOT_FOUND for an unknown id and for an id that is not a string", async () => {
    const admin = await createAdminUser();
    session.current = { id: admin.id, mustChangePassword: false };

    for (const id of ["no-such-course", "", undefined, null, 7, {}]) {
      expect(await updateCourseAction(id, validCourse)).toEqual({ ok: false, error: { code: "NOT_FOUND" } });
    }
    expect(await courseCount()).toBe(0);
  });

  it("returns VALIDATION and COURSE_CODE_TAKEN like create does", async () => {
    const admin = await createAdminUser();
    session.current = { id: admin.id, mustChangePassword: false };
    await createCourseAction({ ...validCourse, code: "A-100" });
    const second = await createCourseAction({ ...validCourse, code: "B-200" });
    if (!second.ok) throw new Error("setup failed");

    expect(await updateCourseAction(second.data.id, { ...validCourse, code: "A-100" })).toEqual({
      ok: false,
      error: { code: "COURSE_CODE_TAKEN" },
    });
    expect(await updateCourseAction(second.data.id, { ...validCourse, credits: 0 })).toEqual({
      ok: false,
      error: { code: "VALIDATION", fieldErrors: { credits: "positiveInteger" } },
    });
  });
});

describe("course poster through the actions", () => {
  it("saves a chosen poster on create and update, and an update that leaves it out keeps it", async () => {
    const admin = await createAdminUser();
    session.current = { id: admin.id, mustChangePassword: false };

    const created = await createCourseAction({ ...validCourse, imageKey: "programming" });
    expect(created.ok).toBe(true);
    if (!created.ok) throw new Error("setup failed");
    expect(created.data.imageKey).toBe("programming");

    const renamed = await updateCourseAction(created.data.id, { ...validCourse, titleEn: "Renamed" });
    expect(renamed.ok && renamed.data).toMatchObject({ titleEn: "Renamed", imageKey: "programming" });

    const cleared = await updateCourseAction(created.data.id, { ...validCourse, imageKey: null });
    expect(cleared.ok && cleared.data).toMatchObject({ imageKey: null });
  });

  it("returns a message on the imageKey field for an unknown poster, and writes nothing", async () => {
    const admin = await createAdminUser();
    session.current = { id: admin.id, mustChangePassword: false };

    expect(await createCourseAction({ ...validCourse, imageKey: "chemistry" })).toEqual({
      ok: false,
      error: { code: "VALIDATION", fieldErrors: { imageKey: "invalidChoice" } },
    });
    expect(await courseCount()).toBe(0);
  });
});

describe("discardPosterUploadAction", () => {
  /** A converted poster with tiny bytes that satisfy the table's CHECK constraints. */
  const fakePoster = (): ProcessedPoster => ({
    large: { bytes: Buffer.alloc(64, 1), width: 1280, height: 720 },
    small: { bytes: Buffer.alloc(32, 1), width: 640, height: 360 },
    source: { format: "png", width: 1600, height: 900 },
  });
  const uploadCount = () => prisma.coursePosterUpload.count();

  it("returns UNAUTHENTICATED when nobody is signed in, and deletes nothing", async () => {
    const admin = await createAdminUser();
    const { id } = await createPosterUpload(admin.id, fakePoster());
    session.current = null;
    expect(await discardPosterUploadAction(id)).toEqual({ ok: false, error: { code: "UNAUTHENTICATED" } });
    expect(await uploadCount()).toBe(1);
  });

  it("returns FORBIDDEN for a signed-in student, and deletes nothing", async () => {
    const admin = await createAdminUser();
    const student = await createExternalStudent();
    const { id } = await createPosterUpload(admin.id, fakePoster());
    session.current = { id: student.id, mustChangePassword: false };
    expect(await discardPosterUploadAction(id)).toEqual({ ok: false, error: { code: "FORBIDDEN" } });
    expect(await uploadCount()).toBe(1);
  });

  it("returns FORBIDDEN for an admin who must still change a temporary password", async () => {
    const admin = await createAdminUser();
    const { id } = await createPosterUpload(admin.id, fakePoster());
    session.current = { id: admin.id, mustChangePassword: true };
    expect(await discardPosterUploadAction(id)).toEqual({ ok: false, error: { code: "FORBIDDEN" } });
    expect(await uploadCount()).toBe(1);
  });

  it("does not trust the session alone: a stale session for a user who is no longer an admin is refused", async () => {
    const admin = await createAdminUser();
    const { id } = await createPosterUpload(admin.id, fakePoster());
    const demoted = await createExternalStudent("was-admin");
    session.current = { id: demoted.id, mustChangePassword: false };
    expect(await discardPosterUploadAction(id)).toEqual({ ok: false, error: { code: "FORBIDDEN" } });
    expect(await uploadCount()).toBe(1);
  });

  it("deletes the admin's own unsaved upload, and a repeat is a harmless no-op", async () => {
    const admin = await createAdminUser();
    const { id } = await createPosterUpload(admin.id, fakePoster());
    session.current = { id: admin.id, mustChangePassword: false };
    expect(await discardPosterUploadAction(id)).toEqual({ ok: true, data: { deleted: true } });
    expect(await uploadCount()).toBe(0);
    expect(await discardPosterUploadAction(id)).toEqual({ ok: true, data: { deleted: false } });
  });

  it("does not delete another admin's upload, and says the same as for an unknown one", async () => {
    const owner = await createAdminUser("admin-1");
    const other = await createAdminUser("admin-2");
    const { id } = await createPosterUpload(owner.id, fakePoster());
    session.current = { id: other.id, mustChangePassword: false };
    expect(await discardPosterUploadAction(id)).toEqual({ ok: true, data: { deleted: false } });
    expect(await uploadCount()).toBe(1);
  });

  it("does not delete an upload that a course uses", async () => {
    const admin = await createAdminUser();
    const { id } = await createPosterUpload(admin.id, fakePoster());
    session.current = { id: admin.id, mustChangePassword: false };
    const created = await createCourseAction({ ...validCourse, posterUploadId: id });
    expect(created.ok && created.data.posterUploadId).toBe(id);
    expect(await discardPosterUploadAction(id)).toEqual({ ok: true, data: { deleted: false } });
    expect(await uploadCount()).toBe(1);
  });

  it("an id that is not a string, or not a uuid, is a harmless no-op", async () => {
    const admin = await createAdminUser();
    await createPosterUpload(admin.id, fakePoster());
    session.current = { id: admin.id, mustChangePassword: false };
    for (const bad of [null, undefined, 5, {}, [], "", "not-a-uuid"]) {
      expect(await discardPosterUploadAction(bad), String(bad)).toEqual({ ok: true, data: { deleted: false } });
    }
    expect(await uploadCount()).toBe(1);
  });
});
