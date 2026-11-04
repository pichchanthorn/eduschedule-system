import { describe, expect, it } from "vitest";
import { generateTemporaryPassword, TEMP_PASSWORD_LENGTH } from "@/features/auth/password";

describe("generateTemporaryPassword", () => {
  it("has the default length and mixes character classes", () => {
    for (let i = 0; i < 100; i++) {
      const p = generateTemporaryPassword();
      expect(p).toHaveLength(TEMP_PASSWORD_LENGTH);
      expect(p).toMatch(/[a-z]/);
      expect(p).toMatch(/[A-Z]/);
      expect(p).toMatch(/[0-9]/);
      expect(p).toMatch(/[-_.!#]/);
    }
  });

  it("avoids look-alike characters", () => {
    for (let i = 0; i < 200; i++) {
      expect(generateTemporaryPassword()).not.toMatch(/[0OIl1]/);
    }
  });

  it("is not repeated across many calls", () => {
    const seen = new Set(Array.from({ length: 500 }, () => generateTemporaryPassword()));
    expect(seen.size).toBe(500);
  });

  it("rejects dangerously short lengths", () => {
    expect(() => generateTemporaryPassword(8)).toThrow();
  });
});
