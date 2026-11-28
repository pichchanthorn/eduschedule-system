import { randomUUID } from "node:crypto";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/server/db";
import { createAdminUser } from "../support/catalog-fixtures";
import { assertConnectedToTestDatabase } from "../support/db-name";

// System student IDs (EDU-BBU-YYYY-NNNNNN, EDU-EXT-YYYY-NNNNNN) on the real, fully migrated test database: how they are issued,
// that two accounts created at the same time never share one, and that nothing can change or reuse one.

beforeAll(async () => {
  await assertConnectedToTestDatabase(prisma);
});
beforeEach(async () => {
  // (the users are truncated by the shared setup; the counters start again from one so the numbers can be asserted)
  await prisma.$executeRawUnsafe('TRUNCATE TABLE "student_system_id_counter"');
  await createAdminUser("admin-1");
});

const ID = /^EDU-(BBU|EXT)-(\d{4})-(\d{6,})$/;
const at = (iso: string) => new Date(iso);

async function external(over: { id?: string; createdAt?: Date } = {}) {
  const id = over.id ?? `ext-${randomUUID()}`;
  return prisma.user.create({ data: { id, name: "Ext", email: `${id}@example.com`, role: "STUDENT", studentType: "EXTERNAL", ...(over.createdAt ? { createdAt: over.createdAt } : {}) } });
}
async function bbu(over: { id?: string; createdAt?: Date; universityId?: string | null } = {}) {
  const id = over.id ?? `bbu-${randomUUID()}`;
  return prisma.user.create({
    data: {
      id,
      name: "Bbu",
      email: `${id}@example.com`,
      role: "STUDENT",
      studentType: "BBU",
      bbuVerifiedAt: new Date(),
      bbuVerifiedById: "admin-1",
      ...(over.universityId !== undefined ? { universityStudentId: over.universityId } : {}),
      ...(over.createdAt ? { createdAt: over.createdAt } : {}),
    },
  });
}
const sysId = async (id: string) => (await prisma.user.findUniqueOrThrow({ where: { id }, select: { systemStudentId: true } })).systemStudentId;

describe("issuing", () => {
  it("gives every new student, of either type, an ID in the right format, when the account is created", async () => {
    const b = await bbu({ createdAt: at("2026-05-01T03:00:00Z") });
    const e = await external({ createdAt: at("2026-05-01T03:00:00Z") });
    expect(b.systemStudentId).toBe("EDU-BBU-2026-000001");
    expect(e.systemStudentId).toBe("EDU-EXT-2026-000001");
  });

  it("numbers each type and each year on its own, one after the other", async () => {
    const ids = [
      (await bbu({ createdAt: at("2026-05-01T00:00:00Z") })).systemStudentId,
      (await bbu({ createdAt: at("2026-06-01T00:00:00Z") })).systemStudentId,
      (await external({ createdAt: at("2026-06-02T00:00:00Z") })).systemStudentId,
      (await bbu({ createdAt: at("2027-02-01T00:00:00Z") })).systemStudentId,
      (await external({ createdAt: at("2026-07-02T00:00:00Z") })).systemStudentId,
      (await bbu({ createdAt: at("2026-08-01T00:00:00Z") })).systemStudentId,
    ];
    expect(ids).toEqual(["EDU-BBU-2026-000001", "EDU-BBU-2026-000002", "EDU-EXT-2026-000001", "EDU-BBU-2027-000001", "EDU-EXT-2026-000002", "EDU-BBU-2026-000003"]);
  });

  it("takes the year in Cambodia time: 16:59:59 UTC on 31 December is still that year, 17:00:00 UTC is already the next", async () => {
    expect((await external({ createdAt: at("2026-12-31T16:59:59Z") })).systemStudentId).toBe("EDU-EXT-2026-000001");
    expect((await external({ createdAt: at("2026-12-31T17:00:00Z") })).systemStudentId).toBe("EDU-EXT-2027-000001");
  });

  it("uses the creation time (now) when none is given: the current Cambodia year", async () => {
    const year = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Phnom_Penh", year: "numeric" }).format(new Date());
    expect((await external()).systemStudentId).toBe(`EDU-EXT-${year}-000001`);
  });

  it("gives an administrator none, and the database refuses to give one to anyone but a student", async () => {
    expect(await sysId("admin-1")).toBeNull();
    await expect(
      prisma.$executeRawUnsafe(`INSERT INTO "user" (id, name, email, role, student_type, system_student_id) VALUES ('adm-2', 'A', 'adm2@example.com', 'ADMIN', NULL, 'EDU-EXT-2026-000001')`),
    ).rejects.toThrow(/user_system_student_id_chk|check constraint/i);
  });

  it("ignores an ID supplied by the caller: the ID only ever comes from the counter", async () => {
    const e = await prisma.user.create({ data: { id: "forged", name: "F", email: "forged@example.com", role: "STUDENT", studentType: "EXTERNAL", systemStudentId: "EDU-BBU-1999-999999", createdAt: at("2026-05-01T00:00:00Z") } });
    expect(e.systemStudentId).toBe("EDU-EXT-2026-000001");
  });

  it("gives a new student no legacy ID of either kind", async () => {
    const e = await external();
    const b = await bbu();
    for (const s of [e, b]) expect([s.studentCode, s.externalStudentId]).toEqual([null, null]);
  });

  it("is unique even when many accounts are created at the same moment: every number once, none skipped", async () => {
    const created = await Promise.all(Array.from({ length: 24 }, (_, i) => (i % 2 === 0 ? external({ createdAt: at("2030-04-01T00:00:00Z") }) : bbu({ createdAt: at("2030-04-01T00:00:00Z") }))));
    const numbers = (type: string) =>
      created
        .map((s) => ID.exec(s.systemStudentId!)!)
        .filter((m) => m[1] === type)
        .map((m) => Number(m[3]))
        .sort((a, b) => a - b);
    expect(numbers("EXT")).toEqual(Array.from({ length: 12 }, (_, i) => i + 1));
    expect(numbers("BBU")).toEqual(Array.from({ length: 12 }, (_, i) => i + 1));
    expect(new Set(created.map((s) => s.systemStudentId)).size).toBe(24);
  });

  it("does not use up a number when the creation is rolled back, so there is no gap", async () => {
    await external({ createdAt: at("2026-05-01T00:00:00Z") });
    await expect(
      prisma.$transaction(async (tx) => {
        const lost = await tx.user.create({ data: { id: "rolled-back", name: "R", email: "rb@example.com", role: "STUDENT", studentType: "EXTERNAL", createdAt: at("2026-05-01T00:00:00Z") } });
        expect(lost.systemStudentId).toBe("EDU-EXT-2026-000002");
        throw new Error("abort");
      }),
    ).rejects.toThrow("abort");
    expect((await external({ createdAt: at("2026-05-01T00:00:00Z") })).systemStudentId).toBe("EDU-EXT-2026-000002");
  });

  it("is never reused: not after the account is removed, and not after it is suspended or reactivated", async () => {
    const first = await external({ id: "gone", createdAt: at("2026-05-01T00:00:00Z") });
    await prisma.$executeRawUnsafe(`DELETE FROM "user" WHERE id = 'gone'`);
    const second = await external({ createdAt: at("2026-05-01T00:00:00Z") });
    expect(first.systemStudentId).toBe("EDU-EXT-2026-000001");
    expect(second.systemStudentId).toBe("EDU-EXT-2026-000002");
  });
});

describe("immutability", () => {
  it("cannot be changed through Prisma, through SQL, or set to nothing", async () => {
    const s = await external({ id: "fixed" });
    const original = s.systemStudentId;
    await expect(prisma.user.update({ where: { id: "fixed" }, data: { systemStudentId: "EDU-EXT-2026-999999" } })).rejects.toThrow(/immutable/i);
    await expect(prisma.$executeRawUnsafe(`UPDATE "user" SET system_student_id = 'EDU-EXT-2026-999999' WHERE id = 'fixed'`)).rejects.toThrow(/immutable/i);
    await expect(prisma.user.update({ where: { id: "fixed" }, data: { systemStudentId: null } })).rejects.toThrow(/immutable|user_system_student_id_chk/i);
    expect(await sysId("fixed")).toBe(original);
  });

  it("does not change when the name, email, department, profile, photo, password flag, suspension or reactivation change", async () => {
    const dept = await prisma.department.create({ data: { name: "Computer Science" } });
    const s = await bbu({ id: "stable" });
    const original = s.systemStudentId;
    await prisma.user.update({ where: { id: "stable" }, data: { name: "New Name", email: "new@example.com", phone: "012 345 678", address: "Somewhere", photoFile: "x.webp", departmentId: dept.id, mustChangePassword: true } });
    await prisma.user.update({ where: { id: "stable" }, data: { accountStatus: "SUSPENDED", suspendedAt: new Date(), suspendedById: "admin-1", suspensionReason: "POLICY_VIOLATION" } });
    expect(await sysId("stable")).toBe(original);
    await prisma.user.update({ where: { id: "stable" }, data: { accountStatus: "ACTIVE", suspendedAt: null, suspendedById: null, suspensionReason: null } });
    expect(await sysId("stable")).toBe(original);
  });

  it("freezes the legacy IDs too: they can be read but never changed", async () => {
    await prisma.$executeRawUnsafe(`INSERT INTO "user" (id, name, email, role, student_type, student_code, external_student_id) VALUES ('old', 'O', 'old@example.com', 'STUDENT', 'EXTERNAL', 'EXT-2026-0001', 'EXT-2026-0001')`);
    await expect(prisma.$executeRawUnsafe(`UPDATE "user" SET student_code = 'EXT-2026-0002' WHERE id = 'old'`)).rejects.toThrow(/immutable/i);
    await expect(prisma.$executeRawUnsafe(`UPDATE "user" SET external_student_id = NULL WHERE id = 'old'`)).rejects.toThrow(/immutable/i);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: "old" } })).studentCode).toBe("EXT-2026-0001");
  });

  it("cannot be left behind by a change of student type: the ID's prefix must match the type", async () => {
    await bbu({ id: "typed" });
    await expect(prisma.$executeRawUnsafe(`UPDATE "user" SET student_type = 'EXTERNAL', bbu_verified_at = NULL, bbu_verified_by_id = NULL WHERE id = 'typed'`)).rejects.toThrow(/user_system_student_id_chk|check constraint/i);
  });
});

describe("the University ID", () => {
  it("is optional for a BBU student: with it, without it, and blank text is refused", async () => {
    expect((await bbu({ universityId: "OFFICIAL-1" })).universityStudentId).toBe("OFFICIAL-1");
    expect((await bbu({})).universityStudentId).toBeNull();
    expect((await bbu({ universityId: null })).universityStudentId).toBeNull(); // many students may have none
    await expect(bbu({ universityId: "   " })).rejects.toThrow(/university_student_id_not_blank|check constraint/i);
  });

  it("stays unique when present, and is never the system ID", async () => {
    const a = await bbu({ universityId: "OFFICIAL-2" });
    await expect(bbu({ universityId: "OFFICIAL-2" })).rejects.toThrow(/Unique constraint|university_student_id/i);
    expect(a.systemStudentId).toMatch(ID);
    expect(a.systemStudentId).not.toContain("OFFICIAL");
  });

  it("can be added, changed or removed later without touching the system ID", async () => {
    const s = await bbu({ id: "uni" });
    await prisma.user.update({ where: { id: "uni" }, data: { universityStudentId: "OFFICIAL-3" } });
    await prisma.user.update({ where: { id: "uni" }, data: { universityStudentId: "OFFICIAL-4" } });
    await prisma.user.update({ where: { id: "uni" }, data: { universityStudentId: null } });
    expect(await sysId("uni")).toBe(s.systemStudentId);
  });

  it("is only for BBU students, and a BBU student is still verified by an administrator", async () => {
    await expect(prisma.user.create({ data: { id: "x1", name: "X", email: "x1@example.com", role: "STUDENT", studentType: "EXTERNAL", universityStudentId: "OFFICIAL-5" } })).rejects.toThrow(/user_bbu_verification_chk|check constraint/i);
    await expect(prisma.user.create({ data: { id: "x2", name: "X", email: "x2@example.com", role: "STUDENT", studentType: "BBU" } })).rejects.toThrow(/user_bbu_verification_chk|check constraint/i);
  });
});
