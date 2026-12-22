import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { CatalogError, type CatalogErrorCode } from "@/features/catalog/errors";
import {
  cancelSection,
  createSection,
  findSection,
  listSections,
  publishSection,
  updateSection,
} from "@/features/catalog/sections";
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

// Real PostgreSQL, real Prisma. These call the data functions directly, which is where the
// authorization, the transition rules, the published-section lock and the persistence rules live (the
// server actions are thin wrappers and are covered in section-actions.test.ts).

beforeAll(async () => {
  await assertConnectedToTestDatabase(prisma);
});

beforeEach(async () => {
  await resetCatalogTables();
});

afterEach(() => {
  vi.restoreAllMocks();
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

/** The row exactly as PostgreSQL holds it. Text casts, so no driver conversion can hide anything. */
async function raw(id: string) {
  const rows = await prisma.$queryRawUnsafe<
    { status: string; published_at: string | null; course_id: string; term_id: string; section_code: string; capacity: number }[]
  >(
    `SELECT status::text AS status, published_at::text AS published_at, course_id, term_id, section_code, capacity
       FROM section WHERE id = $1`,
    id,
  );
  return rows[0];
}

const sectionCount = () => prisma.section.count();

/** An admin, a course and a term. */
async function world() {
  const admin = await createAdminUser();
  const course = await createCourseRow("C-1");
  const term = await createTermRow("T-1");
  return { admin, course, term };
}

/** A world plus one draft section. */
async function withDraft(over: { sectionCode?: string; capacity?: number } = {}) {
  const w = await world();
  const section = await createSection(w.admin.id, sectionInput(w.course.id, w.term.id, over));
  return { ...w, section };
}

/** A world plus one published section, and a second course and term to try moving it to. */
async function withPublished() {
  const w = await withDraft();
  const published = await publishSection(w.admin.id, w.section.id);
  const otherCourse = await createCourseRow("C-2");
  const otherTerm = await createTermRow("T-2", "2028-01-10");
  return { ...w, published, otherCourse, otherTerm };
}

describe("createSection", () => {
  it("creates a draft with no publish time and returns only the safe fields", async () => {
    const { admin, course, term } = await world();
    const created = await createSection(admin.id, sectionInput(course.id, term.id, { sectionCode: "A", capacity: 40 }));

    expect(created).toMatchObject({
      courseId: course.id,
      termId: term.id,
      sectionCode: "A",
      capacity: 40,
      status: "DRAFT",
      publishedAt: null,
      course: { code: "C-1", titleEn: "Course C-1", titleKm: null },
      term: { code: "T-1", nameEn: "Term T-1", nameKm: null },
    });
    expect(created.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(Object.keys(created).sort()).toEqual([
      "capacity",
      "course",
      "courseId",
      "id",
      "instructorId",
      "instructorName",
      "meetings",
      "publishedAt",
      "sectionCode",
      "status",
      "term",
      "termId",
    ]);
    expect(await raw(created.id)).toMatchObject({ status: "DRAFT", published_at: null });
  });

  it("ignores a status, publish time or id sent by the client: a new section is always a draft", async () => {
    const { admin, course, term } = await world();
    const created = await createSection(admin.id, {
      ...sectionInput(course.id, term.id),
      status: "PUBLISHED",
      publishedAt: new Date(),
      id: "attacker-chosen",
    });
    expect(created.status).toBe("DRAFT");
    expect(created.id).not.toBe("attacker-chosen");
    expect(await raw(created.id)).toMatchObject({ status: "DRAFT", published_at: null });
  });

  it("stores a trimmed section code", async () => {
    const { admin, course, term } = await world();
    const created = await createSection(admin.id, sectionInput(course.id, term.id, { sectionCode: "  A1 " }));
    expect((await raw(created.id))?.section_code).toBe("A1");
  });

  it("refuses a student, an unknown actor and a pending admin, and writes nothing", async () => {
    const { course, term } = await world();
    const student = await createExternalStudent();
    const pending = await createAdminUser("admin-pending", { mustChangePassword: true });
    for (const actorId of [student.id, "no-such-user", pending.id]) {
      await expectCode(createSection(actorId, sectionInput(course.id, term.id)), "FORBIDDEN");
    }
    expect(await sectionCount()).toBe(0);
  });

  it("checks authorization before validating, so a non-admin learns nothing about the rules", async () => {
    const student = await createExternalStudent();
    const error = await catalogErrorOf(createSection(student.id, { capacity: 0 }));
    expect(error.code).toBe("FORBIDDEN");
    expect(error.fieldErrors).toBeUndefined();
  });

  it("validates on the server even if the browser checks were bypassed", async () => {
    const { admin } = await world();
    const error = await catalogErrorOf(createSection(admin.id, {}));
    expect(error.code).toBe("VALIDATION");
    expect(error.fieldErrors).toEqual({
      courseId: "required",
      termId: "required",
      sectionCode: "required",
      capacity: "positiveInteger",
    });
    expect(await sectionCount()).toBe(0);
  });

  it.each([
    ["zero capacity", { capacity: 0 }, "capacity"],
    ["fractional capacity", { capacity: 2.5 }, "capacity"],
    ["capacity beyond the database integer", { capacity: 2_147_483_648 }, "capacity"],
    ["a control character in the code", { sectionCode: "A\tB" }, "sectionCode"],
    ["an over-long code", { sectionCode: "x".repeat(33) }, "sectionCode"],
    ["a blank code", { sectionCode: "   " }, "sectionCode"],
  ])("rejects %s before it can reach the database", async (_label, patch, field) => {
    const { admin, course, term } = await world();
    const error = await catalogErrorOf(createSection(admin.id, { ...sectionInput(course.id, term.id), ...patch }));
    expect(error.code).toBe("VALIDATION");
    expect(Object.keys(error.fieldErrors ?? {})).toEqual([field]);
    expect(await sectionCount()).toBe(0);
  });

  it("reports a course or term that does not exist, naming the right field", async () => {
    const { admin, course, term } = await world();

    const noCourse = await catalogErrorOf(createSection(admin.id, sectionInput("no-such-course", term.id)));
    expect(noCourse).toMatchObject({ code: "VALIDATION", fieldErrors: { courseId: "invalidChoice" } });

    const noTerm = await catalogErrorOf(createSection(admin.id, sectionInput(course.id, "no-such-term")));
    expect(noTerm).toMatchObject({ code: "VALIDATION", fieldErrors: { termId: "invalidChoice" } });

    const neither = await catalogErrorOf(createSection(admin.id, sectionInput("no-such-course", "no-such-term")));
    expect(neither).toMatchObject({ code: "VALIDATION", fieldErrors: { courseId: "invalidChoice", termId: "invalidChoice" } });

    expect(await sectionCount()).toBe(0);
  });

  it("rejects the same code twice for one course in one term, and keeps one row", async () => {
    const { admin, course, term } = await world();
    await createSection(admin.id, sectionInput(course.id, term.id, { sectionCode: "A" }));
    await expectCode(createSection(admin.id, sectionInput(course.id, term.id, { sectionCode: "A", capacity: 99 })), "SECTION_CODE_TAKEN");
    expect(await sectionCount()).toBe(1);
  });

  it("allows the same code for another term, for another course, and other codes in the same pair", async () => {
    const { admin, course, term } = await world();
    const otherTerm = await createTermRow("T-2", "2028-01-10");
    const otherCourse = await createCourseRow("C-2");
    await createSection(admin.id, sectionInput(course.id, term.id, { sectionCode: "A" }));
    await createSection(admin.id, sectionInput(course.id, otherTerm.id, { sectionCode: "A" }));
    await createSection(admin.id, sectionInput(otherCourse.id, term.id, { sectionCode: "A" }));
    await createSection(admin.id, sectionInput(course.id, term.id, { sectionCode: "B" }));
    expect(await sectionCount()).toBe(4);
  });

  it("lets only one of two simultaneous creates with the same code win", async () => {
    const { admin, course, term } = await world();
    const results = await Promise.allSettled([
      createSection(admin.id, sectionInput(course.id, term.id)),
      createSection(admin.id, sectionInput(course.id, term.id)),
    ]);
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0]!.reason as CatalogError).code).toBe("SECTION_CODE_TAKEN");
    expect(await sectionCount()).toBe(1);
  });

  it("treats codes that differ only by letter case as different (matching is exact; no case rule is assumed)", async () => {
    const { admin, course, term } = await world();
    await createSection(admin.id, sectionInput(course.id, term.id, { sectionCode: "a" }));
    await createSection(admin.id, sectionInput(course.id, term.id, { sectionCode: "A" }));
    expect(await sectionCount()).toBe(2);
  });
});

describe("updateSection: a draft", () => {
  it("can change every editable field, and stays a draft", async () => {
    const { admin, section } = await withDraft();
    const otherCourse = await createCourseRow("C-2");
    const otherTerm = await createTermRow("T-2", "2028-01-10");

    const updated = await updateSection(admin.id, section.id, sectionInput(otherCourse.id, otherTerm.id, { sectionCode: "Z9", capacity: 55 }));

    expect(updated).toMatchObject({
      id: section.id,
      courseId: otherCourse.id,
      termId: otherTerm.id,
      sectionCode: "Z9",
      capacity: 55,
      status: "DRAFT",
      publishedAt: null,
      course: { code: "C-2" },
      term: { code: "T-2" },
    });
    expect(await raw(section.id)).toMatchObject({ status: "DRAFT", published_at: null, section_code: "Z9", capacity: 55 });
    expect(await sectionCount()).toBe(1);
  });

  it("cannot be published, cancelled or backdated by sending a status or publish time", async () => {
    const { admin, course, term, section } = await withDraft();
    await updateSection(admin.id, section.id, {
      ...sectionInput(course.id, term.id, { capacity: 31 }),
      status: "PUBLISHED",
      publishedAt: new Date(0),
    });
    expect(await raw(section.id)).toMatchObject({ status: "DRAFT", published_at: null, capacity: 31 });
  });

  it("allows saving a section that keeps its own code", async () => {
    const { admin, course, term, section } = await withDraft();
    const updated = await updateSection(admin.id, section.id, sectionInput(course.id, term.id, { capacity: 12 }));
    expect(updated.capacity).toBe(12);
  });

  it("rejects a course, term and code combination another section already uses, and changes nothing", async () => {
    const { admin, course, term } = await world();
    await createSection(admin.id, sectionInput(course.id, term.id, { sectionCode: "A" }));
    const second = await createSection(admin.id, sectionInput(course.id, term.id, { sectionCode: "B" }));

    await expectCode(updateSection(admin.id, second.id, sectionInput(course.id, term.id, { sectionCode: "A", capacity: 77 })), "SECTION_CODE_TAKEN");
    expect(await raw(second.id)).toMatchObject({ section_code: "B", capacity: 30 });
  });

  it("rejects a course or term that does not exist and changes nothing", async () => {
    const { admin, term, section } = await withDraft();
    const error = await catalogErrorOf(updateSection(admin.id, section.id, sectionInput("no-such-course", term.id)));
    expect(error).toMatchObject({ code: "VALIDATION", fieldErrors: { courseId: "invalidChoice" } });
    expect((await raw(section.id))?.course_id).toBe(section.courseId);
  });

  it("rejects invalid input and changes nothing", async () => {
    const { admin, course, term, section } = await withDraft();
    const error = await catalogErrorOf(updateSection(admin.id, section.id, sectionInput(course.id, term.id, { capacity: 0 })));
    expect(error).toMatchObject({ code: "VALIDATION", fieldErrors: { capacity: "positiveInteger" } });
    expect((await raw(section.id))?.capacity).toBe(30);
  });

  it("fails with NOT_FOUND for an unknown id and never creates a section", async () => {
    const { admin, course, term } = await world();
    await expectCode(updateSection(admin.id, "no-such-section", sectionInput(course.id, term.id)), "NOT_FOUND");
    expect(await sectionCount()).toBe(0);
  });

  it("refuses a student and changes nothing", async () => {
    const { course, term, section } = await withDraft();
    const student = await createExternalStudent();
    await expectCode(updateSection(student.id, section.id, sectionInput(course.id, term.id, { capacity: 1 })), "FORBIDDEN");
    expect((await raw(section.id))?.capacity).toBe(30);
  });
});

describe("updateSection: a published section keeps course, term and code, and may change capacity only", () => {
  it("can change its capacity, and the publish time does not move", async () => {
    const { admin, course, term, published } = await withPublished();
    const before = (await raw(published.id))?.published_at;

    const updated = await updateSection(admin.id, published.id, sectionInput(course.id, term.id, { capacity: 80 }));

    expect(updated).toMatchObject({ status: "PUBLISHED", capacity: 80, publishedAt: published.publishedAt });
    expect(await raw(published.id)).toMatchObject({ status: "PUBLISHED", capacity: 80, published_at: before });
  });

  it.each([
    ["its course", "course"],
    ["its term", "term"],
    ["its section code", "code"],
  ])("refuses to change %s with PUBLISHED_LOCKED, and nothing is written", async (_label, which) => {
    const { admin, course, term, published, otherCourse, otherTerm } = await withPublished();
    const attempt =
      which === "course"
        ? sectionInput(otherCourse.id, term.id, { capacity: 99 })
        : which === "term"
          ? sectionInput(course.id, otherTerm.id, { capacity: 99 })
          : sectionInput(course.id, term.id, { sectionCode: "CHANGED", capacity: 99 });

    await expectCode(updateSection(admin.id, published.id, attempt), "PUBLISHED_LOCKED");
    // Not even the capacity part of the request was applied.
    expect(await raw(published.id)).toMatchObject({
      status: "PUBLISHED",
      course_id: course.id,
      term_id: term.id,
      section_code: "A",
      capacity: 30,
    });
  });

  it("refuses a request that changes all three locked fields at once", async () => {
    const { admin, published, otherCourse, otherTerm } = await withPublished();
    await expectCode(updateSection(admin.id, published.id, sectionInput(otherCourse.id, otherTerm.id, { sectionCode: "X" })), "PUBLISHED_LOCKED");
  });

  it("cannot be moved back to draft or re-published by sending a status", async () => {
    const { admin, course, term, published } = await withPublished();
    await updateSection(admin.id, published.id, { ...sectionInput(course.id, term.id, { capacity: 31 }), status: "DRAFT", publishedAt: null });
    expect(await raw(published.id)).toMatchObject({ status: "PUBLISHED", capacity: 31 });
    expect((await raw(published.id))?.published_at).not.toBeNull();
  });

  it("still validates the capacity", async () => {
    const { admin, course, term, published } = await withPublished();
    const error = await catalogErrorOf(updateSection(admin.id, published.id, sectionInput(course.id, term.id, { capacity: 0 })));
    expect(error).toMatchObject({ code: "VALIDATION", fieldErrors: { capacity: "positiveInteger" } });
  });

  it("refuses a student and changes nothing", async () => {
    const { course, term, published } = await withPublished();
    const student = await createExternalStudent();
    await expectCode(updateSection(student.id, published.id, sectionInput(course.id, term.id, { capacity: 1 })), "FORBIDDEN");
    expect((await raw(published.id))?.capacity).toBe(30);
  });
});

describe("updateSection: the write is guarded by the status that was checked", () => {
  // A real race has a window of a few milliseconds, so these tests make it deterministic: the first read
  // of the section is replaced by a stale answer, as if another admin had changed the section right
  // after it. The write must then refuse to proceed instead of applying the edit to the new state.
  function staleRead(stale: { status: "DRAFT" | "PUBLISHED"; courseId: string; termId: string; sectionCode: string; capacity: number }) {
    vi.spyOn(prisma.section, "findUnique").mockResolvedValueOnce({ instructorName: null, meetings: [], ...stale } as never);
  }

  it("does not edit locked fields of a section that was published after the check (stale draft)", async () => {
    const { admin, course, term, published, otherCourse } = await withPublished();
    staleRead({ status: "DRAFT", courseId: course.id, termId: term.id, sectionCode: "A", capacity: 30 });

    await expectCode(
      updateSection(admin.id, published.id, sectionInput(otherCourse.id, term.id, { sectionCode: "HIJACK", capacity: 99 })),
      "PUBLISHED_LOCKED",
    );
    expect(await raw(published.id)).toMatchObject({ status: "PUBLISHED", course_id: course.id, section_code: "A", capacity: 30 });
  });

  it("does not edit a section that was cancelled after the check (stale draft)", async () => {
    const { admin, course, term, section } = await withDraft();
    await cancelSection(admin.id, section.id);
    staleRead({ status: "DRAFT", courseId: course.id, termId: term.id, sectionCode: "A", capacity: 30 });

    await expectCode(updateSection(admin.id, section.id, sectionInput(course.id, term.id, { capacity: 99 })), "SECTION_CANCELLED");
    expect(await raw(section.id)).toMatchObject({ status: "CANCELLED", capacity: 30 });
  });

  it("does not change the capacity of a section that was cancelled after the check (stale published)", async () => {
    const { admin, course, term, published } = await withPublished();
    await cancelSection(admin.id, published.id);
    staleRead({ status: "PUBLISHED", courseId: course.id, termId: term.id, sectionCode: "A", capacity: 30 });

    await expectCode(updateSection(admin.id, published.id, sectionInput(course.id, term.id, { capacity: 99 })), "SECTION_CANCELLED");
    expect(await raw(published.id)).toMatchObject({ status: "CANCELLED", capacity: 30 });
  });

  it("reports NOT_FOUND, and creates nothing, for a section that vanished after the check", async () => {
    const { admin, course, term } = await world();
    staleRead({ status: "DRAFT", courseId: course.id, termId: term.id, sectionCode: "A", capacity: 30 });
    await expectCode(updateSection(admin.id, "gone", sectionInput(course.id, term.id)), "NOT_FOUND");
    expect(await sectionCount()).toBe(0);
  });
});

describe("updateSection: a cancelled section is read-only", () => {
  it("refuses every edit with SECTION_CANCELLED, even one that changes nothing", async () => {
    const { admin, course, term, section } = await withDraft();
    await cancelSection(admin.id, section.id);

    await expectCode(updateSection(admin.id, section.id, sectionInput(course.id, term.id, { capacity: 99 })), "SECTION_CANCELLED");
    await expectCode(updateSection(admin.id, section.id, sectionInput(course.id, term.id)), "SECTION_CANCELLED");
    expect(await raw(section.id)).toMatchObject({ status: "CANCELLED", capacity: 30 });
  });

  it("also refuses a section that was published before it was cancelled", async () => {
    const { admin, course, term, published } = await withPublished();
    await cancelSection(admin.id, published.id);
    await expectCode(updateSection(admin.id, published.id, sectionInput(course.id, term.id, { capacity: 99 })), "SECTION_CANCELLED");
  });
});

describe("publishSection", () => {
  it("publishes a draft and records the publish time", async () => {
    const { admin, section } = await withDraft();
    const before = Date.now();
    const published = await publishSection(admin.id, section.id);

    expect(published).toMatchObject({ id: section.id, status: "PUBLISHED", sectionCode: "A", capacity: 30 });
    expect(published.publishedAt).not.toBeNull();
    const at = new Date(published.publishedAt!).getTime();
    expect(at).toBeGreaterThanOrEqual(before - 1000);
    expect(at).toBeLessThanOrEqual(Date.now() + 1000);
    expect(await raw(section.id)).toMatchObject({ status: "PUBLISHED" });
    expect((await raw(section.id))?.published_at).not.toBeNull();
  });

  it("has no preconditions: a section can be published even in a term whose registration has long closed", async () => {
    const admin = await createAdminUser();
    const course = await createCourseRow("C-1");
    const pastTerm = await createTermRow("OLD", "2020-01-10"); // its registration window ended years ago
    const section = await createSection(admin.id, sectionInput(course.id, pastTerm.id));
    expect((await publishSection(admin.id, section.id)).status).toBe("PUBLISHED");
  });

  it("refuses to publish twice, and the first publish time is kept", async () => {
    const { admin, section } = await withDraft();
    const first = await publishSection(admin.id, section.id);
    const stored = (await raw(section.id))?.published_at;

    await expectCode(publishSection(admin.id, section.id), "INVALID_TRANSITION");
    expect((await raw(section.id))?.published_at).toBe(stored);
    expect((await findSection(admin.id, section.id))?.publishedAt).toBe(first.publishedAt);
  });

  it("refuses to publish a cancelled section", async () => {
    const { admin, section } = await withDraft();
    await cancelSection(admin.id, section.id);
    await expectCode(publishSection(admin.id, section.id), "INVALID_TRANSITION");
    expect(await raw(section.id)).toMatchObject({ status: "CANCELLED", published_at: null });
  });

  it("fails with NOT_FOUND for an unknown id", async () => {
    const { admin } = await world();
    await expectCode(publishSection(admin.id, "no-such-section"), "NOT_FOUND");
  });

  it("refuses a student, an unknown actor and a pending admin, and the section stays a draft", async () => {
    const { section } = await withDraft();
    const student = await createExternalStudent();
    const pending = await createAdminUser("admin-pending", { mustChangePassword: true });
    for (const actorId of [student.id, "no-such-user", pending.id]) {
      await expectCode(publishSection(actorId, section.id), "FORBIDDEN");
    }
    expect(await raw(section.id)).toMatchObject({ status: "DRAFT", published_at: null });
  });
});

describe("cancelSection", () => {
  it("cancels a draft; it was never published, so it has no publish time", async () => {
    const { admin, section } = await withDraft();
    const cancelled = await cancelSection(admin.id, section.id);
    expect(cancelled).toMatchObject({ status: "CANCELLED", publishedAt: null });
    expect(await raw(section.id)).toMatchObject({ status: "CANCELLED", published_at: null });
  });

  it("cancels a published section and KEEPS its publish time", async () => {
    const { admin, published } = await withPublished();
    const storedBefore = (await raw(published.id))?.published_at;

    const cancelled = await cancelSection(admin.id, published.id);

    expect(cancelled).toMatchObject({ status: "CANCELLED", publishedAt: published.publishedAt });
    expect(await raw(published.id)).toMatchObject({ status: "CANCELLED", published_at: storedBefore });
  });

  it("does not change anything else about the section", async () => {
    const { admin, published } = await withPublished();
    const cancelled = await cancelSection(admin.id, published.id);
    expect(cancelled).toMatchObject({
      courseId: published.courseId,
      termId: published.termId,
      sectionCode: published.sectionCode,
      capacity: published.capacity,
    });
  });

  it("is final: cancelling again is refused", async () => {
    const { admin, section } = await withDraft();
    await cancelSection(admin.id, section.id);
    await expectCode(cancelSection(admin.id, section.id), "INVALID_TRANSITION");
  });

  it("fails with NOT_FOUND for an unknown id", async () => {
    const { admin } = await world();
    await expectCode(cancelSection(admin.id, "no-such-section"), "NOT_FOUND");
  });

  it("refuses a student, an unknown actor and a pending admin, and the section is unchanged", async () => {
    const { section } = await withDraft();
    const student = await createExternalStudent();
    const pending = await createAdminUser("admin-pending", { mustChangePassword: true });
    for (const actorId of [student.id, "no-such-user", pending.id]) {
      await expectCode(cancelSection(actorId, section.id), "FORBIDDEN");
    }
    expect((await raw(section.id))?.status).toBe("DRAFT");
  });
});

describe("races between two admins", () => {
  it("lets only one of two simultaneous publishes win", async () => {
    const { admin, section } = await withDraft();
    const results = await Promise.allSettled([publishSection(admin.id, section.id), publishSection(admin.id, section.id)]);
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0]!.reason as CatalogError).code).toBe("INVALID_TRANSITION");
  });

  it("lets only one of two simultaneous cancels win", async () => {
    const { admin, section } = await withDraft();
    const results = await Promise.allSettled([cancelSection(admin.id, section.id), cancelSection(admin.id, section.id)]);
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((rejected[0]!.reason as CatalogError).code).toBe("INVALID_TRANSITION");
  });

  it("never ends with a publish after a cancel, however a simultaneous publish and cancel interleave", async () => {
    const { admin, course, term } = await world();
    for (let i = 0; i < 12; i += 1) {
      const section = await createSection(admin.id, sectionInput(course.id, term.id, { sectionCode: `R${i}` }));
      const [publish, cancel] = await Promise.allSettled([publishSection(admin.id, section.id), cancelSection(admin.id, section.id)]);

      expect(cancel.status).toBe("fulfilled"); // cancelling is allowed from a draft and from published
      if (publish.status === "rejected") expect((publish.reason as CatalogError).code).toBe("INVALID_TRANSITION");

      const row = await raw(section.id);
      expect(row?.status).toBe("CANCELLED");
      // A publish time exists exactly when the publish ran before the cancel.
      expect(row?.published_at !== null).toBe(publish.status === "fulfilled");
    }
  });

  it("never lets a draft edit slip in after a publish: a published section never ends up with changed locked fields", async () => {
    const { admin, course, term } = await world();
    const otherCourse = await createCourseRow("C-2");
    for (let i = 0; i < 12; i += 1) {
      const section = await createSection(admin.id, sectionInput(course.id, term.id, { sectionCode: `E${i}` }));
      const [edit, publish] = await Promise.allSettled([
        updateSection(admin.id, section.id, sectionInput(otherCourse.id, term.id, { sectionCode: `X${i}`, capacity: 5 })),
        publishSection(admin.id, section.id),
      ]);

      expect(publish.status).toBe("fulfilled"); // publishing a draft always works, whichever ran first
      const row = await raw(section.id);
      expect(row?.status).toBe("PUBLISHED");
      if (edit.status === "fulfilled") {
        // The edit ran while it was still a draft.
        expect(row).toMatchObject({ course_id: otherCourse.id, section_code: `X${i}`, capacity: 5 });
      } else {
        expect((edit.reason as CatalogError).code).toBe("PUBLISHED_LOCKED");
        expect(row).toMatchObject({ course_id: course.id, section_code: `E${i}`, capacity: 30 });
      }
    }
  });
});

describe("listSections and findSection", () => {
  it("orders by newest term, then course code, then section code", async () => {
    const admin = await createAdminUser();
    const courseA = await createCourseRow("A-100");
    const courseB = await createCourseRow("B-200");
    const oldTerm = await createTermRow("OLD", "2026-01-10");
    const newTerm = await createTermRow("NEW", "2028-01-10");
    for (const [course, term, code] of [
      [courseB, oldTerm, "1"],
      [courseA, newTerm, "2"],
      [courseA, newTerm, "1"],
      [courseB, newTerm, "1"],
      [courseA, oldTerm, "1"],
    ] as const) {
      await createSection(admin.id, sectionInput(course.id, term.id, { sectionCode: code }));
    }
    const order = (await listSections(admin.id)).map((s) => `${s.term.code}/${s.course.code}/${s.sectionCode}`);
    expect(order).toEqual(["NEW/A-100/1", "NEW/A-100/2", "NEW/B-200/1", "OLD/A-100/1", "OLD/B-200/1"]);
  });

  it("filters by term, and an unknown term matches nothing", async () => {
    const { admin, course, term } = await world();
    const otherTerm = await createTermRow("T-2", "2028-01-10");
    await createSection(admin.id, sectionInput(course.id, term.id, { sectionCode: "A" }));
    await createSection(admin.id, sectionInput(course.id, otherTerm.id, { sectionCode: "B" }));

    expect((await listSections(admin.id, { termId: term.id })).map((s) => s.sectionCode)).toEqual(["A"]);
    expect((await listSections(admin.id, { termId: otherTerm.id })).map((s) => s.sectionCode)).toEqual(["B"]);
    expect(await listSections(admin.id, { termId: "no-such-term" })).toEqual([]);
    expect(await listSections(admin.id, {})).toHaveLength(2);
    expect(await listSections(admin.id, { termId: undefined })).toHaveLength(2);
  });

  it("includes cancelled sections, and returns an empty list when there are none", async () => {
    const { admin, section } = await withDraft();
    await cancelSection(admin.id, section.id);
    expect((await listSections(admin.id)).map((s) => s.status)).toEqual(["CANCELLED"]);
    await resetCatalogTables();
    expect(await listSections(admin.id)).toEqual([]);
  });

  it("treats a hostile term filter as plain data", async () => {
    const { admin, section } = await withDraft();
    expect(await listSections(admin.id, { termId: "' OR '1'='1" })).toEqual([]);
    expect(await findSection(admin.id, section.id)).not.toBeNull();
  });

  it("returns only the safe fields, with a short course and term summary", async () => {
    const { admin } = await withDraft();
    const [section] = await listSections(admin.id);
    expect(Object.keys(section!).sort()).toEqual(["capacity", "course", "courseId", "id", "instructorId", "instructorName", "meetings", "publishedAt", "sectionCode", "status", "term", "termId"]);
    expect(Object.keys(section!.course).sort()).toEqual(["code", "titleEn", "titleKm"]);
    expect(Object.keys(section!.term).sort()).toEqual(["code", "nameEn", "nameKm"]);
  });

  it("finds a section by id, and returns null for an unknown id", async () => {
    const { admin, section } = await withDraft();
    expect(await findSection(admin.id, section.id)).toEqual(section);
    expect(await findSection(admin.id, "no-such-section")).toBeNull();
  });

  it("refuses a student for both list and find", async () => {
    const { section } = await withDraft();
    const student = await createExternalStudent();
    await expectCode(listSections(student.id), "FORBIDDEN");
    await expectCode(findSection(student.id, section.id), "FORBIDDEN");
  });
});
