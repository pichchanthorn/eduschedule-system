import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { reactivateStudent, resetStudentPassword, suspendStudent } from "@/features/students/account";
import { activityCsvLine, exportActivityCsv, listActivities, listActivityFilterOptions, listStudentActivities, openActivityCsv } from "@/features/students/activity-log";
import { activityDetailItems, CSV_BOM, CSV_HEADER, parseActivityQuery, type ActivityQuery } from "@/features/students/activity-query";
import { attemptDelivery } from "@/features/students/email-delivery";
import { StudentError } from "@/features/students/errors";
import { createStudent, listDepartmentHistory, updateStudent } from "@/features/students/students";
import { prisma } from "@/server/db";
import { createAdminUser } from "../support/catalog-fixtures";
import { assertConnectedToTestDatabase } from "../support/db-name";
import { fixedClock } from "../support/registration-fixtures";

// The activity log (one student's and the global one) and its CSV export, against the real eduschedule_test database.

beforeAll(async () => {
  await assertConnectedToTestDatabase(prisma);
});

beforeEach(async () => {
  await prisma.$executeRawUnsafe('TRUNCATE TABLE "department" RESTART IDENTITY CASCADE');
  await prisma.$executeRawUnsafe('TRUNCATE TABLE "student_id_counter"');
  await prisma.user.create({ data: { id: "admin-1", name: "Admin One", email: "admin-1@example.com", role: "ADMIN", studentType: null } });
  await createAdminUser("admin-2");
});

const q = (raw: Record<string, string> = {}): ActivityQuery => parseActivityQuery(raw);
const at = (iso: string) => ({ clock: fixedClock(new Date(iso)) });
async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    return "OK";
  } catch (error) {
    return error instanceof StudentError ? error.code : `THROWN:${error instanceof Error ? error.message : String(error)}`;
  }
}

/** Two students with a few events each, at known times (Cambodia is UTC+7). */
async function twoStudents() {
  const ratha = await createStudent("admin-1", { type: "EXTERNAL", name: "Vann Ratha", email: "ratha@example.com" }, at("2026-11-10T03:00:00.000Z"));
  const sophea = await createStudent("admin-2", { type: "EXTERNAL", name: "Chea Sophea", email: "sophea@example.com" }, at("2026-11-12T03:00:00.000Z"));
  await updateStudent("admin-1", ratha.id, { name: "Vann Ratha", email: "ratha@example.com", phone: "012 345 678" }, at("2026-11-11T03:00:00.000Z"));
  await resetStudentPassword("admin-2", ratha.id, at("2026-11-13T03:00:00.000Z"));
  const suspended = await suspendStudent("admin-1", sophea.id, { reason: "POLICY_VIOLATION", note: "n" }, at("2026-11-14T03:00:00.000Z"));
  await reactivateStudent("admin-2", sophea.id, { reason: "ISSUE_RESOLVED" }, at("2026-11-15T03:00:00.000Z"));
  return { ratha, sophea, suspended };
}

describe("listing the activity log", () => {
  it("shows every record, newest first, with the actor, the student and the details", async () => {
    await twoStudents();
    const result = await listActivities("admin-1", q());
    expect(result.total).toBe(8); // 2 created + 1 profile + (reset + revoked) + (suspend + revoked) + 1 reactivate
    expect(result.rows[0]).toMatchObject({ type: "ACCOUNT_REACTIVATED", reason: "ISSUE_RESOLVED", actor: { id: "admin-2", name: expect.any(String) }, student: { name: "Chea Sophea" } });
    const times = result.rows.map((r) => r.at);
    expect([...times].sort().reverse()).toEqual(times);
    expect(result.rows.find((r) => r.type === "STUDENT_CREATED" && r.student.name === "Vann Ratha")?.student.systemStudentId).toMatch(/^EDU-EXT-\d{4}-000001$/);
  });

  it("also finds a student's records by the University ID or the legacy ID, and the CSV carries the legacy ID in its last column", async () => {
    const dept = await prisma.department.create({ data: { name: "Law" } });
    const bbu = await createStudent("admin-1", { type: "BBU", name: "Uni Person", email: "uni@example.com", universityStudentId: "UNI-777", departmentId: dept.id });
    await prisma.user.create({ data: { id: "old-1", name: "Old Timer", email: "old@example.com", role: "STUDENT", studentType: "EXTERNAL", studentCode: "EXT-2025-0042", externalStudentId: "EXT-2025-0042" } });
    await prisma.studentActivity.create({ data: { studentId: "old-1", actorId: "admin-1", type: "PROFILE_UPDATED", details: { changes: { phone: { from: null, to: "012" } } } } });
    const ids = async (text: string) => [...new Set((await listActivities("admin-1", q({ q: text }))).rows.map((r) => r.student.id))];
    expect(await ids("uni-777")).toEqual([bbu.id]);
    expect(await ids("ext-2025-0042")).toEqual(["old-1"]);
    const rows = readCsv((await exportActivityCsv("admin-1", q({ student: "old-1" }))).slice(1));
    expect(rows[1]![9]).toBe("EXT-2025-0042");
    expect(rows[1]![4]).toMatch(/^EDU-EXT-\d{4}-\d{6}$/);
  });

  it("pages the results, and a page past the end shows the last page", async () => {
    await twoStudents();
    const first = await listActivities("admin-1", q({ pageSize: "10" }));
    expect(first).toMatchObject({ page: 1, pageSize: 10, pageCount: 1, total: 8 });

    // Many more records, to page through: 60 extra rows, 10 per page.
    const base = await prisma.studentActivity.findFirstOrThrow();
    await prisma.studentActivity.createMany({
      data: Array.from({ length: 60 }, (_, i) => ({ studentId: base.studentId, actorId: "admin-1", type: "PROFILE_UPDATED" as const, createdAt: new Date(Date.UTC(2026, 10, 20, 0, i)) })),
    });
    const page1 = await listActivities("admin-1", q({ pageSize: "10" }));
    const page2 = await listActivities("admin-1", q({ pageSize: "10", page: "2" }));
    expect(page1.total).toBe(68);
    expect(page1.pageCount).toBe(7);
    expect(page1.rows).toHaveLength(10);
    expect(page2.rows.map((r) => r.id).filter((id) => page1.rows.some((r) => r.id === id))).toEqual([]); // no overlap
    const last = await listActivities("admin-1", q({ pageSize: "10", page: "999" }));
    expect(last.page).toBe(7);
    expect(last.rows).toHaveLength(8);
  });

  it("filters by type, administrator, student and date range, and by all of them together", async () => {
    const { ratha, sophea } = await twoStudents();
    expect((await listActivities("admin-1", q({ type: "ACCOUNT_SUSPENDED" }))).rows.map((r) => r.student.id)).toEqual([sophea.id]);
    expect((await listActivities("admin-1", q({ admin: "admin-2" }))).rows.every((r) => r.actor.id === "admin-2")).toBe(true);
    expect((await listActivities("admin-1", q({ admin: "admin-2" }))).total).toBe(4); // sophea created, reset + revoked, reactivated
    expect((await listActivities("admin-1", q({ student: ratha.id }))).rows.every((r) => r.student.id === ratha.id)).toBe(true);
    expect((await listActivities("admin-1", q({ student: ratha.id }))).total).toBe(4);
    expect((await listActivities("admin-1", q({ student: ratha.id, admin: "admin-2" }))).total).toBe(2);
    expect((await listActivities("admin-1", q({ student: ratha.id, admin: "admin-2", type: "PASSWORD_RESET" }))).total).toBe(1);
    expect((await listActivities("admin-1", q({ student: sophea.id, type: "PASSWORD_RESET" }))).total).toBe(0);
  });

  it("date ranges are Cambodia days and include both end days", async () => {
    await twoStudents(); // records at 10:00 Cambodia time on 10, 11, 12, 13, 14, 15 Nov
    expect((await listActivities("admin-1", q({ from: "2026-11-11", to: "2026-11-12" }))).total).toBe(2);
    expect((await listActivities("admin-1", q({ from: "2026-11-13" }))).total).toBe(5);
    expect((await listActivities("admin-1", q({ to: "2026-11-10" }))).total).toBe(1);
    // 01:00 on the 11th in Cambodia is still the 10th in UTC: it belongs to the 11th.
    const base = await prisma.studentActivity.findFirstOrThrow();
    await prisma.studentActivity.create({ data: { studentId: base.studentId, actorId: "admin-1", type: "PROFILE_UPDATED", createdAt: new Date("2026-11-10T18:00:00.000Z") } });
    expect((await listActivities("admin-1", q({ from: "2026-11-11", to: "2026-11-11" }))).total).toBe(2);
  });

  it("searches the student's name, student ID and email, the administrator's name, and the reason", async () => {
    const { ratha } = await twoStudents();
    const ids = async (text: string) => (await listActivities("admin-1", q({ q: text }))).rows.map((r) => r.student.id);
    expect(new Set(await ids("ratha"))).toEqual(new Set([ratha.id])); // name and email
    expect(await ids("vann")).not.toHaveLength(0);
    expect(new Set(await ids(ratha.systemStudentId))).toEqual(new Set([ratha.id])); // the system ID
    expect((await listActivities("admin-1", q({ q: "admin one" }))).rows.every((r) => r.actor.name === "Admin One")).toBe(true);
    expect((await listActivities("admin-1", q({ q: "policy_violation" }))).total).toBeGreaterThan(0);
    expect((await listActivities("admin-1", q({ q: "nobody-by-this-name" }))).total).toBe(0);
  });

  it("treats % and _ in the search as ordinary characters", async () => {
    await createStudent("admin-1", { type: "EXTERNAL", name: "100% Real", email: "real@example.com" });
    await createStudent("admin-1", { type: "EXTERNAL", name: "Plain Name", email: "plain@example.com" });
    expect((await listActivities("admin-1", q({ q: "100%" }))).total).toBe(1);
    expect((await listActivities("admin-1", q({ q: "%" }))).total).toBe(1);
    expect((await listActivities("admin-1", q({ q: "_" }))).total).toBe(0);
  });

  it("one student's history lists only that student, and shows how a suspension email is doing", async () => {
    const { sophea, ratha, suspended } = await twoStudents();
    const history = await listStudentActivities("admin-1", sophea.id, q());
    expect(history.rows.every((r) => r.student.id === sophea.id)).toBe(true);
    const suspension = history.rows.find((r) => r.type === "ACCOUNT_SUSPENDED")!;
    expect(suspension.email).toMatchObject({ id: suspended.emailDeliveryId, status: "PENDING", attempts: 0 });
    expect(history.rows.find((r) => r.type === "ACCOUNT_REACTIVATED")!.email).toBeNull();

    await attemptDelivery(suspended.emailDeliveryId, at("2026-11-14T03:00:00.000Z")); // no provider: fails honestly
    const again = (await listStudentActivities("admin-1", sophea.id, q())).rows.find((r) => r.type === "ACCOUNT_SUSPENDED")!;
    expect(again.email).toMatchObject({ status: "RETRYING", attempts: 1, lastError: "EMAIL_NOT_CONFIGURED" });
    // A student filter in the address cannot widen a student's own page.
    expect((await listStudentActivities("admin-1", ratha.id, q({ student: sophea.id }))).rows.every((r) => r.student.id === ratha.id)).toBe(true);
  });

  it("offers everyone who did something in the log as filter choices, each with their role", async () => {
    const { ratha } = await twoStudents();
    const before = await listActivityFilterOptions("admin-2");
    expect(before.actors.map((a) => [a.id, a.role]).sort()).toEqual([["admin-1", "ADMIN"], ["admin-2", "ADMIN"]]);

    // A student who registers for themselves is in the log as the one who did it, and never as an administrator.
    await prisma.studentActivity.create({ data: { studentId: ratha.id, actorId: ratha.id, type: "REGISTRATION_ADDED" } });
    const { actors } = await listActivityFilterOptions("admin-2");
    expect(actors).toContainEqual({ id: ratha.id, name: "Vann Ratha", role: "STUDENT" });
    const own = await listActivities("admin-1", q({ admin: ratha.id }));
    expect(own.rows.map((r) => r.actor)).toEqual([{ id: ratha.id, name: "Vann Ratha", role: "STUDENT" }]);
    expect(readCsv((await exportActivityCsv("admin-1", q({ admin: ratha.id }))).slice(1))[1]!.slice(1, 4)).toEqual(["Vann Ratha", "STUDENT", "Vann Ratha"]);
  });

  it("is for administrators only", async () => {
    const { ratha } = await twoStudents();
    expect(await codeOf(listActivities(ratha.id, q()))).toBe("FORBIDDEN");
    expect(await codeOf(listActivities("ghost", q()))).toBe("FORBIDDEN");
    expect(await codeOf(listStudentActivities(ratha.id, ratha.id, q()))).toBe("FORBIDDEN");
    expect(await codeOf(listActivityFilterOptions(ratha.id))).toBe("FORBIDDEN");
    expect(await codeOf(exportActivityCsv(ratha.id, q()))).toBe("FORBIDDEN");
    expect(await codeOf(openActivityCsv("ghost", q()))).toBe("FORBIDDEN");
  });
});

/** Splits a CSV into rows of cells (a small reader, enough for these tests: handles quotes and doubled quotes). */
function readCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\r" && text[i + 1] === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      i++;
    } else cell += c;
  }
  return rows;
}

describe("exporting the log as CSV", () => {
  it("is UTF-8 with a byte order mark, and has the required columns in order", async () => {
    await twoStudents();
    const csv = await exportActivityCsv("admin-1", q());
    expect(csv.startsWith(CSV_BOM)).toBe(true);
    expect(CSV_HEADER).toEqual(["Date/Time", "Performed By", "Role", "Student Name", "Student ID", "Activity Type", "Action", "Reason", "Details", "Legacy ID"]);
    const rows = readCsv(csv.slice(CSV_BOM.length));
    expect(rows[0]).toEqual([...CSV_HEADER]);
    expect(rows).toHaveLength(1 + 8);
    const suspend = rows.find((r) => r[5] === "ACCOUNT_SUSPENDED")!;
    expect(suspend.slice(0, 2)).toEqual(["2026-11-14 10:00:00", expect.any(String)]);
    expect(suspend[2]).toBe("ADMIN");
    expect(suspend[3]).toBe("Chea Sophea");
    expect(suspend[4]).toMatch(/^EDU-EXT-\d{4}-000002$/); // the system ID
    expect(suspend[9]).toBe(""); // a student created now has no legacy ID
    expect(suspend[6]).toBe("Account suspended");
    expect(suspend[7]).toBe("POLICY_VIOLATION");
    expect(suspend[8]).toContain("Note: n");
  });

  it("exports exactly the filtered records (all pages), not the whole log and not just one page", async () => {
    const { ratha } = await twoStudents();
    const filters = { student: ratha.id, admin: "admin-2" };
    const expected = await listActivities("admin-1", q({ ...filters, pageSize: "10" }));
    expect(expected.total).toBe(2);
    const rows = readCsv((await exportActivityCsv("admin-1", q(filters))).slice(1));
    expect(rows).toHaveLength(1 + expected.total);
    expect(rows.slice(1).every((r) => r[3] === "Vann Ratha")).toBe(true);

    // A filter that matches nothing exports only the header.
    expect(readCsv((await exportActivityCsv("admin-1", q({ q: "no-such-person" }))).slice(1))).toHaveLength(1);
    // A date range limits the export.
    expect(readCsv((await exportActivityCsv("admin-1", q({ from: "2026-11-14", to: "2026-11-15" }))).slice(1))).toHaveLength(1 + 3);
  });

  it("exports every record when there are more than one batch, with none missing or repeated", async () => {
    await twoStudents();
    const base = await prisma.studentActivity.findFirstOrThrow();
    await prisma.studentActivity.createMany({
      data: Array.from({ length: 1_300 }, (_, i) => ({ studentId: base.studentId, actorId: "admin-1", type: "PROFILE_UPDATED" as const, reason: `r${i}`, createdAt: new Date(Date.UTC(2026, 10, 25, 0, 0, i % 50)) })),
    });
    const total = await prisma.studentActivity.count();
    const rows = readCsv((await exportActivityCsv("admin-1", q())).slice(1));
    expect(rows).toHaveLength(1 + total);
    const reasons = rows.slice(1).map((r) => r[7]).filter((r) => r?.startsWith("r"));
    expect(new Set(reasons).size).toBe(1_300);
  });

  it("keeps Khmer names intact, and makes a name that starts with = harmless", async () => {
    await createStudent("admin-1", { type: "EXTERNAL", name: "សុខ ដារ៉ា", email: "km@example.com" });
    await createStudent("admin-1", { type: "EXTERNAL", name: "=HYPERLINK(\"http://x\")", email: "formula@example.com" });
    const csv = await exportActivityCsv("admin-1", q());
    expect(csv).toContain("សុខ ដារ៉ា");
    expect(csv).not.toMatch(/(^|,)=HYPERLINK/m);
    expect(csv).toContain("'=HYPERLINK");
  });

  it("never contains a password, a hash or a token", async () => {
    const { ratha } = await twoStudents();
    const { temporaryPassword } = await resetStudentPassword("admin-1", ratha.id, at("2026-11-16T03:00:00.000Z"));
    const hash = (await prisma.account.findFirstOrThrow({ where: { userId: ratha.id, providerId: "credential" } })).password!;
    const csv = await exportActivityCsv("admin-1", q());
    expect(csv).not.toContain(temporaryPassword);
    expect(csv).not.toContain(hash);
    expect(csv).toContain("PASSWORD_RESET"); // the event is listed; only its secret is never there
    // The details column of every row holds no secret-looking key.
    for (const row of readCsv(csv.slice(1)).slice(1)) expect(row[8]).not.toMatch(/pass|secret|token|hash/i);
  });

  it("a record that somehow holds a secret-looking key is still exported without it", () => {
    const line = activityCsvLine({
      id: "x",
      at: "2026-11-20T03:00:00.000Z",
      type: "PROFILE_UPDATED",
      reason: null,
      details: { changes: { phone: { from: null, to: "012" } }, password: "leak", nested: { token: "leak2" } },
      items: activityDetailItems("PROFILE_UPDATED", { changes: { phone: { from: null, to: "012" } }, password: "leak" }),
      actor: { id: "a", name: "A", role: "ADMIN" },
      student: { id: "s", name: "S", systemStudentId: null, legacyStudentId: null },
      email: null,
    });
    expect(line).toContain("Phone: (none) → 012");
    expect(line).not.toContain("leak");
  });
});

describe("department changes read as names, not IDs", () => {
  const changeOf = async (studentId: string) => (await listStudentActivities("admin-1", studentId, q())).rows.find((r) => r.type === "DEPARTMENT_CHANGED")!;

  async function studentWithTwoDepartments() {
    const cs = await prisma.department.create({ data: { name: "Computer Science" } });
    const law = await prisma.department.create({ data: { name: "Law" } });
    const created = await createStudent("admin-1", { type: "EXTERNAL", name: "Vann Ratha", email: "ratha@example.com", departmentId: cs.id }, at("2026-11-10T03:00:00.000Z"));
    await updateStudent("admin-1", created.id, { name: "Vann Ratha", email: "ratha@example.com", departmentId: law.id, departmentReason: "Transfer" }, at("2026-11-11T03:00:00.000Z"));
    return { cs, law, studentId: created.id };
  }

  it("shows the previous and the new department by name, and no database ID", async () => {
    const { studentId, cs, law } = await studentWithTwoDepartments();
    const row = await changeOf(studentId);
    expect(row.items).toEqual([{ field: "department", from: "Computer Science", to: "Law" }]);
    expect(JSON.stringify(row.items)).not.toContain(cs.id);
    expect(JSON.stringify(row.items)).not.toContain(law.id);
    const csv = await exportActivityCsv("admin-1", q({ student: studentId, type: "DEPARTMENT_CHANGED" }));
    expect(csv).toContain("Department: Computer Science → Law");
    expect(csv).not.toContain(cs.id);
  });

  it("keeps the names as they were when a department is renamed or deactivated afterwards", async () => {
    const { studentId, cs, law } = await studentWithTwoDepartments();
    await prisma.department.update({ where: { id: cs.id }, data: { name: "Computing and IT" } });
    await prisma.department.update({ where: { id: law.id }, data: { name: "School of Law", active: false } });
    const row = await changeOf(studentId);
    expect(row.items).toEqual([{ field: "department", from: "Computer Science", to: "Law" }]);
    // The student's creation record keeps the department's name from that moment too.
    const created = (await listStudentActivities("admin-1", studentId, q())).rows.find((r) => r.type === "STUDENT_CREATED")!;
    expect(created.items).toContainEqual({ field: "department", value: "Computer Science" });
  });

  it("the department history on the Academic tab also keeps the names of the time", async () => {
    const { studentId, cs } = await studentWithTwoDepartments();
    await prisma.department.update({ where: { id: cs.id }, data: { name: "Computing and IT" } });
    const history = await listDepartmentHistory("admin-1", studentId);
    expect(history.map((h) => [h.from, h.to])).toEqual([["Computer Science", "Law"], [null, "Computer Science"]]);
  });

  it("a record written before names were kept (IDs only) still shows a name, looked up from its ID", async () => {
    const { studentId, cs, law } = await studentWithTwoDepartments();
    await prisma.$executeRawUnsafe('ALTER TABLE "student_activity" DISABLE TRIGGER "student_activity_append_only"');
    try {
      await prisma.$executeRaw`UPDATE student_activity SET details = jsonb_build_object('from', jsonb_build_object('id', ${cs.id}::text), 'to', jsonb_build_object('id', ${law.id}::text)) WHERE student_id = ${studentId} AND type = 'DEPARTMENT_CHANGED'`;
    } finally {
      await prisma.$executeRawUnsafe('ALTER TABLE "student_activity" ENABLE TRIGGER "student_activity_append_only"');
    }
    const row = await changeOf(studentId);
    expect(row.items).toEqual([{ field: "department", from: "Computer Science", to: "Law" }]);
  });

  it("removing a department is shown as a change to none", async () => {
    const cs = await prisma.department.create({ data: { name: "Computer Science" } });
    const created = await createStudent("admin-1", { type: "EXTERNAL", name: "Vann Ratha", email: "ratha@example.com", departmentId: cs.id }, at("2026-11-10T03:00:00.000Z"));
    await updateStudent("admin-1", created.id, { name: "Vann Ratha", email: "ratha@example.com", departmentId: null }, at("2026-11-11T03:00:00.000Z"));
    expect((await changeOf(created.id)).items).toEqual([{ field: "department", from: "Computer Science", to: null }]);
  });
});
