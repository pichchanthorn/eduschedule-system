import { describe, expect, it } from "vitest";
import {
  changePasswordSchema,
  externalSignUpSchema,
  MIN_PASSWORD_LENGTH,
  provisionBbuStudentSchema,
  signInSchema,
} from "@/features/auth/schemas";

const good = { name: "Sok Dara", email: "Sok.Dara@Example.com ", password: "a-long-enough-pass", confirmPassword: "a-long-enough-pass" };

describe("externalSignUpSchema", () => {
  it("accepts valid input and normalizes the email", () => {
    const r = externalSignUpSchema.safeParse(good);
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.email).toBe("sok.dara@example.com");
  });

  it("does not let account-type fields through (they are stripped)", () => {
    const r = externalSignUpSchema.safeParse({ ...good, role: "ADMIN", studentType: "BBU", bbuVerifiedAt: new Date() });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data).not.toHaveProperty("role");
      expect(r.data).not.toHaveProperty("studentType");
      expect(r.data).not.toHaveProperty("bbuVerifiedAt");
    }
  });

  it("rejects short passwords, mismatches, bad emails and blank names", () => {
    const short = "x".repeat(MIN_PASSWORD_LENGTH - 1);
    expect(externalSignUpSchema.safeParse({ ...good, password: short, confirmPassword: short }).success).toBe(false);
    expect(externalSignUpSchema.safeParse({ ...good, confirmPassword: "different-password!" }).success).toBe(false);
    expect(externalSignUpSchema.safeParse({ ...good, email: "not-an-email" }).success).toBe(false);
    expect(externalSignUpSchema.safeParse({ ...good, name: "   " }).success).toBe(false);
  });
});

describe("password policy (owner decision D3)", () => {
  it("requires at least 12 characters: 11 fails, 12 passes", () => {
    expect(MIN_PASSWORD_LENGTH).toBe(12);
    const mk = (n: number) => ({ ...good, password: "p".repeat(n), confirmPassword: "p".repeat(n) });
    expect(externalSignUpSchema.safeParse(mk(11)).success).toBe(false);
    expect(externalSignUpSchema.safeParse(mk(12)).success).toBe(true);
  });
});

describe("signInSchema", () => {
  it("requires both fields", () => {
    expect(signInSchema.safeParse({ email: "a@b.co", password: "" }).success).toBe(false);
    expect(signInSchema.safeParse({ email: "", password: "x" }).success).toBe(false);
    expect(signInSchema.safeParse({ email: "a@b.co", password: "x" }).success).toBe(true);
  });
});

describe("changePasswordSchema", () => {
  it("requires a different, long-enough, matching new password", () => {
    const base = { currentPassword: "old-password-123", newPassword: "brand-new-password", confirmPassword: "brand-new-password" };
    expect(changePasswordSchema.safeParse(base).success).toBe(true);
    expect(changePasswordSchema.safeParse({ ...base, confirmPassword: "nope-nope-nope" }).success).toBe(false);
    expect(changePasswordSchema.safeParse({ ...base, newPassword: "short", confirmPassword: "short" }).success).toBe(false);
    expect(
      changePasswordSchema.safeParse({ ...base, newPassword: base.currentPassword, confirmPassword: base.currentPassword }).success,
    ).toBe(false);
  });
});

describe("provisionBbuStudentSchema", () => {
  const ok = { name: "Chan Sophea", email: "Sophea@Example.com", bbuStudentId: "BBU-2026/0042" };
  it("accepts valid input", () => {
    const r = provisionBbuStudentSchema.safeParse(ok);
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.email).toBe("sophea@example.com");
  });
  it("rejects a blank student ID (format rules live in student-id.test.ts)", () => {
    expect(provisionBbuStudentSchema.safeParse({ ...ok, bbuStudentId: "  " }).success).toBe(false);
  });
});
