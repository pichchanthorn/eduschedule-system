import { describe, expect, it } from "vitest";
import { getAccountKind, isBbuDiscountEligible, type AccountFacts } from "@/domain/account";

const verifiedAt = new Date("2026-11-04T03:00:00Z");

describe("isBbuDiscountEligible", () => {
  it("is true only for a BBU student verified by an admin", () => {
    expect(isBbuDiscountEligible({ role: "STUDENT", studentType: "BBU", bbuVerifiedAt: verifiedAt })).toBe(true);
  });

  it("is false for a BBU-typed account that was never verified", () => {
    expect(isBbuDiscountEligible({ role: "STUDENT", studentType: "BBU", bbuVerifiedAt: null })).toBe(false);
  });

  it("is false for external learners, even if verification data were somehow present", () => {
    expect(isBbuDiscountEligible({ role: "STUDENT", studentType: "EXTERNAL", bbuVerifiedAt: null })).toBe(false);
    expect(isBbuDiscountEligible({ role: "STUDENT", studentType: "EXTERNAL", bbuVerifiedAt: verifiedAt })).toBe(false);
  });

  it("is false for admins", () => {
    expect(isBbuDiscountEligible({ role: "ADMIN", studentType: null, bbuVerifiedAt: null })).toBe(false);
    expect(isBbuDiscountEligible({ role: "ADMIN", studentType: "BBU", bbuVerifiedAt: verifiedAt })).toBe(false);
  });

  it("is false for an invalid verification date", () => {
    expect(isBbuDiscountEligible({ role: "STUDENT", studentType: "BBU", bbuVerifiedAt: new Date("nope") })).toBe(false);
  });

  it("never looks at the email address: a BBU-looking email changes nothing", () => {
    const external = {
      role: "STUDENT",
      studentType: "EXTERNAL",
      bbuVerifiedAt: null,
      email: "someone@bbu.edu.kh",
    } as AccountFacts & { email: string };
    expect(isBbuDiscountEligible(external)).toBe(false);

    const verified = { role: "STUDENT", studentType: "BBU", bbuVerifiedAt: verifiedAt, email: "x@gmail.com" } as AccountFacts & {
      email: string;
    };
    expect(isBbuDiscountEligible(verified)).toBe(true);
  });
});

describe("getAccountKind", () => {
  it("classifies accounts", () => {
    expect(getAccountKind({ role: "ADMIN", studentType: null })).toBe("ADMIN");
    expect(getAccountKind({ role: "INSTRUCTOR", studentType: null })).toBe("INSTRUCTOR");
    expect(getAccountKind({ role: "STUDENT", studentType: "BBU" })).toBe("BBU_STUDENT");
    expect(getAccountKind({ role: "STUDENT", studentType: "EXTERNAL" })).toBe("EXTERNAL_LEARNER");
  });
});
