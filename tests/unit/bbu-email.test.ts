import { describe, expect, it, vi } from "vitest";
import { isBbuDiscountEligible } from "@/domain/account";
import { isSchoolEmail, parseEmailDomains, readCode } from "@/domain/bbu-email";
import { parseEnv } from "@/lib/env";
import { schoolEmailCode } from "@/server/email/templates";

vi.mock("server-only", () => ({}));

describe("BBU_EMAIL_DOMAINS", () => {
  const base = { NODE_ENV: "test", DATABASE_URL: "postgresql://localhost:5432/unused", BETTER_AUTH_SECRET: "x".repeat(32), BETTER_AUTH_URL: "http://localhost:3000" };

  it("is the Phnom Penh students' domain when unset or blank", () => {
    expect(parseEnv(base).BBU_EMAIL_DOMAINS).toEqual(["pp.bbu.edu.kh"]);
    expect(parseEnv({ ...base, BBU_EMAIL_DOMAINS: " " }).BBU_EMAIL_DOMAINS).toEqual(["pp.bbu.edu.kh"]);
  });

  it("never turns the feature on by itself: only BBU_EMAIL_VERIFICATION=on does, and any other word is an error", () => {
    expect(parseEnv(base).BBU_EMAIL_VERIFICATION).toBe("off");
    expect(parseEnv({ ...base, BBU_EMAIL_VERIFICATION: " ", BBU_EMAIL_DOMAINS: "school.example" }).BBU_EMAIL_VERIFICATION).toBe("off");
    expect(parseEnv({ ...base, BBU_EMAIL_VERIFICATION: " ON " }).BBU_EMAIL_VERIFICATION).toBe("on");
    for (const word of ["true", "1", "yes", "onn"]) {
      expect(() => parseEnv({ ...base, BBU_EMAIL_VERIFICATION: word }), word).toThrow('BBU_EMAIL_VERIFICATION must be "on" or "off"');
    }
  });

  it("reads a list, in any case, with or without @, and drops repeats", () => {
    expect(parseEnv({ ...base, BBU_EMAIL_DOMAINS: "School.example, @student.school.example,school.example" }).BBU_EMAIL_DOMAINS).toEqual(["school.example", "student.school.example"]);
  });

  it("refuses a list with no domain in it", () => {
    expect(() => parseEnv({ ...base, BBU_EMAIL_DOMAINS: " , " })).toThrow("BBU_EMAIL_DOMAINS must be a list of domains");
  });

  it.each(["on", "*.school.example", "me@school.example", "school..example", "https://school.example"])("refuses %j", (value) => {
    expect(parseEmailDomains(value)).toBeNull();
    expect(() => parseEnv({ ...base, BBU_EMAIL_DOMAINS: value })).toThrow("BBU_EMAIL_DOMAINS must be a list of domains");
  });
});

describe("isSchoolEmail", () => {
  const domains = ["school.example"];
  it("accepts only an address at exactly a listed domain", () => {
    expect(isSchoolEmail("dara@school.example", domains)).toBe(true);
    for (const other of ["dara@gmail.example", "dara@mail.school.example", "dara@school.example.evil.example", "dara@evilschool.example", "@school.example", "school.example"]) {
      expect(isSchoolEmail(other, domains), other).toBe(false);
    }
  });

  it("treats each part of the university's domain as its own: only the listed one counts", () => {
    const listed = parseEmailDomains("pp.bbu.edu.kh")!;
    expect(isSchoolEmail("student@pp.bbu.edu.kh", listed)).toBe(true);
    for (const other of ["a@bbu.edu.kh", "a@sr.bbu.edu.kh", "a@x.pp.bbu.edu.kh", "a@xpp.bbu.edu.kh", "a@pp.bbu.edu.kh.example"]) {
      expect(isSchoolEmail(other, listed), other).toBe(false);
    }
  });

  it("refuses + addresses, so one mailbox is one address", () => {
    expect(isSchoolEmail("dara+2@school.example", domains)).toBe(false);
  });
});

describe("readCode", () => {
  it("reads six digits, also with spaces or in Khmer digits", () => {
    expect(readCode("012345")).toBe("012345");
    expect(readCode(" 012 345 ")).toBe("012345");
    expect(readCode("០១២៣៤៥")).toBe("012345");
  });
  it.each(["", "12345", "1234567", "12345a", 123456, null, "1".repeat(100)])("refuses %j", (value) => expect(readCode(value)).toBeNull());
});

describe("discount eligibility by school email", () => {
  const at = new Date("2026-12-22T03:00:00Z");
  it("counts for a student only, and only with a real date", () => {
    const external = { role: "STUDENT", studentType: "EXTERNAL", bbuVerifiedAt: null } as const;
    expect(isBbuDiscountEligible({ ...external, bbuEmailVerifiedAt: at })).toBe(true);
    expect(isBbuDiscountEligible({ ...external, bbuEmailVerifiedAt: null })).toBe(false);
    expect(isBbuDiscountEligible({ ...external, bbuEmailVerifiedAt: new Date("nope") })).toBe(false);
    expect(isBbuDiscountEligible({ role: "INSTRUCTOR", studentType: null, bbuVerifiedAt: null, bbuEmailVerifiedAt: at })).toBe(false);
  });
});

describe("the code email", () => {
  it("has the code, how long it works and the contact, in both languages; the code is not in the subject", () => {
    const email = schoolEmailCode({ code: "012345", minutes: 10 }, { supportContact: "Office <1>" });
    expect(email.text.match(/012345/g)).toHaveLength(2);
    expect(email.text).toContain("10 minutes");
    expect(email.text).toContain("10 នាទី");
    expect(email.subject).not.toContain("012345");
    expect(email.html).toContain("Office &lt;1&gt;");
  });
});
