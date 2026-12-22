import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createDepartment, listDepartments, listSelectableDepartments, renameDepartment, setDepartmentActive } from "@/features/students/departments";
import { StudentError } from "@/features/students/errors";
import { processPhoto, readUserPhoto, removeOwnPhoto, removeStudentPhoto, setOwnPhoto, setStudentPhoto } from "@/features/students/photos";
import { parseStudentListQuery } from "@/features/students/schemas";
import { createStudent, getMyProfile, getStudentProfile, listDepartmentHistory, listStudents, updateOwnContact, updateStudent } from "@/features/students/students";
import { auth } from "@/server/auth";
import { prisma } from "@/server/db";
import { createAdminUser, createExternalStudent } from "../support/catalog-fixtures";
import { assertConnectedToTestDatabase } from "../support/db-name";
import { makeAnimatedWebp, makeGif, makeJpeg, makePng, makeTiff, makeWebp, SVG_FILE } from "../support/poster-fixtures";

// Student management against the real eduschedule_test database (Better Auth hashing, Prisma, PostgreSQL).

beforeAll(async () => {
  await assertConnectedToTestDatabase(prisma);
});
beforeEach(async () => {
  await prisma.$executeRawUnsafe('TRUNCATE TABLE "department" RESTART IDENTITY CASCADE');
  await prisma.$executeRawUnsafe('TRUNCATE TABLE "student_id_counter"');
  await createAdminUser("admin-1");
  await createAdminUser("admin-2");
});
afterEach(() => {
  vi.restoreAllMocks();
});

async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    return "OK";
  } catch (error) {
    return error instanceof StudentError ? error.code : `THROWN:${error instanceof Error ? error.message : String(error)}`;
  }
}
const PHOTO_NAME = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.webp$/;
/** The stored picture of an account, straight from the table. */
const storedPhoto = async (userId: string) => (await prisma.userPhoto.findUnique({ where: { userId } }))?.bytes ?? null;
const dept = (name: string) => createDepartment("admin-1", { name });
const bbuInput = (over: Record<string, unknown> = {}) => ({ type: "BBU", name: "Sok Dara", email: "dara@example.com", universityStudentId: "BBU-001", ...over });
const extInput = (over: Record<string, unknown> = {}) => ({ type: "EXTERNAL", name: "Vann Ratha", email: "ratha@example.com", ...over });

describe("creating a student", () => {
  it("BBU: gets a system ID, keeps the official ID as the University ID, is verified by the administrator, has a department and a one-time temporary password", async () => {
    const d = await dept("Computer Science");
    const created = await createStudent("admin-1", bbuInput({ departmentId: d.id, phone: "+855 12 345 678", gender: "FEMALE", dateOfBirth: "2003-05-17", address: "Phnom Penh" }));
    expect(created.systemStudentId).toMatch(/^EDU-BBU-\d{4}-000001$/);
    expect(created.temporaryPassword.length).toBeGreaterThanOrEqual(12);

    const row = await prisma.user.findUniqueOrThrow({ where: { id: created.id }, include: { accounts: true } });
    expect(row).toMatchObject({
      role: "STUDENT",
      studentType: "BBU",
      universityStudentId: "BBU-001",
      systemStudentId: created.systemStudentId,
      studentCode: null, // a new student has no legacy ID
      bbuVerifiedById: "admin-1",
      mustChangePassword: true,
      emailVerified: false,
      accountStatus: "ACTIVE",
      departmentId: d.id,
      phone: "+855 12 345 678",
      gender: "FEMALE",
    });
    expect(row.bbuVerifiedAt).toBeInstanceOf(Date);
    expect(row.dateOfBirth?.toISOString().slice(0, 10)).toBe("2003-05-17");

    // The password is stored only as a hash, and that hash verifies the temporary password.
    const hash = row.accounts[0]!.password!;
    expect(hash).not.toContain(created.temporaryPassword);
    expect(await (await auth.$context).password.verify({ hash, password: created.temporaryPassword })).toBe(true);
  });

  it("External: the system ID is generated (EDU-EXT-YYYY-NNNNNN), there is no legacy ID, and a department is optional", async () => {
    const a = await createStudent("admin-1", extInput());
    const b = await createStudent("admin-1", extInput({ email: "b@example.com" }));
    expect(a.systemStudentId).toMatch(/^EDU-EXT-\d{4}-000001$/);
    expect(b.systemStudentId).toMatch(/^EDU-EXT-\d{4}-000002$/);
    const row = await prisma.user.findUniqueOrThrow({ where: { id: a.id } });
    expect([row.departmentId, row.studentCode, row.externalStudentId, row.universityStudentId]).toEqual([null, null, null, null]);
  });

  it("the system ID is never an input: a value sent with the request is ignored, and every student gets one of their own type", async () => {
    const d = await dept("Biology");
    const forged = "EDU-BBU-1999-999999";
    const b = await createStudent("admin-1", bbuInput({ departmentId: d.id, systemStudentId: forged }));
    const e = await createStudent("admin-1", extInput({ systemStudentId: forged, studentCode: forged }));
    expect(b.systemStudentId).not.toBe(forged);
    expect(b.systemStudentId).toMatch(/^EDU-BBU-\d{4}-\d{6}$/);
    expect(e.systemStudentId).toMatch(/^EDU-EXT-\d{4}-\d{6}$/);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: e.id } })).studentCode).toBeNull();
  });

  it("the University ID is optional for a BBU student: left out, left empty, or given", async () => {
    const d = await dept("Chemistry");
    const none = await createStudent("admin-1", bbuInput({ departmentId: d.id, email: "none@example.com", universityStudentId: undefined }));
    const blank = await createStudent("admin-1", bbuInput({ departmentId: d.id, email: "blank@example.com", universityStudentId: "  " }));
    const given = await createStudent("admin-1", bbuInput({ departmentId: d.id, email: "given@example.com", universityStudentId: "UNI-1" }));
    const read = async (id: string) => (await prisma.user.findUniqueOrThrow({ where: { id } })).universityStudentId;
    expect([await read(none.id), await read(blank.id), await read(given.id)]).toEqual([null, null, "UNI-1"]);
    for (const s of [none, blank, given]) expect(s.systemStudentId).toMatch(/^EDU-BBU-/);
    // such a student is still a verified BBU student
    expect((await prisma.user.findUniqueOrThrow({ where: { id: none.id } })).bbuVerifiedById).toBe("admin-1");
  });

  it("records who created the student, without any password, and keeps the initial department in its history", async () => {
    const d = await dept("Accounting");
    const created = await createStudent("admin-1", bbuInput({ departmentId: d.id }));
    const activity = await prisma.studentActivity.findMany({ where: { studentId: created.id } });
    expect(activity).toHaveLength(1);
    expect(activity[0]).toMatchObject({ type: "STUDENT_CREATED", actorId: "admin-1" });
    expect(JSON.stringify(activity)).not.toContain(created.temporaryPassword);
    expect(JSON.stringify(activity)).not.toMatch(/password/i);
    const history = await listDepartmentHistory("admin-1", created.id);
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ from: null, to: "Accounting", changedBy: "Test Admin" });
  });

  it("BBU needs a department; an inactive department cannot be chosen for a new student", async () => {
    const d = await dept("Marketing");
    expect(await codeOf(createStudent("admin-1", bbuInput({ departmentId: null })))).toBe("VALIDATION");
    await setDepartmentActive("admin-1", d.id, false);
    expect(await codeOf(createStudent("admin-1", bbuInput({ departmentId: d.id })))).toBe("DEPARTMENT_INACTIVE");
    expect(await codeOf(createStudent("admin-1", extInput({ departmentId: d.id })))).toBe("DEPARTMENT_INACTIVE");
    expect(await prisma.user.count({ where: { role: "STUDENT" } })).toBe(0);
  });

  it("rejects a duplicate email (any letter case, including an existing external learner) and creates nothing", async () => {
    await createExternalStudent("existing"); // existing@example.com, as a public sign-up would be
    const d = await dept("Law");
    expect(await codeOf(createStudent("admin-1", extInput({ email: "Existing@Example.com" })))).toBe("EMAIL_TAKEN");
    await createStudent("admin-1", bbuInput({ departmentId: d.id }));
    expect(await codeOf(createStudent("admin-1", extInput({ email: "DARA@example.com" })))).toBe("EMAIL_TAKEN");
    expect(await prisma.user.count({ where: { role: "STUDENT" } })).toBe(2);
  });

  it("rejects a duplicate University ID, but any number of students may have none", async () => {
    const d = await dept("Design");
    await createStudent("admin-1", bbuInput({ departmentId: d.id }));
    expect(await codeOf(createStudent("admin-1", bbuInput({ departmentId: d.id, email: "other@example.com" })))).toBe("STUDENT_ID_TAKEN");
    expect(await codeOf(createStudent("admin-1", bbuInput({ departmentId: d.id, email: "n1@example.com", universityStudentId: null })))).toBe("OK");
    expect(await codeOf(createStudent("admin-1", bbuInput({ departmentId: d.id, email: "n2@example.com", universityStudentId: null })))).toBe("OK");
  });

  it("system IDs are unique and gap-free when many students are created at the same moment", async () => {
    const made = await Promise.all(Array.from({ length: 12 }, (_, i) => createStudent("admin-1", extInput({ email: `s${i}@example.com`, name: `S${i}` }))));
    expect(new Set(made.map((m) => m.systemStudentId)).size).toBe(12);
    expect(made.map((m) => Number(m.systemStudentId.slice(-6))).sort((a, b) => a - b)).toEqual(Array.from({ length: 12 }, (_, i) => i + 1));
  });

  it("only an administrator can create: a student, an admin with a temporary password and an unknown user are refused", async () => {
    await createExternalStudent("stu-1");
    await createAdminUser("admin-temp", { mustChangePassword: true });
    for (const actor of ["stu-1", "admin-temp", "ghost"]) expect(await codeOf(createStudent(actor, extInput({ email: `${actor}@new.example.com` })))).toBe("FORBIDDEN");
    expect(await prisma.user.count({ where: { email: { endsWith: "@new.example.com" } } })).toBe(0);
  });

  it("validates input on the server (name, email, phone, date of birth)", async () => {
    expect(await codeOf(createStudent("admin-1", extInput({ name: "  " })))).toBe("VALIDATION");
    expect(await codeOf(createStudent("admin-1", extInput({ email: "not-an-email" })))).toBe("VALIDATION");
    expect(await codeOf(createStudent("admin-1", extInput({ phone: "call me" })))).toBe("VALIDATION");
    expect(await codeOf(createStudent("admin-1", extInput({ dateOfBirth: "2999-01-01" })))).toBe("VALIDATION");
    expect(await codeOf(createStudent("admin-1", extInput({ type: "ADMIN" })))).toBe("VALIDATION");
  });
});

describe("editing a student", () => {
  async function bbuStudent() {
    const d = await dept("Computer Science");
    const created = await createStudent("admin-1", bbuInput({ departmentId: d.id, phone: "012 111 222" }));
    return { d, id: created.id };
  }
  const full = (departmentId: string, over: Record<string, unknown> = {}) => ({ name: "Sok Dara", email: "dara@example.com", universityStudentId: "BBU-001", phone: "012 111 222", departmentId, ...over });

  it("changes only what changed, records before and after, and leaves unrelated data alone", async () => {
    const { d, id } = await bbuStudent();
    const updated = await updateStudent("admin-2", id, full(d.id, { name: "Sok Dara Chan", phone: "099 999 999", gender: "MALE" }));
    expect(updated).toMatchObject({ name: "Sok Dara Chan", phone: "099 999 999", gender: "MALE", email: "dara@example.com", universityStudentId: "BBU-001" });
    const log = await prisma.studentActivity.findFirstOrThrow({ where: { studentId: id, type: "PROFILE_UPDATED" } });
    expect(log.actorId).toBe("admin-2");
    expect(log.details).toEqual({ changes: { name: { from: "Sok Dara", to: "Sok Dara Chan" }, phone: { from: "012 111 222", to: "099 999 999" }, gender: { from: null, to: "MALE" } } });
    // The BBU verification and the account are untouched.
    const row = await prisma.user.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ bbuVerifiedById: "admin-1", mustChangePassword: true, accountStatus: "ACTIVE", studentType: "BBU" });
  });

  it("an edit that changes nothing writes nothing", async () => {
    const { d, id } = await bbuStudent();
    const before = await prisma.studentActivity.count({ where: { studentId: id } });
    await updateStudent("admin-1", id, full(d.id));
    expect(await prisma.studentActivity.count({ where: { studentId: id } })).toBe(before);
  });

  it("an email change marks the email unverified and is checked for uniqueness; a BBU ID change too", async () => {
    const { d, id } = await bbuStudent();
    await prisma.user.update({ where: { id }, data: { emailVerified: true } });
    await updateStudent("admin-1", id, full(d.id, { email: "NEW@Example.com" }));
    expect(await prisma.user.findUniqueOrThrow({ where: { id } })).toMatchObject({ email: "new@example.com", emailVerified: false });
    await createExternalStudent("other"); // other@example.com
    expect(await codeOf(updateStudent("admin-1", id, full(d.id, { email: "other@example.com" })))).toBe("EMAIL_TAKEN");
    await createStudent("admin-1", bbuInput({ departmentId: d.id, email: "second@example.com", universityStudentId: "BBU-002" }));
    expect(await codeOf(updateStudent("admin-1", id, full(d.id, { email: "new@example.com", universityStudentId: "BBU-002" })))).toBe("STUDENT_ID_TAKEN");
  });

  it("the University ID can be added, changed and cleared, and the system ID never changes (a value sent for it is ignored)", async () => {
    const { d, id } = await bbuStudent();
    const original = (await prisma.user.findUniqueOrThrow({ where: { id } })).systemStudentId;
    const log = async () => (await prisma.studentActivity.findMany({ where: { studentId: id, type: "PROFILE_UPDATED" }, orderBy: { createdAt: "asc" } })).map((r) => r.details);
    await updateStudent("admin-1", id, full(d.id, { universityStudentId: "UNI-NEW" }));
    expect((await prisma.user.findUniqueOrThrow({ where: { id } })).universityStudentId).toBe("UNI-NEW");
    await updateStudent("admin-1", id, full(d.id, { universityStudentId: "" }));
    expect((await prisma.user.findUniqueOrThrow({ where: { id } })).universityStudentId).toBeNull();
    await updateStudent("admin-1", id, full(d.id, { name: "Renamed", systemStudentId: "EDU-BBU-1999-000001", studentCode: "FORGED" }));
    const row = await prisma.user.findUniqueOrThrow({ where: { id } });
    expect([row.systemStudentId, row.studentCode, row.name]).toEqual([original, null, "Renamed"]);
    expect(await log()).toContainEqual({ changes: { universityStudentId: { from: "BBU-001", to: "UNI-NEW" } } });
    expect(await log()).toContainEqual({ changes: { universityStudentId: { from: "UNI-NEW", to: null } } });
  });

  it("a profile edit, a suspension and a reactivation leave the system ID exactly as it was", async () => {
    const { d, id } = await bbuStudent();
    const original = (await prisma.user.findUniqueOrThrow({ where: { id } })).systemStudentId;
    await updateStudent("admin-1", id, full(d.id, { name: "Another Name", email: "another@example.com", phone: "012 000 000" }));
    await prisma.user.update({ where: { id }, data: { accountStatus: "SUSPENDED", suspendedAt: new Date(), suspensionReason: "OTHER" } });
    await prisma.user.update({ where: { id }, data: { accountStatus: "ACTIVE", suspendedAt: null, suspensionReason: null } });
    expect((await prisma.user.findUniqueOrThrow({ where: { id } })).systemStudentId).toBe(original);
  });

  it("department change keeps its history (previous, new, admin, time, reason) and appears in the activity", async () => {
    const { d, id } = await bbuStudent();
    const d2 = await dept("Accounting");
    await updateStudent("admin-2", id, full(d2.id, { departmentReason: "Transferred programme" }));
    await updateStudent("admin-1", id, full(d.id, { departmentReason: "Moved back" }));
    const history = await listDepartmentHistory("admin-1", id);
    expect(history.map((h) => [h.from, h.to, h.reason])).toEqual([
      ["Accounting", "Computer Science", "Moved back"],
      ["Computer Science", "Accounting", "Transferred programme"],
      [null, "Computer Science", "INITIAL"],
    ]);
    expect(history[1]!.changedBy).toBe("Test Admin");
    const acts = await prisma.studentActivity.findMany({ where: { studentId: id, type: "DEPARTMENT_CHANGED" } });
    expect(acts).toHaveLength(2);
    expect((await getStudentProfile("admin-1", id))?.department?.name).toBe("Computer Science");
  });

  it("a BBU student must keep a department; an external student may have none (and the removal is recorded)", async () => {
    const { id } = await bbuStudent();
    expect(await codeOf(updateStudent("admin-1", id, full("")))).toBe("DEPARTMENT_REQUIRED");
    const d = await dept("Law");
    const ext = await createStudent("admin-1", extInput({ departmentId: d.id }));
    const e = { name: "Vann Ratha", email: "ratha@example.com", departmentId: null };
    const updated = await updateStudent("admin-1", ext.id, e);
    expect(updated.department).toBeNull();
    expect((await listDepartmentHistory("admin-1", ext.id))[0]).toMatchObject({ from: "Law", to: null });
  });

  it("an inactive department cannot be newly chosen, but a student who already has it can keep it", async () => {
    const { d, id } = await bbuStudent();
    const d2 = await dept("Tourism");
    await setDepartmentActive("admin-1", d2.id, false);
    expect(await codeOf(updateStudent("admin-1", id, full(d2.id)))).toBe("DEPARTMENT_INACTIVE");
    await setDepartmentActive("admin-1", d.id, false);
    await expect(updateStudent("admin-1", id, full(d.id, { name: "Renamed" }))).resolves.toMatchObject({ name: "Renamed" });
    expect((await getStudentProfile("admin-1", id))?.department).toMatchObject({ name: "Computer Science", active: false });
    expect((await listSelectableDepartments("admin-1", d.id)).map((x) => x.name)).toEqual(["Computer Science"]);
  });

  it("only an administrator can edit, and an administrator's own id is not a student", async () => {
    const { d, id } = await bbuStudent();
    await createExternalStudent("stu-1");
    expect(await codeOf(updateStudent("stu-1", id, full(d.id, { name: "Hacked" })))).toBe("FORBIDDEN");
    expect(await codeOf(updateStudent("admin-1", "admin-2", { name: "X", email: "x@example.com" }))).toBe("NOT_FOUND");
    expect((await prisma.user.findUniqueOrThrow({ where: { id } })).name).toBe("Sok Dara");
    expect(await getStudentProfile("admin-1", "admin-2")).toBeNull();
  });

  it("a student can read only their own profile (and has no way to change it)", async () => {
    await createExternalStudent("stu-1");
    await createExternalStudent("stu-2");
    expect((await getMyProfile("stu-1"))?.id).toBe("stu-1");
    expect(await getMyProfile("admin-1")).toBeNull();
    expect(await codeOf(getStudentProfile("stu-1", "stu-2"))).toBe("FORBIDDEN");
    expect(await codeOf(updateStudent("stu-1", "stu-1", { name: "Me", email: "stu-1@example.com" }))).toBe("FORBIDDEN");
  });
});

describe("the student directory (database-backed)", () => {
  async function seed() {
    const cs = await dept("Computer Science");
    const biz = await dept("Business");
    const make = (over: Record<string, unknown>) => createStudent("admin-1", over);
    const a = await make(bbuInput({ name: "Alice Chan", email: "alice@example.com", universityStudentId: "BBU-010", departmentId: cs.id }));
    const b = await make(bbuInput({ name: "Bob Sok", email: "bob@example.com", universityStudentId: "BBU-002", departmentId: biz.id }));
    const c = await make(extInput({ name: "Carol Vann", email: "carol@example.com" }));
    const d = await make(extInput({ name: "dave lim", email: "dave@example.com", departmentId: cs.id }));
    // Suspend Bob directly (the account feature has its own tests).
    await prisma.user.update({ where: { id: b.id }, data: { accountStatus: "SUSPENDED", suspendedAt: new Date(), suspensionReason: "OTHER" } });
    return { cs, biz, ids: { a: a.id, b: b.id, c: c.id, d: d.id } };
  }
  const q = (raw: Record<string, string>) => parseStudentListQuery(raw);
  const names = async (raw: Record<string, string>) => (await listStudents("admin-1", q(raw))).rows.map((r) => r.name);

  it("lists students only (never administrators), with the total count", async () => {
    await seed();
    const res = await listStudents("admin-1", q({}));
    expect(res.total).toBe(4);
    expect(res.rows.map((r) => r.name)).toEqual(["Alice Chan", "Bob Sok", "Carol Vann", "dave lim"]);
    expect(res.rows[0]).toMatchObject({ systemStudentId: expect.stringMatching(/^EDU-BBU-\d{4}-000001$/), universityStudentId: "BBU-010", studentType: "BBU", departmentName: "Computer Science", accountStatus: "ACTIVE" });
    expect(Object.keys(res.rows[0]!)).not.toContain("studentCode"); // the legacy ID is a profile detail, not a list column
    expect(JSON.stringify(res)).not.toMatch(/password|hash/i);
  });

  it("searches by name, student ID and email, ignoring letter case", async () => {
    await seed();
    expect(await names({ q: "ALICE" })).toEqual(["Alice Chan"]);
    expect(await names({ q: "bbu-002" })).toEqual(["Bob Sok"]); // the University ID
    expect(await names({ q: "-000002" })).toEqual(["Bob Sok", "dave lim"]); // the system ID (second BBU and second External student)
    expect(await names({ q: "carol@EXAMPLE" })).toEqual(["Carol Vann"]);
    expect(await names({ q: "ext-" })).toEqual(["Carol Vann", "dave lim"]);
    expect(await names({ q: "zzz-nothing" })).toEqual([]);
    expect(await names({ q: "100%_" })).toEqual([]); // wildcard characters are plain text
  });

  it("still finds a student by the legacy ID they had before system IDs (and shows it only on the profile)", async () => {
    await seed();
    await prisma.user.create({ data: { id: "legacy-1", name: "Old Timer", email: "old@example.com", role: "STUDENT", studentType: "EXTERNAL", studentCode: "EXT-2025-0042", externalStudentId: "EXT-2025-0042" } });
    expect(await names({ q: "ext-2025-0042" })).toEqual(["Old Timer"]);
    expect(await names({ q: "0042" })).toEqual(["Old Timer"]);
    const profile = await getStudentProfile("admin-1", "legacy-1");
    expect([profile?.legacyStudentId, profile?.systemStudentId]).toEqual(["EXT-2025-0042", expect.stringMatching(/^EDU-EXT-\d{4}-\d{6}$/)]);
    // a student created now has no legacy ID
    expect((await getStudentProfile("admin-1", (await listStudents("admin-1", q({ q: "alice" }))).rows[0]!.id))?.legacyStudentId).toBeNull();
  });

  it("filters by type, status and department, and combines them with the search", async () => {
    const { cs } = await seed();
    expect(await names({ type: "BBU" })).toEqual(["Alice Chan", "Bob Sok"]);
    expect(await names({ type: "EXTERNAL" })).toEqual(["Carol Vann", "dave lim"]);
    expect(await names({ status: "SUSPENDED" })).toEqual(["Bob Sok"]);
    expect(await names({ department: cs.id })).toEqual(["Alice Chan", "dave lim"]);
    expect(await names({ department: "none" })).toEqual(["Carol Vann"]);
    expect(await names({ type: "EXTERNAL", department: cs.id })).toEqual(["dave lim"]);
    expect(await names({ type: "BBU", status: "ACTIVE", q: "a" })).toEqual(["Alice Chan"]);
  });

  it("sorts by name, student ID and created date, ascending or descending", async () => {
    await seed();
    expect(await names({ sort: "name", dir: "desc" })).toEqual(["dave lim", "Carol Vann", "Bob Sok", "Alice Chan"]);
    expect(await names({ sort: "studentId" })).toEqual(["Alice Chan", "Bob Sok", "Carol Vann", "dave lim"]); // by system ID: EDU-BBU-...-000001, -000002, EDU-EXT-...-000001, -000002
    expect(await names({ sort: "studentId", dir: "desc" })).toEqual(["dave lim", "Carol Vann", "Bob Sok", "Alice Chan"]);
    expect(await names({ sort: "created", dir: "desc" })).toEqual(["dave lim", "Carol Vann", "Bob Sok", "Alice Chan"]);
  });

  it("pages in the database: page size, page count, total, and a page past the end shows the last page", async () => {
    await seed();
    const p1 = await listStudents("admin-1", q({ pageSize: "10" }));
    expect([p1.total, p1.pageCount, p1.page]).toEqual([4, 1, 1]);
    // Many students: 25 more.
    for (let i = 0; i < 25; i++) await createStudent("admin-1", extInput({ email: `m${i}@example.com`, name: `Many ${String(i).padStart(2, "0")}` }));
    const first = await listStudents("admin-1", q({ q: "Many", pageSize: "10" }));
    expect([first.total, first.pageCount, first.rows.length]).toEqual([25, 3, 10]);
    const last = await listStudents("admin-1", q({ q: "Many", pageSize: "10", page: "3" }));
    expect(last.rows.map((r) => r.name)).toEqual(["Many 20", "Many 21", "Many 22", "Many 23", "Many 24"]);
    const beyond = await listStudents("admin-1", q({ q: "Many", pageSize: "10", page: "99" }));
    expect(beyond.page).toBe(3);
    expect(beyond.rows).toHaveLength(5);
  });

  it("only an administrator can list", async () => {
    await createExternalStudent("stu-1");
    expect(await codeOf(listStudents("stu-1", q({})))).toBe("FORBIDDEN");
  });
});

describe("the directory's address-bar values", () => {
  it("fall back to safe defaults for anything unknown", () => {
    expect(parseStudentListQuery({})).toEqual({ q: "", type: null, status: null, department: null, sort: "name", dir: "asc", page: 1, pageSize: 10 });
    expect(parseStudentListQuery({ type: "ADMIN", status: "x", sort: "password", dir: "sideways", page: "-4", pageSize: "9999", department: "'; DROP TABLE user;--" })).toEqual({
      q: "",
      type: null,
      status: null,
      department: null,
      sort: "name",
      dir: "asc",
      page: 1,
      pageSize: 10,
    });
  });
  it("accept the real values", () => {
    const id = randomUUID();
    expect(parseStudentListQuery({ q: " Dara ", type: "BBU", status: "SUSPENDED", department: id, sort: "created", dir: "desc", page: "3", pageSize: "25" })).toEqual({
      q: "Dara", type: "BBU", status: "SUSPENDED", department: id, sort: "created", dir: "desc", page: 3, pageSize: 25,
    });
    expect(parseStudentListQuery({ department: "none" }).department).toBe("none");
  });
});

describe("departments", () => {
  it("are added, renamed, activated and deactivated, never deleted; names are unique ignoring case", async () => {
    const d = await dept("Computer Science");
    expect(await codeOf(createDepartment("admin-1", { name: "computer science" }))).toBe("DEPARTMENT_NAME_TAKEN");
    expect(await codeOf(createDepartment("admin-1", { name: "  " }))).toBe("VALIDATION");
    const renamed = await renameDepartment("admin-2", d.id, { name: "Information Technology" });
    expect(renamed.name).toBe("Information Technology");
    const other = await dept("Business");
    expect(await codeOf(renameDepartment("admin-1", other.id, { name: "information technology" }))).toBe("DEPARTMENT_NAME_TAKEN");
    expect((await setDepartmentActive("admin-1", d.id, false)).active).toBe(false);
    expect((await setDepartmentActive("admin-1", d.id, true)).active).toBe(true);
    expect(await codeOf(setDepartmentActive("admin-1", randomUUID(), false))).toBe("NOT_FOUND");
  });

  it("list with student counts and a search; any administrator may manage, a student may not", async () => {
    const d = await dept("Computer Science");
    await dept("Business");
    await createStudent("admin-2", extInput({ departmentId: d.id }));
    const all = await listDepartments("admin-1");
    expect(all.map((x) => [x.name, x.studentCount])).toEqual([["Business", 0], ["Computer Science", 1]]);
    expect((await listDepartments("admin-1", { q: "comp" })).map((x) => x.name)).toEqual(["Computer Science"]);
    await setDepartmentActive("admin-1", d.id, false);
    expect((await listDepartments("admin-1", { status: "inactive" })).map((x) => x.name)).toEqual(["Computer Science"]);
    await createExternalStudent("stu-1");
    expect(await codeOf(createDepartment("stu-1", { name: "Hack" }))).toBe("FORBIDDEN");
    expect(await codeOf(listDepartments("stu-1"))).toBe("FORBIDDEN");
  });
});

describe("profile photos", () => {
  // A student who has already replaced the temporary password (a student who has not cannot use the app yet).
  async function student() {
    const created = await createStudent("admin-1", extInput({ email: `p${randomUUID().slice(0, 8)}@example.com` }));
    await prisma.user.update({ where: { id: created.id }, data: { mustChangePassword: false } });
    return created.id;
  }

  it("accept JPEG, PNG and WebP up to 4 MB, convert to a 512 x 512 WebP and drop all metadata", async () => {
    for (const make of [makeJpeg, makePng, makeWebp]) {
      const out = await processPhoto(await make(900, 600));
      const meta = await sharp(out).metadata();
      expect([meta.format, meta.width, meta.height]).toEqual(["webp", 512, 512]);
      expect(meta.exif).toBeUndefined();
    }
  });

  it("cut a tall picture from the top, so a portrait keeps the head", async () => {
    // Red top third, blue below: a centred cut would lose most of the red.
    const red = await sharp({ create: { width: 600, height: 300, channels: 3, background: "#ff0000" } }).png().toBuffer();
    const tall = await sharp({ create: { width: 600, height: 900, channels: 3, background: "#0000ff" } })
      .composite([{ input: red, top: 0, left: 0 }])
      .png()
      .toBuffer();
    const { data, info } = await sharp(await processPhoto(tall)).raw().toBuffer({ resolveWithObject: true });
    const pixel = (x: number, y: number) => [...data.subarray((y * info.width + x) * info.channels, (y * info.width + x) * info.channels + 3)];
    // The top 600 x 600 of the picture: red down to the middle, blue below it.
    expect(pixel(256, 100)[0]).toBeGreaterThan(200);
    expect(pixel(256, 400)[2]).toBeGreaterThan(200);
    expect(pixel(256, 200)[0]).toBeGreaterThan(200);
  });

  it("refuse other types, animated images, empty files, damaged files and anything over 4 MB", async () => {
    const code = async (bytes: Uint8Array) => {
      try {
        await processPhoto(bytes);
        return "OK";
      } catch (e) {
        return e instanceof StudentError ? (e.fieldErrors?.photo ?? e.code) : "THROWN";
      }
    };
    expect(await code(await makeGif(800, 600))).toBe("photoUnsupported");
    expect(await code(await makeTiff(800, 600))).toBe("photoUnsupported");
    expect(await code(SVG_FILE)).toBe("photoUnsupported");
    expect(await code(await makeAnimatedWebp())).toBe("photoUnsupported");
    expect(await code(new Uint8Array())).toBe("photoUnreadable");
    expect(await code(Buffer.from("not an image at all"))).toBe("photoUnreadable");
    expect(await code(Buffer.alloc(4 * 1024 * 1024 + 1))).toBe("photoTooLarge");
  });

  it("are stored under a UUID name, shown only to an administrator or the student themself", async () => {
    const id = await student();
    const { photoFile } = await setStudentPhoto("admin-1", id, await makePng(800, 800));
    expect(photoFile).toMatch(PHOTO_NAME);
    expect(await storedPhoto(id)).not.toBeNull();
    expect((await prisma.user.findUniqueOrThrow({ where: { id } })).photoFile).toBe(photoFile);
    expect(await readUserPhoto("admin-2", id)).not.toBeNull();
    expect(await readUserPhoto(id, id)).not.toBeNull();
    const other = await student();
    expect(await readUserPhoto(other, id)).toBeNull(); // another student: nothing
    expect(await readUserPhoto("ghost", id)).toBeNull();
    // A suspended student sees nothing at all.
    await prisma.user.update({ where: { id }, data: { accountStatus: "SUSPENDED", suspendedAt: new Date(), suspensionReason: "OTHER" } });
    expect(await readUserPhoto(id, id)).toBeNull();
  });

  it("replacing: the new picture takes the old one's place, under a new name", async () => {
    const id = await student();
    const first = (await setStudentPhoto("admin-1", id, await makePng(600, 600))).photoFile;
    const firstBytes = await storedPhoto(id);
    const second = (await setStudentPhoto("admin-1", id, await makeJpeg(700, 500, { r: 200, g: 60, b: 60 }))).photoFile;
    expect(second).not.toBe(first);
    expect(await storedPhoto(id)).not.toEqual(firstBytes);
    expect(await prisma.userPhoto.count({ where: { userId: id } })).toBe(1);
    expect((await prisma.user.findUniqueOrThrow({ where: { id } })).photoFile).toBe(second);
  });

  it("if the database update fails the old photo is kept", async () => {
    const id = await student();
    const old = (await setStudentPhoto("admin-1", id, await makePng(600, 600))).photoFile;
    const before = await storedPhoto(id);
    vi.spyOn(prisma, "$transaction").mockRejectedValueOnce(new Error("database down"));
    await expect(setStudentPhoto("admin-1", id, await makeJpeg(700, 500))).rejects.toThrow("database down");
    expect(await storedPhoto(id)).toEqual(before);
    expect((await prisma.user.findUniqueOrThrow({ where: { id } })).photoFile).toBe(old);
  });

  it("removing deletes the picture and the initials avatar shows again; removing twice is harmless", async () => {
    const id = await student();
    await setStudentPhoto("admin-1", id, await makePng(600, 600));
    await removeStudentPhoto("admin-1", id);
    expect(await storedPhoto(id)).toBeNull();
    expect((await prisma.user.findUniqueOrThrow({ where: { id } })).photoFile).toBeNull();
    await expect(removeStudentPhoto("admin-1", id)).resolves.toBeUndefined();
  });

  it("only an administrator can change a photo, and an administrator's id is not a student", async () => {
    const id = await student();
    await createExternalStudent("stu-1");
    expect(await codeOf(setStudentPhoto("stu-1", id, await makePng(600, 600)))).toBe("FORBIDDEN");
    expect(await codeOf(setStudentPhoto("admin-1", "admin-2", await makePng(600, 600)))).toBe("NOT_FOUND");
    expect(await codeOf(removeStudentPhoto("stu-1", id))).toBe("FORBIDDEN");
  });

  it("the database refuses an empty or oversized picture, and one without an account", async () => {
    const id = await student();
    await expect(prisma.userPhoto.create({ data: { userId: id, bytes: new Uint8Array() } })).rejects.toThrow(/user_photo_bytes_chk/);
    await expect(prisma.userPhoto.create({ data: { userId: id, bytes: new Uint8Array(1024 * 1024 + 1) } })).rejects.toThrow(/user_photo_bytes_chk/);
    await expect(prisma.userPhoto.create({ data: { userId: "ghost", bytes: new Uint8Array([1]) } })).rejects.toThrow();
  });
});

describe("a student's own contact details", () => {
  const user = async (id: string, over: Record<string, unknown> = {}) => {
    await createExternalStudent(id);
    await prisma.user.update({ where: { id }, data: { mustChangePassword: false, ...over } });
    return id;
  };
  const row = (id: string) => prisma.user.findUniqueOrThrow({ where: { id } });

  it("changes the phone number and address only, whatever else is sent, and blank means none", async () => {
    const id = await user("contact-1");
    const other = await user("contact-2");
    const before = await row(id);
    await updateOwnContact(id, { phone: " +855 12 000 111 ", address: "Phnom Penh", name: "Someone Else", email: "x@example.com", id: other, role: "ADMIN" });
    expect(await row(id)).toMatchObject({ phone: "+855 12 000 111", address: "Phnom Penh", name: before.name, email: before.email, role: before.role });
    expect((await row(other)).phone).toBeNull();
    expect(await updateOwnContact(id, { phone: "", address: "  " })).toEqual({ phone: null, address: null });
  });

  it("refuses a wrong phone number, an account that is not an active student, and changes nothing", async () => {
    const id = await user("contact-1");
    expect(await codeOf(updateOwnContact(id, { phone: "call me" }))).toBe("VALIDATION");
    const suspended = await user("contact-3", { accountStatus: "SUSPENDED", suspendedAt: new Date(), suspensionReason: "OTHER" });
    const pending = await user("contact-4", { mustChangePassword: true });
    for (const who of [suspended, pending, "admin-1", "ghost"]) expect(await codeOf(updateOwnContact(who, { phone: "012" })), who).toBe("FORBIDDEN");
    expect((await row(suspended)).phone).toBeNull();
  });
});

describe("searching treats % and _ as ordinary characters", () => {
  it("in the student directory", async () => {
    await createStudent("admin-1", extInput({ name: "100% Real", email: "real@example.com" }));
    await createStudent("admin-1", extInput({ name: "Plain Name", email: "plain@example.com" }));
    const names = async (text: string) => (await listStudents("admin-1", parseStudentListQuery({ q: text }))).rows.map((r) => r.name);
    expect(await names("100%")).toEqual(["100% Real"]);
    expect(await names("%")).toEqual(["100% Real"]);
    expect(await names("_")).toEqual([]);
    expect(await names("pl_in")).toEqual([]);
    expect(await names("plain")).toEqual(["Plain Name"]);
  });

  it("in the department list", async () => {
    await dept("Arts_and_Design");
    await dept("Law");
    expect((await listDepartments("admin-1", { q: "%" })).map((d) => d.name)).toEqual([]);
    expect((await listDepartments("admin-1", { q: "_" })).map((d) => d.name)).toEqual(["Arts_and_Design"]);
    expect((await listDepartments("admin-1", { q: "arts_and" })).map((d) => d.name)).toEqual(["Arts_and_Design"]);
    expect((await listDepartments("admin-1", { q: "Law" })).map((d) => d.name)).toEqual(["Law"]);
  });
});

describe("a person's own profile photo", () => {
  const user = async (id: string, over: Record<string, unknown> = {}) => {
    await createExternalStudent(id);
    await prisma.user.update({ where: { id }, data: { mustChangePassword: false, ...over } });
    return id;
  };
  const photoOf = async (id: string) => (await prisma.user.findUniqueOrThrow({ where: { id } })).photoFile;

  it("a student uploads their own photo: no administrator is involved, and only they (and an administrator) can see it", async () => {
    const id = await user("own-1");
    await user("own-2");
    const { photoFile } = await setOwnPhoto(id, await makePng(800, 800));
    expect(photoFile).toMatch(PHOTO_NAME);
    expect(await storedPhoto(id)).not.toBeNull();
    expect(await photoOf(id)).toBe(photoFile);
    expect((await sharp((await storedPhoto(id))!).metadata()).width).toBe(512);
    expect(await readUserPhoto(id, id)).not.toBeNull();
    expect(await readUserPhoto("admin-1", id)).not.toBeNull();
    expect(await readUserPhoto("own-2", id)).toBeNull(); // another student sees nothing
    // A person's own change is not an administrator's action, so it is not added to the activity history.
    expect(await prisma.studentActivity.count({ where: { studentId: id } })).toBe(0);
  });

  it("a student replaces their own photo: the new one is shown and the old one is gone", async () => {
    const id = await user("own-1");
    const first = (await setOwnPhoto(id, await makePng(600, 600))).photoFile;
    const firstBytes = await storedPhoto(id);
    const second = (await setOwnPhoto(id, await makeJpeg(700, 500, { r: 200, g: 60, b: 60 }))).photoFile;
    expect(second).not.toBe(first); // a new name, so every browser fetches the new picture
    expect(await photoOf(id)).toBe(second);
    expect(await storedPhoto(id)).not.toEqual(firstBytes);
    expect(await prisma.userPhoto.count()).toBe(1);
  });

  it("a student removes their own photo: the picture is deleted, the initials show again, and removing twice is harmless", async () => {
    const id = await user("own-1");
    await setOwnPhoto(id, await makePng(600, 600));
    await removeOwnPhoto(id);
    expect(await storedPhoto(id)).toBeNull();
    expect(await photoOf(id)).toBeNull();
    expect(await readUserPhoto(id, id)).toBeNull();
    await expect(removeOwnPhoto(id)).resolves.toBeUndefined();
  });

  it("an administrator uploads, replaces and removes their own photo, and no other administrator or student can read it", async () => {
    await user("own-1");
    const first = (await setOwnPhoto("admin-1", await makePng(600, 600))).photoFile;
    expect(await photoOf("admin-1")).toBe(first);
    expect(await readUserPhoto("admin-1", "admin-1")).not.toBeNull();
    expect(await readUserPhoto("admin-2", "admin-1")).toBeNull();
    expect(await readUserPhoto("own-1", "admin-1")).toBeNull();
    const second = (await setOwnPhoto("admin-1", await makeWebp(700, 500))).photoFile;
    expect(second).not.toBe(first);
    await removeOwnPhoto("admin-1");
    expect(await storedPhoto("admin-1")).toBeNull();
    expect(await photoOf("admin-1")).toBeNull();
  });

  it("changing one's own photo never touches anyone else's", async () => {
    const a = await user("own-1");
    const b = await user("own-2");
    const bPhoto = (await setOwnPhoto(b, await makePng(600, 600))).photoFile;
    await setOwnPhoto(a, await makeJpeg(600, 600));
    await removeOwnPhoto(a);
    expect(await photoOf(b)).toBe(bPhoto);
    expect(await storedPhoto(b)).not.toBeNull();
  });

  it("a student cannot set or remove another person's photo through the administrator functions", async () => {
    const a = await user("own-1");
    const b = await user("own-2");
    const bPhoto = (await setOwnPhoto(b, await makePng(600, 600))).photoFile;
    expect(await codeOf(setStudentPhoto(a, b, await makePng(600, 600)))).toBe("FORBIDDEN");
    expect(await codeOf(removeStudentPhoto(a, b))).toBe("FORBIDDEN");
    expect(await codeOf(setStudentPhoto(a, "admin-1", await makePng(600, 600)))).toBe("FORBIDDEN");
    expect(await photoOf(b)).toBe(bPhoto);
    expect(await photoOf("admin-1")).toBeNull();
  });

  it("refuses invalid files safely: nothing is saved and the old photo stays", async () => {
    const id = await user("own-1");
    const old = (await setOwnPhoto(id, await makePng(600, 600))).photoFile;
    const before = await storedPhoto(id);
    const code = async (bytes: Uint8Array) => {
      try {
        await setOwnPhoto(id, bytes);
        return "OK";
      } catch (e) {
        return e instanceof StudentError ? (e.fieldErrors?.photo ?? e.code) : "THROWN";
      }
    };
    expect(await code(await makeGif(800, 600))).toBe("photoUnsupported");
    expect(await code(SVG_FILE)).toBe("photoUnsupported");
    expect(await code(Buffer.from("not an image at all"))).toBe("photoUnreadable");
    expect(await code(new Uint8Array())).toBe("photoUnreadable");
    expect(await code(Buffer.alloc(4 * 1024 * 1024 + 1))).toBe("photoTooLarge");
    expect(await storedPhoto(id)).toEqual(before);
    expect(await photoOf(id)).toBe(old);
  });

  it("an instructor uploads and removes their own photo, and no student can read it", async () => {
    await user("own-1");
    const id = "lecturer-1";
    await createAdminUser(id);
    await prisma.user.update({ where: { id }, data: { role: "INSTRUCTOR" } });
    const { photoFile } = await setOwnPhoto(id, await makePng(600, 600));
    expect(await photoOf(id)).toBe(photoFile);
    expect(await readUserPhoto(id, id)).not.toBeNull();
    expect(await readUserPhoto("own-1", id)).toBeNull();
    await removeOwnPhoto(id);
    expect(await storedPhoto(id)).toBeNull();
  });

  it("is refused for an unknown, suspended or not-yet-activated account, and changes nothing", async () => {
    const pending = await user("own-pending", { mustChangePassword: true });
    const suspended = await user("own-suspended", { accountStatus: "SUSPENDED", suspendedAt: new Date(), suspensionReason: "POLICY_VIOLATION" });
    expect(await codeOf(setOwnPhoto(pending, await makePng(600, 600)))).toBe("FORBIDDEN");
    expect(await codeOf(setOwnPhoto(suspended, await makePng(600, 600)))).toBe("FORBIDDEN");
    expect(await codeOf(removeOwnPhoto(pending))).toBe("FORBIDDEN");
    expect(await codeOf(setOwnPhoto("ghost", await makePng(600, 600)))).toBe("NOT_FOUND");
    expect(await prisma.userPhoto.count()).toBe(0);
  });

  it("uploads at the same moment all succeed and leave exactly one photo", async () => {
    const id = await user("own-1");
    await Promise.all([setOwnPhoto(id, await makePng(600, 600)), setOwnPhoto(id, await makeJpeg(600, 600)), setOwnPhoto(id, await makeWebp(600, 600))]);
    expect(await photoOf(id)).toMatch(PHOTO_NAME);
    expect(await prisma.userPhoto.count()).toBe(1);
  });

  it("if the database update fails the old photo is kept", async () => {
    const id = await user("own-1");
    const old = (await setOwnPhoto(id, await makePng(600, 600))).photoFile;
    const before = await storedPhoto(id);
    vi.spyOn(prisma, "$transaction").mockRejectedValueOnce(new Error("database down"));
    await expect(setOwnPhoto(id, await makeJpeg(700, 500))).rejects.toThrow("database down");
    expect(await storedPhoto(id)).toEqual(before);
    expect(await photoOf(id)).toBe(old);
  });
});
