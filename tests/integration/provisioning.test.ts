import { describe, expect, it } from "vitest";
import { isBbuDiscountEligible } from "@/domain/account";
import { createAdminAccount } from "@/features/auth/bootstrap";
import { AuthFlowError } from "@/features/auth/errors";
import { changeOwnPassword } from "@/features/auth/password-change";
import { provisionBbuStudent } from "@/features/auth/provisioning";
import { prisma } from "@/server/db";
import { authPost, randomPassword, TEST_PASSWORD_A } from "../support/auth-http";

async function makeAdmin(email = "admin@example.com") {
  return createAdminAccount({ name: "Admin One", email, password: TEST_PASSWORD_A, mustChangePassword: false });
}

async function makeExternal(email = "ext@example.com") {
  await authPost("/sign-up/email", { name: "Ext Learner", email, password: TEST_PASSWORD_A });
  return prisma.user.findUniqueOrThrow({ where: { email } });
}

const studentInput = { name: "Chan Sophea", email: "sophea@example.com", bbuStudentId: "BBU-0042" };

async function expectCode(promise: Promise<unknown>, code: string) {
  await expect(promise).rejects.toBeInstanceOf(AuthFlowError);
  await expect(promise).rejects.toMatchObject({ code });
}

describe("admin bootstrap", () => {
  it("creates an ADMIN with no student type, who can sign in", async () => {
    const { userId } = await makeAdmin();
    const admin = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    expect(admin.role).toBe("ADMIN");
    expect(admin.studentType).toBeNull();
    expect((await authPost("/sign-in/email", { email: "admin@example.com", password: TEST_PASSWORD_A })).status).toBe(200);
  });

  it("requires an operator-chosen password of at least 12 characters", async () => {
    await expectCode(createAdminAccount({ name: "A", email: "a11@example.com", password: "x".repeat(11), mustChangePassword: false }), "VALIDATION");
    await expect(createAdminAccount({ name: "A", email: "a12@example.com", password: "x".repeat(12), mustChangePassword: false })).resolves.toBeTruthy();
  });

  it("refuses weak passwords and duplicate emails", async () => {
    await expectCode(createAdminAccount({ name: "A", email: "a@example.com", password: "short", mustChangePassword: false }), "VALIDATION");
    await makeAdmin();
    await expectCode(makeAdmin(), "EMAIL_TAKEN");
  });
});

describe("BBU student provisioning", () => {
  it("lets an admin create a verified BBU student with a one-time temporary password", async () => {
    const admin = await makeAdmin();
    const result = await provisionBbuStudent(admin.userId, studentInput);

    const user = await prisma.user.findUniqueOrThrow({ where: { id: result.userId }, include: { accounts: true } });
    expect(user.role).toBe("STUDENT");
    expect(user.studentType).toBe("BBU");
    expect(user.universityStudentId).toBe("BBU-0042"); // the official ID entered is stored as the University ID
    expect(user.systemStudentId).toMatch(/^EDU-BBU-\d{4}-\d{6}$/);
    expect(result.systemStudentId).toBe(user.systemStudentId);
    expect(user.studentCode).toBeNull();
    expect(user.bbuVerifiedAt).toBeInstanceOf(Date);
    expect(user.bbuVerifiedById).toBe(admin.userId);
    expect(user.mustChangePassword).toBe(true);
    expect(isBbuDiscountEligible(user)).toBe(true);

    // The temporary password works once, is long, and is stored only as a hash.
    expect(result.temporaryPassword.length).toBeGreaterThanOrEqual(16);
    const stored = user.accounts[0]?.password ?? "";
    expect(stored).not.toContain(result.temporaryPassword);
    const dump = JSON.stringify(await prisma.$queryRawUnsafe('SELECT * FROM "account"'));
    expect(dump).not.toContain(result.temporaryPassword);

    const signIn = await authPost("/sign-in/email", { email: "sophea@example.com", password: result.temporaryPassword });
    expect(signIn.status).toBe(200);
  });

  it("refuses to provision for non-admins and unknown actors, and creates nothing", async () => {
    const external = await makeExternal();
    await expectCode(provisionBbuStudent(external.id, studentInput), "FORBIDDEN");
    await expectCode(provisionBbuStudent("no-such-user", studentInput), "FORBIDDEN");

    // A provisioned BBU student is also not allowed to provision others.
    const admin = await makeAdmin();
    const bbu = await provisionBbuStudent(admin.userId, studentInput);
    await expectCode(provisionBbuStudent(bbu.userId, { ...studentInput, email: "other@example.com", bbuStudentId: "BBU-9" }), "FORBIDDEN");

    expect(await prisma.user.count({ where: { studentType: "BBU" } })).toBe(1);
  });

  it("rejects duplicate emails (any case, including existing external learners) and duplicate student IDs", async () => {
    const admin = await makeAdmin();
    await provisionBbuStudent(admin.userId, studentInput);

    await expectCode(provisionBbuStudent(admin.userId, { ...studentInput, email: "SOPHEA@example.com", bbuStudentId: "BBU-1" }), "EMAIL_TAKEN");
    await expectCode(provisionBbuStudent(admin.userId, { ...studentInput, email: "new@example.com" }), "STUDENT_ID_TAKEN");

    await makeExternal("taken@example.com");
    await expectCode(provisionBbuStudent(admin.userId, { name: "X", email: "taken@example.com", bbuStudentId: "BBU-2" }), "EMAIL_TAKEN");
  });

  it("assumes no BBU ID format by default, and enforces one only when the owner configures it", async () => {
    const admin = await makeAdmin();
    // Default: unusual-looking IDs are fine.
    await expect(provisionBbuStudent(admin.userId, { name: "A", email: "f1@example.com", bbuStudentId: "២០២៦-A/7 x" })).resolves.toBeTruthy();

    // Configured pattern: must match the whole ID.
    const opts = { studentIdPattern: "[0-9]{8}" };
    await expectCode(provisionBbuStudent(admin.userId, { name: "B", email: "f2@example.com", bbuStudentId: "BBU-1" }, opts), "INVALID_STUDENT_ID");
    expect(await prisma.user.findUnique({ where: { email: "f2@example.com" } })).toBeNull();
    await expect(provisionBbuStudent(admin.userId, { name: "C", email: "f3@example.com", bbuStudentId: "20260042" }, opts)).resolves.toBeTruthy();
  });

  it("validates input and generates a different temporary password every time", async () => {
    const admin = await makeAdmin();
    await expectCode(provisionBbuStudent(admin.userId, { ...studentInput, bbuStudentId: "bad\u0000id" }), "VALIDATION");
    await expectCode(provisionBbuStudent(admin.userId, { ...studentInput, email: "nope" }), "VALIDATION");

    const a = await provisionBbuStudent(admin.userId, { name: "A", email: "a1@example.com", bbuStudentId: "S-1" });
    const b = await provisionBbuStudent(admin.userId, { name: "B", email: "b1@example.com", bbuStudentId: "S-2" });
    expect(a.temporaryPassword).not.toBe(b.temporaryPassword);
  });

  it("does not leave a half-created user if something fails", async () => {
    const admin = await makeAdmin();
    await provisionBbuStudent(admin.userId, studentInput);
    await expectCode(provisionBbuStudent(admin.userId, { ...studentInput, email: "second@example.com" }), "STUDENT_ID_TAKEN");
    expect(await prisma.user.findUnique({ where: { email: "second@example.com" } })).toBeNull();
    expect(await prisma.account.count()).toBe(2); // admin + first student only
  });
});

describe("first-sign-in password change", () => {
  it("clears the forced-change flag, invalidates the temporary password, and keeps BBU verification", async () => {
    const admin = await makeAdmin();
    const { temporaryPassword, userId } = await provisionBbuStudent(admin.userId, studentInput);
    const signIn = await authPost("/sign-in/email", { email: "sophea@example.com", password: temporaryPassword });
    const headers = new Headers({ cookie: signIn.cookie, origin: "http://localhost:3000" });

    const newPassword = randomPassword();
    await changeOwnPassword({ requestHeaders: headers, userId, currentPassword: temporaryPassword, newPassword });

    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    expect(user.mustChangePassword).toBe(false);
    expect(user.studentType).toBe("BBU");
    expect(isBbuDiscountEligible(user)).toBe(true);

    expect((await authPost("/sign-in/email", { email: "sophea@example.com", password: temporaryPassword })).status).toBe(401);
    expect((await authPost("/sign-in/email", { email: "sophea@example.com", password: newPassword })).status).toBe(200);
  });

  it("refuses a wrong current password and leaves the flag set", async () => {
    const admin = await makeAdmin();
    const { temporaryPassword, userId } = await provisionBbuStudent(admin.userId, studentInput);
    const signIn = await authPost("/sign-in/email", { email: "sophea@example.com", password: temporaryPassword });
    const headers = new Headers({ cookie: signIn.cookie, origin: "http://localhost:3000" });

    await expectCode(
      changeOwnPassword({ requestHeaders: headers, userId, currentPassword: randomPassword(), newPassword: randomPassword() }),
      "WRONG_CURRENT_PASSWORD",
    );
    expect((await prisma.user.findUniqueOrThrow({ where: { id: userId } })).mustChangePassword).toBe(true);
  });
});
