import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_RULES } from "@/domain/gradebook";
import { addSession, getGradebook, listMyResults, removeSession, saveMarks, saveRules, saveScores } from "@/features/gradebook/gradebook";
import { prisma } from "@/server/db";
import { assertConnectedToTestDatabase } from "../support/db-name";
import { buildWorld, fixedClock, insertActiveRegistration, resetRegistrationData, type World } from "../support/registration-fixtures";

// Real PostgreSQL. Who may keep the attendance and scores of a section, what is refused, and what each person can read.

const session = vi.hoisted(() => ({ current: null as { id: string } | null }));
vi.mock("@/server/session", () => ({ getCurrentUser: async () => session.current }));
const { GET } = await import("@/app/api/gradebook/[sectionId]/export/route");
const { saveMarksAction } = await import("@/features/gradebook/actions");

const codeOf = (work: Promise<unknown>) => work.then(() => "OK", (e: unknown) => (e as { code?: string }).code ?? String(e));
/** 5 February 2027 in Cambodia. T-1 runs from 10 January to 20 April. */
const clock = fixedClock(new Date("2027-02-05T03:00:00.000Z"));

let w: World;
let teacher: string;
let otherTeacher: string;

async function instructorAccount(id: string) {
  await prisma.user.create({ data: { id, name: `Teacher ${id}`, email: `${id}@example.com`, role: "INSTRUCTOR", studentType: null } });
  return (await prisma.instructor.create({ data: { name: `Teacher ${id}`, email: `${id}@example.com`, userId: id } })).id;
}

beforeAll(async () => {
  await assertConnectedToTestDatabase(prisma);
});

beforeEach(async () => {
  await resetRegistrationData();
  await prisma.$executeRawUnsafe('TRUNCATE TABLE "instructor" CASCADE');
  w = await buildWorld();
  teacher = "teacher1";
  otherTeacher = "teacher2";
  await prisma.section.update({ where: { id: w.secA }, data: { instructorId: await instructorAccount(teacher) } });
  await prisma.section.update({ where: { id: w.secC }, data: { instructorId: await instructorAccount(otherTeacher) } });
  await insertActiveRegistration({ studentId: w.s1, sectionId: w.secA, courseId: w.c1, termId: w.t1 });
  await insertActiveRegistration({ studentId: w.s2, sectionId: w.secA, courseId: w.c1, termId: w.t1 });
  await insertActiveRegistration({ studentId: w.s3, sectionId: w.secC, courseId: w.c2, termId: w.t1 });
});

const add = (actor = teacher, date = "2027-02-01", sectionId = w.secA) => addSession(actor, { sectionId, date }, { clock });

describe("who may keep the sheet", () => {
  it("is an administrator or the section's own instructor, for every function", async () => {
    const { id: sessionId } = await add();
    const calls = (actor: string) => [
      getGradebook(actor, w.secA),
      add(actor),
      saveMarks(actor, { sectionId: w.secA, changes: [{ sessionId, studentId: w.s1, code: "PRESENT" }] }),
      saveScores(actor, { sectionId: w.secA, changes: [{ studentId: w.s1, component: "QUIZ", points: 5 }] }),
      saveRules(actor, { sectionId: w.secA, rules: DEFAULT_RULES }),
    ];
    const codes = async (actor: string) => new Set(await Promise.all(calls(actor).map(codeOf)));
    expect(await codes(w.s1)).toEqual(new Set(["FORBIDDEN"]));
    expect(await codes("nobody")).toEqual(new Set(["FORBIDDEN"]));
    expect(await codes(otherTeacher)).toEqual(new Set(["NOT_FOUND"]));
    expect(await codeOf(removeSession(otherTeacher, { sectionId: w.secA, sessionId }))).toBe("NOT_FOUND");
    expect(await codeOf(removeSession(otherTeacher, { sectionId: w.secC, sessionId }))).toBe("NOT_FOUND");
    expect(await codes(teacher)).toEqual(new Set(["OK"]));
    expect(await codes(w.admin)).toEqual(new Set(["OK"]));
  });

  it("is nobody with a temporary password or a suspended account", async () => {
    await prisma.user.update({ where: { id: teacher }, data: { mustChangePassword: true } });
    expect(await codeOf(getGradebook(teacher, w.secA))).toBe("FORBIDDEN");
    await prisma.user.update({ where: { id: teacher }, data: { mustChangePassword: false, accountStatus: "SUSPENDED", suspendedAt: new Date() } });
    expect(await codeOf(getGradebook(teacher, w.secA))).toBe("FORBIDDEN");
  });

  it("only for a published section, and an address that is no id is not found", async () => {
    for (const id of [w.secDraft, w.secCancelled, "missing", "bad\u0000id", ""]) expect(await codeOf(getGradebook(w.admin, id)), id).toBe("NOT_FOUND");
  });
});

describe("class sessions", () => {
  it("are numbered within a day, up to four, and a removed number is used again", async () => {
    const first = await add();
    expect(first).toMatchObject({ date: "2027-02-01", slot: 1 });
    for (const slot of [2, 3, 4]) expect((await add()).slot).toBe(slot);
    expect(await codeOf(add())).toBe("SESSION_DAY_FULL");
    await removeSession(teacher, { sectionId: w.secA, sessionId: first.id });
    expect((await add()).slot).toBe(1);
  });

  it("two people adding at once get two different numbers", async () => {
    const slots = (await Promise.all([add(), add(w.admin), add()])).map((s) => s.slot).sort();
    expect(slots).toEqual([1, 2, 3]);
  });

  it("are on a day of the term, not later than today", async () => {
    for (const date of ["2027-01-09", "2027-02-06", "2027-04-21", "2027-02-30", "soon"]) expect(await codeOf(add(teacher, date)), date).toBe("SESSION_DATE");
    expect(await codeOf(add(teacher, "2027-01-10"))).toBe("OK");
    expect(await codeOf(add(teacher, "2027-02-05"))).toBe("OK");
  });

  it("take their marks with them when they are removed", async () => {
    const { id: sessionId } = await add();
    await saveMarks(teacher, { sectionId: w.secA, changes: [{ sessionId, studentId: w.s1, code: "LATE" }] });
    await removeSession(teacher, { sectionId: w.secA, sessionId });
    expect(await prisma.attendanceMark.count()).toBe(0);
  });
});

describe("marks", () => {
  it("are saved, changed and emptied, and only the cells that were sent change", async () => {
    const a = await add();
    const b = await add();
    await saveMarks(teacher, { sectionId: w.secA, changes: [a, b].flatMap((s) => [w.s1, w.s2].map((studentId) => ({ sessionId: s.id, studentId, code: "PRESENT" }))) });
    await saveMarks(w.admin, { sectionId: w.secA, changes: [{ sessionId: a.id, studentId: w.s1, code: "ABSENT" }, { sessionId: b.id, studentId: w.s2, code: null }] });
    const { students, sessions } = await getGradebook(teacher, w.secA);
    expect(sessions.map((s) => s.id)).toEqual([a.id, b.id]);
    expect(students.map((s) => s.marks)).toEqual([{ [a.id]: "ABSENT", [b.id]: "PRESENT" }, { [a.id]: "PRESENT" }]);
    const row = await prisma.attendanceMark.findUniqueOrThrow({ where: { sessionId_studentId: { sessionId: a.id, studentId: w.s1 } } });
    expect(row.recordedById).toBe(w.admin);
    expect(Math.abs(Date.now() - row.updatedAt.getTime())).toBeLessThan(60_000); // UTC, whatever the database's time zone is
  });

  it("the last change to a cell wins", async () => {
    const { id: sessionId } = await add();
    await saveMarks(teacher, { sectionId: w.secA, changes: [{ sessionId, studentId: w.s1, code: "ABSENT" }, { sessionId, studentId: w.s1, code: "LATE" }] });
    expect((await getGradebook(teacher, w.secA)).students[0]!.marks).toEqual({ [sessionId]: "LATE" });
  });

  it("are refused, all of them, for a student or a session of another section", async () => {
    const { id: sessionId } = await add();
    const foreign = await add(otherTeacher, "2027-02-01", w.secC);
    const good = { sessionId, studentId: w.s1, code: "PRESENT" };
    expect(await codeOf(saveMarks(teacher, { sectionId: w.secA, changes: [good, { ...good, studentId: w.s3 }] }))).toBe("STUDENT_NOT_IN_SECTION");
    expect(await codeOf(saveMarks(teacher, { sectionId: w.secA, changes: [good, { ...good, sessionId: foreign.id }] }))).toBe("NOT_FOUND");
    for (const changes of [[], [{ ...good, code: "MAYBE" }], "x", [{ studentId: w.s1 }]]) expect(await codeOf(saveMarks(teacher, { sectionId: w.secA, changes }))).toBe("VALIDATION");
    expect(await prisma.attendanceMark.count()).toBe(0);
  });

  it("of a student who leaves are hidden, and come back when they register again", async () => {
    const { id: sessionId } = await add();
    await saveMarks(teacher, { sectionId: w.secA, changes: [{ sessionId, studentId: w.s1, code: "PRESENT" }] });
    await prisma.registration.deleteMany({ where: { studentId: w.s1 } });
    expect((await getGradebook(teacher, w.secA)).students.map((s) => s.id)).toEqual([w.s2]);
    await insertActiveRegistration({ studentId: w.s1, sectionId: w.secA, courseId: w.c1, termId: w.t1 });
    expect((await getGradebook(teacher, w.secA)).students[0]!.marks).toEqual({ [sessionId]: "PRESENT" });
  });
});

describe("scores and weights", () => {
  const score = (component: string, points: number | null, studentId = w.s1) => saveScores(teacher, { sectionId: w.secA, changes: [{ studentId, component, points }] });

  it("keep decimals, and an empty field is no score, not zero", async () => {
    await score("QUIZ", 8.25);
    await score("LAB", 0);
    await score("MIDTERM", 15);
    await score("MIDTERM", null);
    expect((await getGradebook(teacher, w.secA)).students[0]!.scores).toEqual({ QUIZ: 8.25, LAB: 0 });
  });

  it("are refused above the weight, below zero, with three decimals, or for someone else's student", async () => {
    expect(await codeOf(score("QUIZ", 10.01))).toBe("SCORE_TOO_HIGH");
    expect(await codeOf(score("QUIZ", 10))).toBe("OK");
    expect(await codeOf(score("QUIZ", -1))).toBe("VALIDATION");
    expect(await codeOf(score("QUIZ", 1.234))).toBe("VALIDATION");
    expect(await codeOf(score("ATTENDANCE", 5))).toBe("VALIDATION");
    expect(await codeOf(score("QUIZ", 5, w.s3))).toBe("STUDENT_NOT_IN_SECTION");
  });

  it("weights must add up to 100, cannot go below a saved score, and 0 closes a part", async () => {
    const rules = (weights: object) => saveRules(teacher, { sectionId: w.secA, rules: { ...DEFAULT_RULES, weights: { ...DEFAULT_RULES.weights, ...weights } } });
    expect(await codeOf(rules({ QUIZ: 11 }))).toBe("WEIGHTS_SUM");
    await score("QUIZ", 9);
    expect(await codeOf(rules({ QUIZ: 5, LAB: 15 }))).toBe("WEIGHT_BELOW_SCORE");
    expect(await codeOf(rules({ QUIZ: 20, LAB: 0 }))).toBe("OK");
    expect(await codeOf(score("QUIZ", 19))).toBe("OK");
    expect(await codeOf(score("LAB", 0))).toBe("SCORE_TOO_HIGH");
    expect((await getGradebook(teacher, w.secA)).rules.weights).toMatchObject({ QUIZ: 20, LAB: 0 });
    expect((await getGradebook(otherTeacher, w.secC)).rules).toEqual(DEFAULT_RULES);
  });

  it("the database refuses wrong numbers by itself", async () => {
    const { id: sessionId } = await add();
    await expect(prisma.$executeRaw`UPDATE "class_session" SET "slot" = 9 WHERE "id" = ${sessionId}`).rejects.toThrow(/class_session_slot_chk/);
    await saveRules(teacher, { sectionId: w.secA, rules: DEFAULT_RULES });
    await expect(prisma.$executeRaw`UPDATE "section_grading" SET "quiz_weight" = 11`).rejects.toThrow(/section_grading_weights_chk/);
    await score("QUIZ", 5);
    await expect(prisma.$executeRaw`UPDATE "section_score" SET "points" = -1`).rejects.toThrow(/section_score_points_chk/);
  });
});

describe("what a student reads", () => {
  it("is their own marks and scores, and nobody else's", async () => {
    const { id: sessionId } = await add();
    await saveMarks(teacher, { sectionId: w.secA, changes: [{ sessionId, studentId: w.s1, code: "PRESENT" }, { sessionId, studentId: w.s2, code: "ABSENT" }] });
    await saveScores(teacher, { sectionId: w.secA, changes: [{ studentId: w.s1, component: "QUIZ", points: 7 }, { studentId: w.s2, component: "QUIZ", points: 2 }] });
    const mine = await listMyResults(w.s1);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ marks: [{ date: "2027-02-01", code: "PRESENT" }], scores: { QUIZ: 7 }, result: { attendancePercent: 100, total: 7.17 } });
    expect(JSON.stringify(mine)).not.toContain(w.s2);
    expect((await listMyResults(w.s3))[0]).toMatchObject({ marks: [], scores: {}, result: { marked: 0 } });
    expect(await codeOf(listMyResults(teacher))).toBe("FORBIDDEN");
    expect(await codeOf(listMyResults(w.pending))).toBe("FORBIDDEN");
  });
});

describe("the action and the CSV address", () => {
  const download = (sectionId = w.secA) => GET(new Request("http://localhost/x"), { params: Promise.resolve({ sectionId }) });

  it("the action refuses a visitor and passes the code of a refusal on", async () => {
    session.current = null;
    expect(await saveMarksAction({})).toEqual({ ok: false, error: { code: "UNAUTHENTICATED" } });
    session.current = { id: w.s1 };
    expect(await saveMarksAction({ sectionId: w.secA, changes: [{ sessionId: "x", studentId: w.s1, code: "PRESENT" }] })).toEqual({ ok: false, error: { code: "FORBIDDEN" } });
  });

  it("the file is for the section's instructor and administrators only", async () => {
    for (const [id, status] of [[null, 401], [w.s1, 403], [otherTeacher, 404], [teacher, 200], [w.admin, 200]] as const) {
      session.current = id === null ? null : { id };
      expect((await download()).status, String(id)).toBe(status);
    }
    const response = await download();
    expect(response.headers.get("content-disposition")).toMatch(/^attachment; filename="class-C-1-A-T-1-\d{4}-\d\d-\d\d\.csv"$/);
    const text = await response.text();
    expect(text).toContain("Student s1");
    expect(text).not.toContain("@example.com");
  });
});

describe("before the migration has been run", () => {
  it("the sheet says it is not ready, and the address answers 503", async () => {
    // Inside this test only: the table goes away and comes back.
    await prisma.$executeRawUnsafe('ALTER TABLE "class_session" RENAME TO "class_session_away"');
    try {
      expect(await codeOf(getGradebook(teacher, w.secA))).toBe("NOT_READY");
      expect(await codeOf(listMyResults(w.s1))).toBe("NOT_READY");
      session.current = { id: teacher };
      expect((await GET(new Request("http://localhost/x"), { params: Promise.resolve({ sectionId: w.secA }) })).status).toBe(503);
    } finally {
      await prisma.$executeRawUnsafe('ALTER TABLE "class_session_away" RENAME TO "class_session"');
    }
  });
});
