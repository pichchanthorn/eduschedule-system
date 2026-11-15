import { randomUUID } from "node:crypto";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/server/db";
import { createAdminUser } from "../support/catalog-fixtures";
import { assertConnectedToTestDatabase } from "../support/db-name";

// The database rules behind student management, against the real eduschedule_test database: external student IDs,
// the generated student code, the integrity CHECKs, case-insensitive department names and the append-only history.

beforeAll(async () => {
  await assertConnectedToTestDatabase(prisma);
});

beforeEach(async () => {
  // The shared setup truncated the users; departments are referenced by users, so they are cleared here.
  await prisma.$executeRawUnsafe('TRUNCATE TABLE "department" RESTART IDENTITY CASCADE');
  await prisma.$executeRawUnsafe('TRUNCATE TABLE "student_id_counter"');
});

const newExternal = (id = randomUUID()) =>
  prisma.user.create({ data: { id, name: "Ext", email: `${id}@example.com`, role: "STUDENT", studentType: "EXTERNAL" } });

async function failureOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    return "OK";
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

const issue = async (year: number) => (await prisma.$queryRaw<{ id: string }[]>`SELECT next_external_student_id(${year}::int) AS id`)[0]!.id;

describe("external student IDs", () => {
  it("are EXT-YYYY-NNNN, assigned by the database on insert, and become the student code", async () => {
    const a = await newExternal();
    const b = await newExternal();
    expect(a.externalStudentId).toMatch(/^EXT-\d{4}-0001$/);
    expect(b.externalStudentId).toMatch(/^EXT-\d{4}-0002$/);
    const read = await prisma.user.findUniqueOrThrow({ where: { id: a.id }, select: { studentCode: true } });
    expect(read.studentCode).toBe(a.externalStudentId);
  });

  it("the year is the current year in Cambodia", async () => {
    const rows = await prisma.$queryRaw<{ y: number }[]>`SELECT EXTRACT(YEAR FROM (now() AT TIME ZONE 'Asia/Phnom_Penh'))::int AS y`;
    const year = rows[0]!.y;
    expect((await newExternal()).externalStudentId).toBe(`EXT-${year}-0001`);
  });

  it("restart at 0001 in a new year, and each year counts on its own", async () => {
    expect(await issue(2026)).toBe("EXT-2026-0001");
    expect(await issue(2026)).toBe("EXT-2026-0002");
    expect(await issue(2027)).toBe("EXT-2027-0001");
    expect(await issue(2026)).toBe("EXT-2026-0003");
    expect(await issue(2027)).toBe("EXT-2027-0002");
  });

  it("are unique when many students are created at the same moment", async () => {
    const created = await Promise.all(Array.from({ length: 25 }, () => newExternal()));
    const ids = created.map((u) => u.externalStudentId!);
    expect(new Set(ids).size).toBe(25);
    const numbers = ids.map((id) => Number(id.slice(-4))).sort((x, y) => x - y);
    expect(numbers).toEqual(Array.from({ length: 25 }, (_, i) => i + 1)); // no gaps, no repeats
  });

  it("are never reused: the counter only goes up, so each student gets a new number", async () => {
    const first = await newExternal();
    const second = await newExternal();
    expect(Number(second.externalStudentId!.slice(-4))).toBe(Number(first.externalStudentId!.slice(-4)) + 1);
  });

  it("a rolled-back creation never issued its number, so the next student can have it", async () => {
    await expect(
      prisma.$transaction(async (tx) => {
        await tx.user.create({ data: { id: randomUUID(), name: "Gone", email: "gone@example.com", role: "STUDENT", studentType: "EXTERNAL" } });
        throw new Error("abort");
      }),
    ).rejects.toThrow("abort");
    expect((await newExternal()).externalStudentId).toMatch(/-0001$/);
  });

  it("only an external student has one; BBU students and administrators have none", async () => {
    const admin = await createAdminUser("adm-1");
    const bbu = await prisma.user.create({
      data: { id: "bbu-1", name: "B", email: "bbu1@example.com", role: "STUDENT", studentType: "BBU", bbuStudentId: "BBU-0001", bbuVerifiedAt: new Date(), bbuVerifiedById: admin.id },
    });
    expect(bbu.externalStudentId).toBeNull();
    expect((await prisma.user.findUniqueOrThrow({ where: { id: bbu.id } })).studentCode).toBe("BBU-0001");
    expect((await prisma.user.findUniqueOrThrow({ where: { id: admin.id } })).studentCode).toBeNull();
    expect(await failureOf(prisma.user.update({ where: { id: admin.id }, data: { externalStudentId: "EXT-2026-9999" } }))).toMatch(/user_external_id_chk|constraint/i);
  });

  it("a BBU ID can never equal an external ID (one unique student code)", async () => {
    const admin = await createAdminUser("adm-2");
    const ext = await newExternal();
    const clash = await failureOf(
      prisma.user.create({
        data: { id: "bbu-x", name: "B", email: "bbux@example.com", role: "STUDENT", studentType: "BBU", bbuStudentId: ext.externalStudentId!, bbuVerifiedAt: new Date(), bbuVerifiedById: admin.id },
      }),
    );
    expect(clash).toMatch(/unique|student_code|constraint/i);
  });
});

describe("account status", () => {
  it("defaults to ACTIVE, and a suspension must say when and why", async () => {
    const student = await newExternal();
    expect((await prisma.user.findUniqueOrThrow({ where: { id: student.id } })).accountStatus).toBe("ACTIVE");
    expect(await failureOf(prisma.user.update({ where: { id: student.id }, data: { accountStatus: "SUSPENDED" } }))).toMatch(/constraint|user_account_status_chk/i);
    await expect(
      prisma.user.update({ where: { id: student.id }, data: { accountStatus: "SUSPENDED", suspendedAt: new Date(), suspensionReason: "POLICY_VIOLATION" } }),
    ).resolves.toBeDefined();
  });

  it("an administrator cannot be suspended", async () => {
    const admin = await createAdminUser("adm-3");
    const result = await failureOf(
      prisma.user.update({ where: { id: admin.id }, data: { accountStatus: "SUSPENDED", suspendedAt: new Date(), suspensionReason: "OTHER" } }),
    );
    expect(result).toMatch(/constraint|user_account_status_chk/i);
  });

  it("only a student can have a department", async () => {
    const admin = await createAdminUser("adm-4");
    const dept = await prisma.department.create({ data: { name: "Computer Science" } });
    expect(await failureOf(prisma.user.update({ where: { id: admin.id }, data: { departmentId: dept.id } }))).toMatch(/constraint|user_department_student_chk/i);
    const student = await newExternal();
    await expect(prisma.user.update({ where: { id: student.id }, data: { departmentId: dept.id } })).resolves.toBeDefined();
  });
});

describe("departments", () => {
  it("names are unique ignoring letter case, and cannot be blank", async () => {
    await prisma.department.create({ data: { name: "Business Management" } });
    expect(await failureOf(prisma.department.create({ data: { name: "business management" } }))).toMatch(/unique|department_name_lower_key/i);
    expect(await failureOf(prisma.department.create({ data: { name: "   " } }))).toMatch(/constraint|department_name_chk/i);
  });

  it("a department that students use cannot be deleted", async () => {
    const dept = await prisma.department.create({ data: { name: "Accounting" } });
    const student = await newExternal();
    await prisma.user.update({ where: { id: student.id }, data: { departmentId: dept.id } });
    expect(await failureOf(prisma.department.delete({ where: { id: dept.id } }))).toMatch(/foreign key|constraint|Restrict/i);
  });
});

describe("append-only history", () => {
  async function oneActivity() {
    const admin = await createAdminUser("adm-5");
    const student = await newExternal();
    const row = await prisma.studentActivity.create({
      data: { studentId: student.id, actorId: admin.id, type: "STUDENT_CREATED", details: { note: "x" } },
    });
    return { admin, student, row };
  }

  it("an activity record can be added but never changed or deleted", async () => {
    const { row } = await oneActivity();
    expect(await failureOf(prisma.studentActivity.update({ where: { id: row.id }, data: { reason: "edited" } }))).toMatch(/append-only/);
    expect(await failureOf(prisma.studentActivity.delete({ where: { id: row.id } }))).toMatch(/append-only/);
    expect(await prisma.studentActivity.count()).toBe(1);
  });

  it("department-change history, email attempts and announcement revisions are append-only too", async () => {
    const { admin, student, row } = await oneActivity();
    const dept = await prisma.department.create({ data: { name: "Marketing" } });
    const change = await prisma.studentDepartmentChange.create({ data: { studentId: student.id, toDepartmentId: dept.id, changedById: admin.id, reason: "new" } });
    expect(await failureOf(prisma.studentDepartmentChange.delete({ where: { id: change.id } }))).toMatch(/append-only/);

    const delivery = await prisma.emailDelivery.create({ data: { studentId: student.id, activityId: row.id, toEmail: "a@example.com", payload: {} } });
    const attempt = await prisma.emailAttempt.create({ data: { deliveryId: delivery.id, attemptNo: 1, success: false, error: "x" } });
    expect(await failureOf(prisma.emailAttempt.update({ where: { id: attempt.id }, data: { success: true } }))).toMatch(/append-only/);

    const ann = await prisma.announcement.create({ data: { title: "T", content: "C", createdById: admin.id } });
    const rev = await prisma.announcementRevision.create({ data: { announcementId: ann.id, revision: 1, adminId: admin.id, before: {}, after: {} } });
    expect(await failureOf(prisma.announcementRevision.delete({ where: { id: rev.id } }))).toMatch(/append-only/);
  });

  it("a student with history cannot be deleted (history is kept)", async () => {
    const { student } = await oneActivity();
    expect(await failureOf(prisma.user.delete({ where: { id: student.id } }))).toMatch(/foreign key|constraint|Restrict/i);
  });
});

describe("announcements and notifications", () => {
  it("an announcement's status needs its time, and a department audience needs a department", async () => {
    const admin = await createAdminUser("adm-6");
    expect(await failureOf(prisma.announcement.create({ data: { title: "T", content: "C", status: "SCHEDULED", createdById: admin.id } }))).toMatch(/constraint|announcement_status_chk/i);
    const ann = await prisma.announcement.create({ data: { title: "T", content: "C", createdById: admin.id } });
    expect(await failureOf(prisma.announcementAudience.create({ data: { announcementId: ann.id, kind: "DEPARTMENT" } }))).toMatch(/constraint|announcement_audience_department_chk/i);
    expect(await failureOf(prisma.announcementAudience.create({ data: { announcementId: ann.id, kind: "ALL", departmentId: randomUUID() } }))).toMatch(/constraint|foreign key/i);
  });

  it("one notification per student for the same event key, and priority sorts High, Medium, Low", async () => {
    const student = await newExternal();
    const base = { studentId: student.id, type: "SYSTEM_NOTICE" as const, category: "SYSTEM" as const, titleEn: "t", titleKm: "t", messageEn: "m", messageKm: "m" };
    await prisma.notification.create({ data: { ...base, priority: "LOW", dedupeKey: "k1" } });
    expect(await failureOf(prisma.notification.create({ data: { ...base, priority: "LOW", dedupeKey: "k1" } }))).toMatch(/unique|constraint/i);
    await prisma.notification.create({ data: { ...base, priority: "HIGH" } });
    await prisma.notification.create({ data: { ...base, priority: "MEDIUM" } });
    const rows = await prisma.notification.findMany({ where: { studentId: student.id }, orderBy: [{ priority: "asc" }, { createdAt: "desc" }] });
    expect(rows.map((r) => r.priority)).toEqual(["HIGH", "MEDIUM", "LOW"]);
  });
});
