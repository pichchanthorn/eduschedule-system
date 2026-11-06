import { afterEach, describe, expect, it, vi } from "vitest";
import { SECTION_STATUSES, type SectionStatus } from "@/domain/catalog";
import {
  adminRegistrationTargetEligibility,
  cancelReasonFor,
  evaluateCancellation,
  evaluateRegistration,
  isCapacityChangeAllowed,
  isRegistrationOpen,
  isSectionFull,
  registrationWindowState,
  seatsRemaining,
  selfRegistrationEligibility,
  systemClock,
  type CancellationAttempt,
  type RegistrationAttempt,
  type RegistrationWindow,
} from "@/domain/registration";
import { cambodiaLocalToUtc } from "@/domain/timezone";

/** An instant written as Cambodia wall-clock text, the way an admin types it into the term form. */
function cambodia(text: string): Date {
  const instant = cambodiaLocalToUtc(text);
  if (!instant) throw new Error(`bad test time: ${text}`);
  return instant;
}

const MS = 1;
const plus = (date: Date, ms: number) => new Date(date.getTime() + ms);

// 08:00 on 1 Dec 2026 in Phnom Penh is 01:00 UTC; 17:00 on 20 Jan 2027 is 10:00 UTC.
const WINDOW: RegistrationWindow = {
  opensAt: cambodia("2026-12-01T08:00"),
  closesAt: cambodia("2027-01-20T17:00"),
};

afterEach(() => {
  vi.useRealTimers();
});

describe("registrationWindowState: the boundaries", () => {
  it("anchors the test window on the instants the term form would store", () => {
    expect(WINDOW.opensAt.toISOString()).toBe("2026-12-01T01:00:00.000Z");
    expect(WINDOW.closesAt.toISOString()).toBe("2027-01-20T10:00:00.000Z");
  });

  it("is NOT_OPEN_YET one millisecond before it opens", () => {
    expect(registrationWindowState(WINDOW, plus(WINDOW.opensAt, -MS))).toBe("NOT_OPEN_YET");
  });

  it("is OPEN at the exact opening instant (opens inclusive)", () => {
    expect(registrationWindowState(WINDOW, WINDOW.opensAt)).toBe("OPEN");
  });

  it("is OPEN one millisecond after it opens", () => {
    expect(registrationWindowState(WINDOW, plus(WINDOW.opensAt, MS))).toBe("OPEN");
  });

  it("is OPEN one millisecond before it closes", () => {
    expect(registrationWindowState(WINDOW, plus(WINDOW.closesAt, -MS))).toBe("OPEN");
  });

  it("is CLOSED at the exact closing instant (closes exclusive)", () => {
    expect(registrationWindowState(WINDOW, WINDOW.closesAt)).toBe("CLOSED");
  });

  it("is CLOSED one millisecond after it closes", () => {
    expect(registrationWindowState(WINDOW, plus(WINDOW.closesAt, MS))).toBe("CLOSED");
  });

  it("is OPEN in the middle of the window", () => {
    expect(registrationWindowState(WINDOW, cambodia("2026-12-25T12:00"))).toBe("OPEN");
  });

  it("stays NOT_OPEN_YET long before, and CLOSED long after", () => {
    expect(registrationWindowState(WINDOW, cambodia("2020-01-01T00:00"))).toBe("NOT_OPEN_YET");
    expect(registrationWindowState(WINDOW, cambodia("2040-01-01T00:00"))).toBe("CLOSED");
  });

  it("isRegistrationOpen is true only in the OPEN state", () => {
    expect(isRegistrationOpen(WINDOW, plus(WINDOW.opensAt, -MS))).toBe(false);
    expect(isRegistrationOpen(WINDOW, WINDOW.opensAt)).toBe(true);
    expect(isRegistrationOpen(WINDOW, plus(WINDOW.closesAt, -MS))).toBe(true);
    expect(isRegistrationOpen(WINDOW, WINDOW.closesAt)).toBe(false);
  });
});

describe("registrationWindowState: Cambodia time zone cases", () => {
  it("opens at Cambodian midnight, which is still the previous day in UTC", () => {
    // 00:00 on 1 Dec in Phnom Penh is 17:00 UTC on 30 Nov. A check that compared UTC calendar dates would be a day late.
    const window: RegistrationWindow = { opensAt: cambodia("2026-12-01T00:00"), closesAt: cambodia("2026-12-31T23:59") };
    expect(window.opensAt.toISOString()).toBe("2026-11-30T17:00:00.000Z");
    expect(registrationWindowState(window, new Date("2026-11-30T16:59:59.999Z"))).toBe("NOT_OPEN_YET"); // 23:59:59.999 on 30 Nov in Cambodia
    expect(registrationWindowState(window, new Date("2026-11-30T17:00:00.000Z"))).toBe("OPEN"); // midnight in Cambodia
    expect(registrationWindowState(window, new Date("2026-11-30T18:00:00.000Z"))).toBe("OPEN"); // still 30 Nov in UTC, 1 Dec in Cambodia
  });

  it("closes at Cambodian midnight, while the UTC date has not changed yet", () => {
    // 00:00 on 21 Jan in Phnom Penh is 17:00 UTC on 20 Jan.
    const window: RegistrationWindow = { opensAt: cambodia("2026-12-01T08:00"), closesAt: cambodia("2027-01-21T00:00") };
    expect(window.closesAt.toISOString()).toBe("2027-01-20T17:00:00.000Z");
    expect(registrationWindowState(window, new Date("2027-01-20T16:59:59.999Z"))).toBe("OPEN"); // 23:59:59.999 on 20 Jan in Cambodia
    expect(registrationWindowState(window, new Date("2027-01-20T17:00:00.000Z"))).toBe("CLOSED"); // midnight in Cambodia
    expect(registrationWindowState(window, new Date("2027-01-20T23:00:00.000Z"))).toBe("CLOSED"); // same UTC date as the "open" case
  });

  it("uses the 17:00 Cambodia closing time, not 17:00 UTC", () => {
    expect(registrationWindowState(WINDOW, new Date("2027-01-20T09:59:59.999Z"))).toBe("OPEN");
    expect(registrationWindowState(WINDOW, new Date("2027-01-20T10:00:00.000Z"))).toBe("CLOSED");
    // 17:00 UTC is already midnight in Cambodia: long closed.
    expect(registrationWindowState(WINDOW, new Date("2027-01-20T17:00:00.000Z"))).toBe("CLOSED");
  });

  it("gives the same answer for the same instant however it is written", () => {
    const moment = cambodia("2027-01-20T16:59");
    expect(registrationWindowState(WINDOW, moment)).toBe("OPEN");
    expect(registrationWindowState(WINDOW, new Date("2027-01-20T09:59:00.000Z"))).toBe("OPEN");
    expect(registrationWindowState(WINDOW, new Date("2027-01-20T16:59:00.000+07:00"))).toBe("OPEN");
    expect(registrationWindowState(WINDOW, new Date("2027-01-20T17:00:00.000+07:00"))).toBe("CLOSED");
  });
});

describe("registrationWindowState: bad data fails closed", () => {
  const invalid = new Date("not a date");

  it("is CLOSED when now is invalid", () => {
    expect(registrationWindowState(WINDOW, invalid)).toBe("CLOSED");
  });

  it("is CLOSED when the opening time is invalid", () => {
    expect(registrationWindowState({ opensAt: invalid, closesAt: WINDOW.closesAt }, cambodia("2026-12-25T12:00"))).toBe("CLOSED");
  });

  it("is CLOSED when the closing time is invalid", () => {
    expect(registrationWindowState({ opensAt: WINDOW.opensAt, closesAt: invalid }, cambodia("2026-12-25T12:00"))).toBe("CLOSED");
  });

  it("is never OPEN when the window is empty (opens equals closes)", () => {
    const empty: RegistrationWindow = { opensAt: WINDOW.opensAt, closesAt: WINDOW.opensAt };
    expect(registrationWindowState(empty, plus(WINDOW.opensAt, -MS))).toBe("NOT_OPEN_YET");
    expect(registrationWindowState(empty, WINDOW.opensAt)).toBe("CLOSED");
  });

  it("is never OPEN when the window is reversed (the database forbids it, but the rule must not open)", () => {
    const reversed: RegistrationWindow = { opensAt: WINDOW.closesAt, closesAt: WINDOW.opensAt };
    for (const moment of [plus(WINDOW.opensAt, -MS), WINDOW.opensAt, cambodia("2026-12-25T12:00"), WINDOW.closesAt, plus(WINDOW.closesAt, MS)]) {
      expect(registrationWindowState(reversed, moment)).not.toBe("OPEN");
    }
  });
});

describe("clock and determinism", () => {
  it("systemClock returns the current time as a Date", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-25T05:00:00.000Z"));
    expect(systemClock().toISOString()).toBe("2026-12-25T05:00:00.000Z");
  });

  it("the window rule ignores the system clock: only the `now` it is given matters", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2040-01-01T00:00:00.000Z")); // far after the window closes
    expect(registrationWindowState(WINDOW, cambodia("2026-12-25T12:00"))).toBe("OPEN");
    vi.setSystemTime(new Date("2020-01-01T00:00:00.000Z")); // long before it opens
    expect(registrationWindowState(WINDOW, cambodia("2026-12-25T12:00"))).toBe("OPEN");
  });

  it("does not change its inputs", () => {
    const window: RegistrationWindow = { opensAt: new Date(WINDOW.opensAt), closesAt: new Date(WINDOW.closesAt) };
    const now = cambodia("2026-12-25T12:00");
    registrationWindowState(window, now);
    evaluateCancellation({ by: "STUDENT", status: "ACTIVE", closesAt: window.closesAt, now });
    expect(window.opensAt.getTime()).toBe(WINDOW.opensAt.getTime());
    expect(window.closesAt.getTime()).toBe(WINDOW.closesAt.getTime());
    expect(now.getTime()).toBe(cambodia("2026-12-25T12:00").getTime());
  });

  it("returns the same answer when called repeatedly", () => {
    const now = cambodia("2026-12-25T12:00");
    const answers = new Set(Array.from({ length: 5 }, () => registrationWindowState(WINDOW, now)));
    expect(answers).toEqual(new Set(["OPEN"]));
  });
});

describe("selfRegistrationEligibility", () => {
  it("accepts a student who has replaced any temporary password", () => {
    expect(selfRegistrationEligibility({ role: "STUDENT", mustChangePassword: false })).toEqual({ eligible: true });
  });

  it("refuses an administrator, whatever their password state", () => {
    expect(selfRegistrationEligibility({ role: "ADMIN", mustChangePassword: false })).toEqual({
      eligible: false,
      reason: "NOT_A_STUDENT",
    });
    expect(selfRegistrationEligibility({ role: "ADMIN", mustChangePassword: true })).toEqual({
      eligible: false,
      reason: "NOT_A_STUDENT",
    });
  });

  it("refuses a student who still has a temporary password", () => {
    expect(selfRegistrationEligibility({ role: "STUDENT", mustChangePassword: true })).toEqual({
      eligible: false,
      reason: "PASSWORD_CHANGE_REQUIRED",
    });
  });

  it("treats BBU and external students the same", () => {
    const bbu = { role: "STUDENT", studentType: "BBU", mustChangePassword: false } as const;
    const external = { role: "STUDENT", studentType: "EXTERNAL", mustChangePassword: false } as const;
    expect(selfRegistrationEligibility(bbu)).toEqual({ eligible: true });
    expect(selfRegistrationEligibility(external)).toEqual({ eligible: true });
    expect(selfRegistrationEligibility({ ...bbu, mustChangePassword: true })).toEqual(
      selfRegistrationEligibility({ ...external, mustChangePassword: true }),
    );
  });

  it("takes no email-verification input: an unverified external learner is eligible (decision Q8)", () => {
    // The facts type has no email field at all. An external learner as sign-up creates them is eligible.
    expect(selfRegistrationEligibility({ role: "STUDENT", studentType: "EXTERNAL", mustChangePassword: false })).toEqual({
      eligible: true,
    });
  });
});

describe("adminRegistrationTargetEligibility", () => {
  it("accepts any student", () => {
    expect(adminRegistrationTargetEligibility({ role: "STUDENT" })).toEqual({ eligible: true });
  });

  it("accepts a freshly provisioned student who has not signed in yet (the temporary-password state is not consulted)", () => {
    const provisioned = { role: "STUDENT", studentType: "BBU", mustChangePassword: true } as const;
    expect(adminRegistrationTargetEligibility(provisioned)).toEqual({ eligible: true });
    // The same account cannot register itself.
    expect(selfRegistrationEligibility(provisioned)).toEqual({ eligible: false, reason: "PASSWORD_CHANGE_REQUIRED" });
  });

  it("refuses an administrator as the person being registered", () => {
    expect(adminRegistrationTargetEligibility({ role: "ADMIN" })).toEqual({ eligible: false, reason: "NOT_A_STUDENT" });
  });
});

describe("evaluateRegistration", () => {
  const OPEN_NOW = cambodia("2026-12-25T12:00");

  function attempt(overrides: Partial<RegistrationAttempt> = {}): RegistrationAttempt {
    return {
      by: "STUDENT",
      sectionStatus: "PUBLISHED",
      window: WINDOW,
      now: OPEN_NOW,
      capacity: 30,
      activeInSection: 10,
      studentActiveInSection: false,
      studentActiveInCourseTerm: false,
      ...overrides,
    };
  }

  it("allows a student to register in a published section, inside the window, with a free seat", () => {
    expect(evaluateRegistration(attempt())).toEqual({ allowed: true });
  });

  describe("section status", () => {
    const expected: Record<SectionStatus, boolean> = { DRAFT: false, PUBLISHED: true, CANCELLED: false };
    for (const status of SECTION_STATUSES) {
      it(`${status} section: ${expected[status] ? "allowed" : "SECTION_NOT_OPEN"} for a student`, () => {
        const result = evaluateRegistration(attempt({ sectionStatus: status }));
        expect(result).toEqual(expected[status] ? { allowed: true } : { allowed: false, refusal: "SECTION_NOT_OPEN" });
      });
      it(`${status} section: ${expected[status] ? "allowed" : "SECTION_NOT_OPEN"} for an administrator`, () => {
        const result = evaluateRegistration(attempt({ by: "ADMIN", sectionStatus: status }));
        expect(result).toEqual(expected[status] ? { allowed: true } : { allowed: false, refusal: "SECTION_NOT_OPEN" });
      });
    }
  });

  describe("registration window", () => {
    it("refuses a student before the window opens", () => {
      expect(evaluateRegistration(attempt({ now: plus(WINDOW.opensAt, -MS) }))).toEqual({
        allowed: false,
        refusal: "REGISTRATION_NOT_OPEN_YET",
      });
    });

    it("allows a student at the exact opening instant", () => {
      expect(evaluateRegistration(attempt({ now: WINDOW.opensAt }))).toEqual({ allowed: true });
    });

    it("allows a student one millisecond before the window closes", () => {
      expect(evaluateRegistration(attempt({ now: plus(WINDOW.closesAt, -MS) }))).toEqual({ allowed: true });
    });

    it("refuses a student at the exact closing instant", () => {
      expect(evaluateRegistration(attempt({ now: WINDOW.closesAt }))).toEqual({
        allowed: false,
        refusal: "REGISTRATION_CLOSED",
      });
    });

    it("refuses a student when the window data is invalid", () => {
      expect(evaluateRegistration(attempt({ now: new Date("nope") }))).toEqual({ allowed: false, refusal: "REGISTRATION_CLOSED" });
    });

    it("lets an administrator register before the window opens, after it closes, and long after", () => {
      for (const now of [plus(WINDOW.opensAt, -MS), WINDOW.closesAt, cambodia("2040-01-01T00:00")]) {
        expect(evaluateRegistration(attempt({ by: "ADMIN", now }))).toEqual({ allowed: true });
      }
    });
  });

  describe("duplicates", () => {
    it("refuses a second registration in the same section (ALREADY_REGISTERED)", () => {
      expect(evaluateRegistration(attempt({ studentActiveInSection: true }))).toEqual({
        allowed: false,
        refusal: "ALREADY_REGISTERED",
      });
    });

    it("refuses another section of the same course in the same term (SAME_COURSE_REGISTERED)", () => {
      expect(evaluateRegistration(attempt({ studentActiveInCourseTerm: true }))).toEqual({
        allowed: false,
        refusal: "SAME_COURSE_REGISTERED",
      });
    });

    it("reports the more specific ALREADY_REGISTERED when both duplicate flags are true", () => {
      expect(evaluateRegistration(attempt({ studentActiveInSection: true, studentActiveInCourseTerm: true }))).toEqual({
        allowed: false,
        refusal: "ALREADY_REGISTERED",
      });
    });

    it("applies both duplicate rules to an administrator too (decision Q7)", () => {
      expect(evaluateRegistration(attempt({ by: "ADMIN", studentActiveInSection: true }))).toEqual({
        allowed: false,
        refusal: "ALREADY_REGISTERED",
      });
      expect(evaluateRegistration(attempt({ by: "ADMIN", studentActiveInCourseTerm: true }))).toEqual({
        allowed: false,
        refusal: "SAME_COURSE_REGISTERED",
      });
    });
  });

  describe("capacity", () => {
    it("allows the last free seat", () => {
      expect(evaluateRegistration(attempt({ capacity: 30, activeInSection: 29 }))).toEqual({ allowed: true });
    });

    it("refuses when the section is exactly full", () => {
      expect(evaluateRegistration(attempt({ capacity: 30, activeInSection: 30 }))).toEqual({
        allowed: false,
        refusal: "SECTION_FULL",
      });
    });

    it("refuses when the section is somehow over capacity", () => {
      expect(evaluateRegistration(attempt({ capacity: 30, activeInSection: 31 }))).toEqual({
        allowed: false,
        refusal: "SECTION_FULL",
      });
    });

    it("never lets an administrator exceed capacity, even outside the window (decision Q7)", () => {
      expect(evaluateRegistration(attempt({ by: "ADMIN", now: cambodia("2040-01-01T00:00"), capacity: 5, activeInSection: 5 }))).toEqual({
        allowed: false,
        refusal: "SECTION_FULL",
      });
    });

    it("refuses on bad counts instead of inventing a seat", () => {
      expect(evaluateRegistration(attempt({ capacity: 30, activeInSection: Number.NaN }))).toEqual({
        allowed: false,
        refusal: "SECTION_FULL",
      });
      expect(evaluateRegistration(attempt({ capacity: 30.5, activeInSection: 0 }))).toEqual({
        allowed: false,
        refusal: "SECTION_FULL",
      });
    });
  });

  describe("order of the checks: the first failing rule is the one reported", () => {
    it("reports an unpublished section before anything else", () => {
      expect(
        evaluateRegistration(
          attempt({ sectionStatus: "CANCELLED", now: WINDOW.closesAt, studentActiveInSection: true, capacity: 1, activeInSection: 1 }),
        ),
      ).toEqual({ allowed: false, refusal: "SECTION_NOT_OPEN" });
    });

    it("reports the window before duplicates and capacity, for a student", () => {
      expect(
        evaluateRegistration(attempt({ now: WINDOW.closesAt, studentActiveInSection: true, capacity: 1, activeInSection: 1 })),
      ).toEqual({ allowed: false, refusal: "REGISTRATION_CLOSED" });
    });

    it("reports a duplicate before 'full'", () => {
      expect(evaluateRegistration(attempt({ studentActiveInSection: true, capacity: 1, activeInSection: 1 }))).toEqual({
        allowed: false,
        refusal: "ALREADY_REGISTERED",
      });
      expect(evaluateRegistration(attempt({ studentActiveInCourseTerm: true, capacity: 1, activeInSection: 1 }))).toEqual({
        allowed: false,
        refusal: "SAME_COURSE_REGISTERED",
      });
    });
  });
});

describe("evaluateCancellation", () => {
  const NOW = cambodia("2026-12-25T12:00");

  function cancellation(overrides: Partial<CancellationAttempt> = {}): CancellationAttempt {
    return { by: "STUDENT", status: "ACTIVE", closesAt: WINDOW.closesAt, now: NOW, ...overrides };
  }

  it("lets a student cancel an active registration while the window is open", () => {
    expect(evaluateCancellation(cancellation())).toEqual({ allowed: true });
  });

  it("lets a student cancel one millisecond before the window closes", () => {
    expect(evaluateCancellation(cancellation({ now: plus(WINDOW.closesAt, -MS) }))).toEqual({ allowed: true });
  });

  it("refuses a student at the exact closing instant (closes exclusive, as for registering)", () => {
    expect(evaluateCancellation(cancellation({ now: WINDOW.closesAt }))).toEqual({
      allowed: false,
      refusal: "CANCELLATION_CLOSED",
    });
  });

  it("refuses a student long after the window closed", () => {
    expect(evaluateCancellation(cancellation({ now: cambodia("2040-01-01T00:00") }))).toEqual({
      allowed: false,
      refusal: "CANCELLATION_CLOSED",
    });
  });

  it("lets a student cancel BEFORE the window opens (an administrator may have registered them early)", () => {
    expect(evaluateCancellation(cancellation({ now: plus(WINDOW.opensAt, -MS) }))).toEqual({ allowed: true });
    expect(evaluateCancellation(cancellation({ now: cambodia("2020-01-01T00:00") }))).toEqual({ allowed: true });
  });

  it("follows Cambodia time at the closing boundary", () => {
    const closesAtMidnight = cambodia("2027-01-21T00:00"); // 17:00 UTC on 20 Jan
    expect(evaluateCancellation(cancellation({ closesAt: closesAtMidnight, now: new Date("2027-01-20T16:59:59.999Z") }))).toEqual({
      allowed: true,
    });
    expect(evaluateCancellation(cancellation({ closesAt: closesAtMidnight, now: new Date("2027-01-20T17:00:00.000Z") }))).toEqual({
      allowed: false,
      refusal: "CANCELLATION_CLOSED",
    });
  });

  it("lets an administrator cancel at any time: before, during and after the window", () => {
    for (const now of [cambodia("2020-01-01T00:00"), NOW, WINDOW.closesAt, cambodia("2040-01-01T00:00")]) {
      expect(evaluateCancellation(cancellation({ by: "ADMIN", now }))).toEqual({ allowed: true });
    }
  });

  it("refuses to cancel a registration that is already cancelled, for a student and for an administrator", () => {
    expect(evaluateCancellation(cancellation({ status: "CANCELLED" }))).toEqual({
      allowed: false,
      refusal: "REGISTRATION_NOT_ACTIVE",
    });
    expect(evaluateCancellation(cancellation({ by: "ADMIN", status: "CANCELLED" }))).toEqual({
      allowed: false,
      refusal: "REGISTRATION_NOT_ACTIVE",
    });
  });

  it("reports 'not active' before 'closed' for a cancelled registration after the window", () => {
    expect(evaluateCancellation(cancellation({ status: "CANCELLED", now: cambodia("2040-01-01T00:00") }))).toEqual({
      allowed: false,
      refusal: "REGISTRATION_NOT_ACTIVE",
    });
  });

  it("refuses a student when a date is invalid, and still lets an administrator cancel", () => {
    expect(evaluateCancellation(cancellation({ now: new Date("nope") }))).toEqual({ allowed: false, refusal: "CANCELLATION_CLOSED" });
    expect(evaluateCancellation(cancellation({ closesAt: new Date("nope") }))).toEqual({
      allowed: false,
      refusal: "CANCELLATION_CLOSED",
    });
    expect(evaluateCancellation(cancellation({ by: "ADMIN", now: new Date("nope") }))).toEqual({ allowed: true });
  });
});

describe("cancelReasonFor", () => {
  it("records STUDENT for a student and ADMIN for an administrator", () => {
    expect(cancelReasonFor("STUDENT")).toBe("STUDENT");
    expect(cancelReasonFor("ADMIN")).toBe("ADMIN");
  });
});

describe("seatsRemaining / isSectionFull", () => {
  it.each([
    [30, 0, 30],
    [30, 10, 20],
    [30, 29, 1],
    [30, 30, 0],
    [1, 0, 1],
    [1, 1, 0],
  ])("capacity %i with %i active leaves %i seats", (capacity, active, left) => {
    expect(seatsRemaining(capacity, active)).toBe(left);
    expect(isSectionFull(capacity, active)).toBe(left === 0);
  });

  it("never goes below zero when a section is over capacity", () => {
    expect(seatsRemaining(30, 31)).toBe(0);
    expect(seatsRemaining(5, 500)).toBe(0);
    expect(isSectionFull(30, 31)).toBe(true);
  });

  it.each([
    ["a fractional capacity", 30.5, 10],
    ["a fractional count", 30, 10.5],
    ["a negative capacity", -1, 0],
    ["a negative count", 30, -1],
    ["NaN capacity", Number.NaN, 0],
    ["NaN count", 30, Number.NaN],
    ["infinite capacity", Number.POSITIVE_INFINITY, 0],
    ["infinite count", 30, Number.POSITIVE_INFINITY],
  ])("fails closed with %s: no seats", (_label, capacity, active) => {
    expect(seatsRemaining(capacity, active)).toBe(0);
    expect(isSectionFull(capacity, active)).toBe(true);
  });
});

describe("isCapacityChangeAllowed (decision Q5)", () => {
  it("allows raising capacity", () => {
    expect(isCapacityChangeAllowed(40, 30)).toBe(true);
  });

  it("allows lowering capacity to exactly the number of active registrations", () => {
    expect(isCapacityChangeAllowed(30, 30)).toBe(true);
  });

  it("refuses lowering capacity below the number of active registrations", () => {
    expect(isCapacityChangeAllowed(29, 30)).toBe(false);
    expect(isCapacityChangeAllowed(1, 30)).toBe(false);
  });

  it("allows any valid capacity when nobody is registered", () => {
    expect(isCapacityChangeAllowed(1, 0)).toBe(true);
    expect(isCapacityChangeAllowed(500, 0)).toBe(true);
  });

  it("refuses a capacity below 1, even with no registrations", () => {
    expect(isCapacityChangeAllowed(0, 0)).toBe(false);
    expect(isCapacityChangeAllowed(-5, 0)).toBe(false);
  });

  it("refuses values that are not whole numbers", () => {
    expect(isCapacityChangeAllowed(10.5, 0)).toBe(false);
    expect(isCapacityChangeAllowed(Number.NaN, 0)).toBe(false);
    expect(isCapacityChangeAllowed(10, Number.NaN)).toBe(false);
    expect(isCapacityChangeAllowed(10, -1)).toBe(false);
  });
});
