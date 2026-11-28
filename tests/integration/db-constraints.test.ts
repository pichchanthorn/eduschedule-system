import { describe, expect, it } from "vitest";
import { prisma } from "@/server/db";

// Raw SQL on purpose: these prove the DATABASE itself refuses invalid account states,
// independent of any application code.
async function insertAdmin(id: string) {
  await prisma.$executeRawUnsafe(
    `INSERT INTO "user" (id, name, email, role, student_type) VALUES ('${id}', 'Admin', '${id}@example.com', 'ADMIN', NULL)`,
  );
}

describe("database integrity rules", () => {
  it("rejects a BBU student without verification data", async () => {
    await expect(
      prisma.$executeRawUnsafe(
        `INSERT INTO "user" (id, name, email, role, student_type) VALUES ('u1', 'N', 'u1@example.com', 'STUDENT', 'BBU')`,
      ),
    ).rejects.toThrow(/user_bbu_verification_chk|check constraint/i);
  });

  it("rejects an EXTERNAL student carrying BBU verification data", async () => {
    await insertAdmin("adm");
    await expect(
      prisma.$executeRawUnsafe(
        `INSERT INTO "user" (id, name, email, role, student_type, university_student_id, bbu_verified_at, bbu_verified_by_id)
         VALUES ('u2', 'N', 'u2@example.com', 'STUDENT', 'EXTERNAL', 'X-1', now(), 'adm')`,
      ),
    ).rejects.toThrow(/user_bbu_verification_chk|check constraint/i);
  });

  it("rejects an admin with a student type, and a student without one", async () => {
    await expect(
      prisma.$executeRawUnsafe(
        `INSERT INTO "user" (id, name, email, role, student_type) VALUES ('u3', 'N', 'u3@example.com', 'ADMIN', 'EXTERNAL')`,
      ),
    ).rejects.toThrow(/user_role_student_type_chk|check constraint/i);
    await expect(
      prisma.$executeRawUnsafe(
        `INSERT INTO "user" (id, name, email, role, student_type) VALUES ('u4', 'N', 'u4@example.com', 'STUDENT', NULL)`,
      ),
    ).rejects.toThrow(/user_role_student_type_chk|check constraint/i);
  });

  it("rejects non-lowercase emails and blank student IDs", async () => {
    await expect(
      prisma.$executeRawUnsafe(
        `INSERT INTO "user" (id, name, email, role, student_type) VALUES ('u5', 'N', 'Mixed@Example.com', 'STUDENT', 'EXTERNAL')`,
      ),
    ).rejects.toThrow(/user_email_lowercase_chk|check constraint/i);
    await insertAdmin("adm2");
    await expect(
      prisma.$executeRawUnsafe(
        `INSERT INTO "user" (id, name, email, role, student_type, university_student_id, bbu_verified_at, bbu_verified_by_id)
         VALUES ('u6', 'N', 'u6@example.com', 'STUDENT', 'BBU', '   ', now(), 'adm2')`,
      ),
    ).rejects.toThrow(/not_blank_chk|check constraint/i);
  });

  it("accepts the valid shapes", async () => {
    await insertAdmin("adm3");
    await prisma.$executeRawUnsafe(
      `INSERT INTO "user" (id, name, email, role, student_type, university_student_id, bbu_verified_at, bbu_verified_by_id)
       VALUES ('ok1', 'N', 'ok1@example.com', 'STUDENT', 'BBU', 'S-1', now(), 'adm3')`,
    );
    await prisma.$executeRawUnsafe(
      `INSERT INTO "user" (id, name, email, role, student_type) VALUES ('ok2', 'N', 'ok2@example.com', 'STUDENT', 'EXTERNAL')`,
    );
    expect(await prisma.user.count()).toBe(3);
  });
});
