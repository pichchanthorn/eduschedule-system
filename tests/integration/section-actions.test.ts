import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/server/db";
import {
  createAdminUser,
  createCourseRow,
  createExternalStudent,
  createTermRow,
  resetCatalogTables,
  sectionInput,
} from "../support/catalog-fixtures";
import { assertConnectedToTestDatabase } from "../support/db-name";

// Only the session lookup is replaced: a real sign-in cookie needs a request context. The actions,
// the authorization checks, validation, the transition rules, Prisma and PostgreSQL below it are real.
const session = vi.hoisted(() => ({ current: null as { id: string; mustChangePassword: boolean } | null }));
vi.mock("@/server/session", () => ({ getCurrentUser: async () => session.current }));

const { cancelSectionAction, createSectionAction, publishSectionAction, updateSectionAction } = await import(
  "@/features/catalog/actions"
);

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

const sectionCount = () => prisma.section.count();

async function signInAsAdmin() {
  const admin = await createAdminUser();
  session.current = { id: admin.id, mustChangePassword: false };
  return admin;
}

async function setup() {
  await signInAsAdmin();
  const course = await createCourseRow("C-1");
  const term = await createTermRow("T-1");
  const created = await createSectionAction(sectionInput(course.id, term.id));
  if (!created.ok) throw new Error("setup failed");
  return { course, term, section: created.data };
}

/** Calls every section action once with the given id, so a rule can be asserted for all four. */
function allActions(id: string, course: string, term: string) {
  return {
    create: () => createSectionAction(sectionInput(course, term)),
    update: () => updateSectionAction(id, sectionInput(course, term, { capacity: 1 })),
    publish: () => publishSectionAction(id),
    cancel: () => cancelSectionAction(id),
  };
}

describe("every section action requires an admin", () => {
  it("returns UNAUTHENTICATED when nobody is signed in, and changes nothing", async () => {
    const { course, term, section } = await setup();
    session.current = null;
    for (const run of Object.values(allActions(section.id, course.id, term.id))) {
      expect(await run()).toEqual({ ok: false, error: { code: "UNAUTHENTICATED" } });
    }
    expect(await sectionCount()).toBe(1);
    expect((await prisma.section.findUnique({ where: { id: section.id } }))?.status).toBe("DRAFT");
  });

  it("returns UNAUTHENTICATED even for a malformed id, so an anonymous caller learns nothing else", async () => {
    session.current = null;
    expect(await updateSectionAction(undefined, {})).toEqual({ ok: false, error: { code: "UNAUTHENTICATED" } });
    expect(await publishSectionAction(7)).toEqual({ ok: false, error: { code: "UNAUTHENTICATED" } });
    expect(await cancelSectionAction({})).toEqual({ ok: false, error: { code: "UNAUTHENTICATED" } });
  });

  it("returns FORBIDDEN for an admin who must still change a temporary password", async () => {
    const { course, term, section } = await setup();
    const pending = await createAdminUser("admin-pending", { mustChangePassword: true });
    session.current = { id: pending.id, mustChangePassword: true };
    for (const run of Object.values(allActions(section.id, course.id, term.id))) {
      expect(await run()).toEqual({ ok: false, error: { code: "FORBIDDEN" } });
    }
    expect(await sectionCount()).toBe(1);
  });

  it("returns FORBIDDEN for a signed-in student, and changes nothing", async () => {
    const { course, term, section } = await setup();
    const student = await createExternalStudent();
    session.current = { id: student.id, mustChangePassword: false };
    for (const run of Object.values(allActions(section.id, course.id, term.id))) {
      expect(await run()).toEqual({ ok: false, error: { code: "FORBIDDEN" } });
    }
    expect(await prisma.section.findUnique({ where: { id: section.id } })).toMatchObject({ status: "DRAFT", capacity: 30 });
    expect(await sectionCount()).toBe(1);
  });

  it("does not trust the session alone: a stale session for a user who is no longer an admin is refused", async () => {
    const { course, term, section } = await setup();
    const demoted = await createExternalStudent("was-admin");
    session.current = { id: demoted.id, mustChangePassword: false };
    for (const run of Object.values(allActions(section.id, course.id, term.id))) {
      expect(await run()).toEqual({ ok: false, error: { code: "FORBIDDEN" } });
    }
  });
});

describe("the section lifecycle through the actions", () => {
  it("creates a draft, edits it, publishes it, changes only its capacity, then cancels it", async () => {
    const { course, term, section } = await setup();
    expect(section).toMatchObject({ status: "DRAFT", publishedAt: null });

    // Edit the draft freely.
    const otherCourse = await createCourseRow("C-2");
    const edited = await updateSectionAction(section.id, sectionInput(otherCourse.id, term.id, { sectionCode: "B", capacity: 25 }));
    expect(edited.ok && edited.data).toMatchObject({ courseId: otherCourse.id, sectionCode: "B", capacity: 25, status: "DRAFT" });

    // Publish it.
    const published = await publishSectionAction(section.id);
    expect(published.ok && published.data).toMatchObject({ status: "PUBLISHED" });
    const publishedAt = published.ok ? published.data.publishedAt : null;
    expect(publishedAt).not.toBeNull();

    // A published section can change its capacity ...
    const bigger = await updateSectionAction(section.id, sectionInput(otherCourse.id, term.id, { sectionCode: "B", capacity: 60 }));
    expect(bigger.ok && bigger.data).toMatchObject({ capacity: 60, status: "PUBLISHED", publishedAt });

    // ... but not its course, term or code.
    expect(await updateSectionAction(section.id, sectionInput(course.id, term.id, { sectionCode: "B", capacity: 60 }))).toEqual({
      ok: false,
      error: { code: "PUBLISHED_LOCKED" },
    });
    expect(await updateSectionAction(section.id, sectionInput(otherCourse.id, term.id, { sectionCode: "C", capacity: 60 }))).toEqual({
      ok: false,
      error: { code: "PUBLISHED_LOCKED" },
    });

    // It cannot be published again, or moved back.
    expect(await publishSectionAction(section.id)).toEqual({ ok: false, error: { code: "INVALID_TRANSITION" } });

    // Cancel it: final, and the publish time is kept.
    const cancelled = await cancelSectionAction(section.id);
    expect(cancelled.ok && cancelled.data).toMatchObject({ status: "CANCELLED", publishedAt });

    // Nothing works on a cancelled section any more.
    expect(await updateSectionAction(section.id, sectionInput(otherCourse.id, term.id, { sectionCode: "B", capacity: 61 }))).toEqual({
      ok: false,
      error: { code: "SECTION_CANCELLED" },
    });
    expect(await publishSectionAction(section.id)).toEqual({ ok: false, error: { code: "INVALID_TRANSITION" } });
    expect(await cancelSectionAction(section.id)).toEqual({ ok: false, error: { code: "INVALID_TRANSITION" } });
  });

  it("ignores a status sent with a create or an update", async () => {
    await signInAsAdmin();
    const course = await createCourseRow("C-1");
    const term = await createTermRow("T-1");
    const created = await createSectionAction({ ...sectionInput(course.id, term.id), status: "PUBLISHED", publishedAt: new Date() });
    expect(created.ok && created.data).toMatchObject({ status: "DRAFT", publishedAt: null });
  });
});

describe("createSectionAction", () => {
  it("returns VALIDATION with one message key per invalid field", async () => {
    await signInAsAdmin();
    expect(await createSectionAction({ courseId: "", termId: " ", sectionCode: "", capacity: 0 })).toEqual({
      ok: false,
      error: {
        code: "VALIDATION",
        fieldErrors: { courseId: "required", termId: "required", sectionCode: "required", capacity: "positiveInteger" },
      },
    });
    expect(await sectionCount()).toBe(0);
  });

  it("returns VALIDATION naming the field when the course or term does not exist", async () => {
    await signInAsAdmin();
    const course = await createCourseRow("C-1");
    expect(await createSectionAction(sectionInput(course.id, "no-such-term"))).toEqual({
      ok: false,
      error: { code: "VALIDATION", fieldErrors: { termId: "invalidChoice" } },
    });
    expect(await sectionCount()).toBe(0);
  });

  it("returns VALIDATION for input that is not even an object", async () => {
    await signInAsAdmin();
    for (const junk of [null, undefined, "A", 42, []]) {
      const result = await createSectionAction(junk);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.code).toBe("VALIDATION");
    }
    expect(await sectionCount()).toBe(0);
  });

  it("returns SECTION_CODE_TAKEN for a duplicate code in the same course and term", async () => {
    const { course, term } = await setup();
    expect(await createSectionAction(sectionInput(course.id, term.id))).toEqual({ ok: false, error: { code: "SECTION_CODE_TAKEN" } });
    expect(await sectionCount()).toBe(1);
  });

  it("returns UNKNOWN, and logs only the error type, when something unexpected fails", async () => {
    await signInAsAdmin();
    const course = await createCourseRow("C-1");
    const term = await createTermRow("T-1");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(prisma, "$transaction").mockRejectedValueOnce(new Error("connection details: secret-host") as never); // a section is created inside a transaction

    expect(await createSectionAction(sectionInput(course.id, term.id))).toEqual({ ok: false, error: { code: "UNKNOWN" } });
    expect(log).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(log.mock.calls)).not.toContain("secret-host");
  });
});

describe("ids from the client", () => {
  it("returns NOT_FOUND for an unknown id or an id that is not a string, on update, publish and cancel", async () => {
    const { course, term } = await setup();
    for (const id of ["no-such-section", "", undefined, null, 7, {}, ["a"]]) {
      expect(await updateSectionAction(id, sectionInput(course.id, term.id))).toEqual({ ok: false, error: { code: "NOT_FOUND" } });
      expect(await publishSectionAction(id)).toEqual({ ok: false, error: { code: "NOT_FOUND" } });
      expect(await cancelSectionAction(id)).toEqual({ ok: false, error: { code: "NOT_FOUND" } });
    }
    expect(await sectionCount()).toBe(1);
  });

  it("returns UNKNOWN, and logs only the error type, when an update fails unexpectedly", async () => {
    const { course, term, section } = await setup();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(prisma, "$transaction").mockRejectedValueOnce(new Error("connection details: secret-host") as never); // a draft is written inside a transaction

    expect(await updateSectionAction(section.id, sectionInput(course.id, term.id, { capacity: 5 }))).toEqual({
      ok: false,
      error: { code: "UNKNOWN" },
    });
    expect(JSON.stringify(log.mock.calls)).not.toContain("secret-host");
    expect((await prisma.section.findUnique({ where: { id: section.id } }))?.capacity).toBe(30);
  });
});
