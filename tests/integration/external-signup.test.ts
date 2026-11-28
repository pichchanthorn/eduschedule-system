import { describe, expect, it } from "vitest";
import { isBbuDiscountEligible } from "@/domain/account";
import { prisma } from "@/server/db";
import { authPost, TEST_PASSWORD_A } from "../support/auth-http";

async function userByEmail(email: string) {
  return prisma.user.findUniqueOrThrow({ where: { email }, include: { accounts: true } });
}

describe("password policy enforced by the server (owner decision D3)", () => {
  it("Better Auth itself rejects 11 characters and accepts 12", async () => {
    const eleven = await authPost("/sign-up/email", { name: "Eleven", email: "eleven@example.com", password: "a".repeat(11) });
    expect(eleven.status).toBeGreaterThanOrEqual(400);
    expect(await prisma.user.findUnique({ where: { email: "eleven@example.com" } })).toBeNull();

    const twelve = await authPost("/sign-up/email", { name: "Twelve", email: "twelve@example.com", password: "a".repeat(12) });
    expect(twelve.status).toBe(200);
    expect(await prisma.user.findUnique({ where: { email: "twelve@example.com" } })).not.toBeNull();
  });
});

describe("external learner sign-up", () => {
  it("creates an EXTERNAL student with no BBU data, signs them in, and cannot be discount-eligible", async () => {
    const res = await authPost("/sign-up/email", {
      name: "Vann Ratha",
      email: "ratha@example.com",
      password: TEST_PASSWORD_A,
    });
    expect(res.status).toBe(200);
    expect(res.cookie).toContain("session_token");

    const user = await userByEmail("ratha@example.com");
    expect(user.role).toBe("STUDENT");
    expect(user.studentType).toBe("EXTERNAL");
    expect(user.universityStudentId).toBeNull();
    expect(user.systemStudentId).toMatch(/^EDU-EXT-\d{4}-000001$/); // assigned by the database, whichever way the account is created
    expect(user.studentCode).toBeNull();
    expect(user.bbuVerifiedAt).toBeNull();
    expect(user.bbuVerifiedById).toBeNull();
    expect(user.mustChangePassword).toBe(false);
    expect(isBbuDiscountEligible(user)).toBe(false);

    const signIn = await authPost("/sign-in/email", { email: "ratha@example.com", password: TEST_PASSWORD_A });
    expect(signIn.status).toBe(200);
  });

  it("does NOT grant BBU status to a BBU-looking email address", async () => {
    for (const email of ["student@bbu.edu.kh", "Student2@BBU.EDU.KH", "someone@mail.bbu.edu.kh"]) {
      const res = await authPost("/sign-up/email", { name: "Looks Like BBU", email, password: TEST_PASSWORD_A });
      expect(res.status).toBe(200);
      const user = await userByEmail(email.toLowerCase());
      expect(user.studentType).toBe("EXTERNAL");
      expect(user.bbuVerifiedAt).toBeNull();
      expect(isBbuDiscountEligible(user)).toBe(false);
    }
  });

  it("stores only a password hash, never the plaintext", async () => {
    await authPost("/sign-up/email", { name: "Hash Check", email: "hash@example.com", password: TEST_PASSWORD_A });
    const user = await userByEmail("hash@example.com");
    const stored = user.accounts[0]?.password ?? "";
    expect(stored.length).toBeGreaterThan(40);
    expect(stored).not.toContain(TEST_PASSWORD_A);
    expect(stored).not.toBe(TEST_PASSWORD_A);

    const dump = JSON.stringify(await prisma.$queryRawUnsafe('SELECT * FROM "account"'));
    expect(dump).not.toContain(TEST_PASSWORD_A);
  });

  it("ignores or rejects attempts to set role / BBU fields at sign-up", async () => {
    const res = await authPost("/sign-up/email", {
      name: "Sneaky",
      email: "sneaky@example.com",
      password: TEST_PASSWORD_A,
      role: "ADMIN",
      studentType: "BBU",
      universityStudentId: "HACK-1",
      systemStudentId: "EDU-BBU-1999-999999",
      bbuVerifiedAt: new Date().toISOString(),
      bbuVerifiedById: "someone",
      mustChangePassword: false,
    });
    // Either the request is refused outright, or the extra fields are ignored. Never honoured.
    const user = await prisma.user.findUnique({ where: { email: "sneaky@example.com" } });
    if (res.status === 200) {
      expect(user?.role).toBe("STUDENT");
      expect(user?.studentType).toBe("EXTERNAL");
      expect(user?.universityStudentId).toBeNull();
      expect(user?.systemStudentId).toMatch(/^EDU-EXT-\d{4}-\d{6}$/); // never the forged one
      expect(user?.bbuVerifiedAt).toBeNull();
    } else {
      expect(res.status).toBeGreaterThanOrEqual(400);
      expect(user).toBeNull();
    }
  });

  it("does not let a signed-in external learner upgrade themselves via update-user", async () => {
    const signUp = await authPost("/sign-up/email", {
      name: "Upgrader",
      email: "upgrader@example.com",
      password: TEST_PASSWORD_A,
    });
    await authPost(
      "/update-user",
      { name: "Upgrader 2", role: "ADMIN", studentType: "BBU", universityStudentId: "HACK-2", systemStudentId: "EDU-BBU-1999-999998", studentCode: "HACK-3", bbuVerifiedAt: new Date().toISOString() },
      signUp.cookie,
    );
    const user = await userByEmail("upgrader@example.com");
    expect(user.role).toBe("STUDENT");
    expect(user.studentType).toBe("EXTERNAL");
    expect(user.universityStudentId).toBeNull();
    expect(user.systemStudentId).toMatch(/^EDU-EXT-\d{4}-\d{6}$/); // an update request can never change the ID
    expect(user.studentCode).toBeNull();
    expect(user.bbuVerifiedAt).toBeNull();
    expect(isBbuDiscountEligible(user)).toBe(false);
  });

  it("rejects duplicate emails, short passwords, and does not reveal which part of a login failed", async () => {
    await authPost("/sign-up/email", { name: "First", email: "dup@example.com", password: TEST_PASSWORD_A });

    const dup = await authPost("/sign-up/email", { name: "Second", email: "DUP@example.com", password: TEST_PASSWORD_A });
    expect(dup.status).toBeGreaterThanOrEqual(400);
    expect(await prisma.user.count({ where: { email: "dup@example.com" } })).toBe(1);

    const short = await authPost("/sign-up/email", { name: "Short", email: "short@example.com", password: "123456789" });
    expect(short.status).toBeGreaterThanOrEqual(400);
    expect(await prisma.user.findUnique({ where: { email: "short@example.com" } })).toBeNull();

    const wrongPassword = await authPost("/sign-in/email", { email: "dup@example.com", password: "wrong-password-123" });
    const unknownUser = await authPost("/sign-in/email", { email: "nobody@example.com", password: "wrong-password-123" });
    expect(wrongPassword.status).toBe(401);
    expect(unknownUser.status).toBe(401);
    expect(wrongPassword.body?.code).toBe(unknownUser.body?.code);
  });
});
