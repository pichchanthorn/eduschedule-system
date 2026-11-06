import { describe, expect, it } from "vitest";
import { COURSE_CODE_MAX_LENGTH, TERM_NAME_MAX_LENGTH, termInputSchema } from "@/features/catalog/schemas";

const good = {
  code: "2027-T1",
  nameEn: "Term 1, 2027",
  nameKm: "ឆមាសទី ១ ឆ្នាំ ២០២៧",
  startDate: "2027-01-10",
  endDate: "2027-05-30",
  registrationOpensAt: "2026-12-01T08:00",
  registrationClosesAt: "2027-01-20T17:00",
};

function issuesOf(input: unknown): { path: string; message: string }[] {
  const result = termInputSchema.safeParse(input);
  if (result.success) return [];
  return result.error.issues.map((issue) => ({ path: String(issue.path[0]), message: issue.message }));
}

const messageFor = (input: unknown, field: string) => issuesOf(input).find((issue) => issue.path === field)?.message;

describe("termInputSchema: accepted input", () => {
  it("parses dates to 00:00 UTC and registration times to the UTC instant they name", () => {
    const result = termInputSchema.parse(good);
    expect(result.startDate.toISOString()).toBe("2027-01-10T00:00:00.000Z");
    expect(result.endDate.toISOString()).toBe("2027-05-30T00:00:00.000Z");
    // Cambodia is UTC+7: 08:00 there is 01:00 UTC, 17:00 there is 10:00 UTC.
    expect(result.registrationOpensAt.toISOString()).toBe("2026-12-01T01:00:00.000Z");
    expect(result.registrationClosesAt.toISOString()).toBe("2027-01-20T10:00:00.000Z");
  });

  it("keeps a registration time shortly after Cambodian midnight on the previous UTC day", () => {
    const result = termInputSchema.parse({ ...good, registrationOpensAt: "2026-12-01T00:30" });
    expect(result.registrationOpensAt.toISOString()).toBe("2026-11-30T17:30:00.000Z");
  });

  it("makes the Khmer name optional: blank, missing and null all become null", () => {
    for (const blank of ["", "   ", null, undefined]) {
      expect(termInputSchema.parse({ ...good, nameKm: blank }).nameKm).toBeNull();
    }
    const withoutKhmer: Record<string, unknown> = { ...good };
    delete withoutKhmer.nameKm;
    expect(termInputSchema.parse(withoutKhmer).nameKm).toBeNull();
  });

  it("trims text fields and the date strings", () => {
    const result = termInputSchema.parse({ ...good, code: "\t2027-T1\n", nameEn: "  Term  ", startDate: " 2027-01-10 ", registrationOpensAt: " 2026-12-01T08:00 " });
    expect(result.code).toBe("2027-T1");
    expect(result.nameEn).toBe("Term");
    expect(result.startDate.toISOString()).toBe("2027-01-10T00:00:00.000Z");
    expect(result.registrationOpensAt.toISOString()).toBe("2026-12-01T01:00:00.000Z");
  });

  it("strips fields a client should never set", () => {
    const result = termInputSchema.parse({ ...good, id: "hacker", createdAt: new Date(0), role: "ADMIN" });
    expect(result).not.toHaveProperty("id");
    expect(result).not.toHaveProperty("createdAt");
    expect(result).not.toHaveProperty("role");
  });

  it("accepts the smallest valid ranges: one day apart, one minute apart", () => {
    expect(
      termInputSchema.safeParse({
        ...good,
        startDate: "2027-03-01",
        endDate: "2027-03-02",
        registrationOpensAt: "2027-02-01T08:00",
        registrationClosesAt: "2027-02-01T08:01",
      }).success,
    ).toBe(true);
  });
});

describe("termInputSchema: registration window versus term dates", () => {
  it("allows registration to close before the term starts (the normal case)", () => {
    expect(termInputSchema.safeParse(good).success).toBe(true);
  });

  it("allows registration to open before and close after the term has started", () => {
    expect(termInputSchema.safeParse({ ...good, registrationOpensAt: "2026-12-01T08:00", registrationClosesAt: "2027-02-01T08:00" }).success).toBe(true);
  });

  it("allows registration to run entirely after the term has ended (no rule ties the two together)", () => {
    expect(termInputSchema.safeParse({ ...good, registrationOpensAt: "2027-08-01T08:00", registrationClosesAt: "2027-08-15T08:00" }).success).toBe(true);
  });
});

describe("termInputSchema: term dates", () => {
  it("rejects an end date equal to the start date", () => {
    expect(issuesOf({ ...good, startDate: "2027-03-01", endDate: "2027-03-01" })).toEqual([{ path: "endDate", message: "endDateAfterStart" }]);
  });

  it("rejects an end date before the start date", () => {
    expect(issuesOf({ ...good, startDate: "2027-06-01", endDate: "2027-05-30" })).toEqual([{ path: "endDate", message: "endDateAfterStart" }]);
  });

  it.each([
    ["30 February", "2027-02-30"],
    ["29 February in a non-leap year", "2027-02-29"],
    ["month 13", "2027-13-01"],
    ["a slash format", "2027/01/10"],
    ["a day-month-year format", "10-01-2027"],
    ["a date with a time", "2027-01-10T00:00"],
    ["empty text", ""],
    ["words", "next Monday"],
  ])("rejects a start date that is %s", (_label, startDate) => {
    expect(messageFor({ ...good, startDate }, "startDate")).toBe("invalidDate");
  });

  it("accepts 29 February in a leap year", () => {
    expect(termInputSchema.safeParse({ ...good, startDate: "2028-02-29", endDate: "2028-06-01" }).success).toBe(true);
  });

  it.each([["a number", 20270110], ["null", null], ["undefined", undefined], ["a Date object", new Date("2027-01-10")]])(
    "rejects an end date given as %s",
    (_label, endDate) => {
      expect(messageFor({ ...good, endDate }, "endDate")).toBe("invalidDate");
    },
  );
});

describe("termInputSchema: registration times", () => {
  it("rejects an opening time equal to the closing time", () => {
    expect(issuesOf({ ...good, registrationOpensAt: "2026-12-01T08:00", registrationClosesAt: "2026-12-01T08:00" })).toEqual([
      { path: "registrationClosesAt", message: "closeAfterOpen" },
    ]);
  });

  it("rejects a closing time before the opening time", () => {
    expect(issuesOf({ ...good, registrationOpensAt: "2027-01-20T17:00", registrationClosesAt: "2026-12-01T08:00" })).toEqual([
      { path: "registrationClosesAt", message: "closeAfterOpen" },
    ]);
  });

  it.each([
    ["seconds", "2026-12-01T08:00:30"],
    ["a space instead of T", "2026-12-01 08:00"],
    ["a UTC marker", "2026-12-01T08:00Z"],
    ["an explicit offset", "2026-12-01T08:00+07:00"],
    ["hour 24", "2026-12-01T24:00"],
    ["minute 60", "2026-12-01T08:60"],
    ["a date without a time", "2026-12-01"],
    ["30 February", "2027-02-30T08:00"],
    ["empty text", ""],
  ])("rejects an opening time with %s", (_label, registrationOpensAt) => {
    expect(messageFor({ ...good, registrationOpensAt }, "registrationOpensAt")).toBe("invalidDateTime");
  });

  it.each([["a number", 1_800_000_000_000], ["null", null], ["undefined", undefined]])(
    "rejects a closing time given as %s",
    (_label, registrationClosesAt) => {
      expect(messageFor({ ...good, registrationClosesAt }, "registrationClosesAt")).toBe("invalidDateTime");
    },
  );
});

describe("termInputSchema: reporting", () => {
  it("reports both ordering problems together, each on its own field", () => {
    expect(
      issuesOf({ ...good, startDate: "2027-06-01", endDate: "2027-05-30", registrationOpensAt: "2027-01-20T17:00", registrationClosesAt: "2026-12-01T08:00" }),
    ).toEqual([
      { path: "endDate", message: "endDateAfterStart" },
      { path: "registrationClosesAt", message: "closeAfterOpen" },
    ]);
  });

  it("reports an unreadable field as invalid, not as an ordering problem", () => {
    expect(issuesOf({ ...good, endDate: "2027-02-30" })).toEqual([{ path: "endDate", message: "invalidDate" }]);
  });

  it("lists every invalid field, each with a translatable message key (never Zod's English default text)", () => {
    expect(issuesOf({})).toEqual([
      { path: "code", message: "required" },
      { path: "nameEn", message: "required" },
      { path: "startDate", message: "invalidDate" },
      { path: "endDate", message: "invalidDate" },
      { path: "registrationOpensAt", message: "invalidDateTime" },
      { path: "registrationClosesAt", message: "invalidDateTime" },
    ]);
  });

  it("gives a non-string code or name the same message as a blank one", () => {
    expect(messageFor({ ...good, code: 2027 }, "code")).toBe("required");
    expect(messageFor({ ...good, nameEn: null }, "nameEn")).toBe("required");
  });
});

describe("termInputSchema: code and name", () => {
  it.each([["empty", ""], ["only spaces", "    "], ["only a tab", "\t"]])("rejects a code that is %s", (_label, code) => {
    expect(messageFor({ ...good, code }, "code")).toBe("required");
  });

  it("rejects an over-long code", () => {
    expect(messageFor({ ...good, code: "x".repeat(COURSE_CODE_MAX_LENGTH + 1) }, "code")).toBe("tooLong");
  });

  it.each([
    ["a tab inside", "2027\tT1"],
    ["a newline inside", "2027\nT1"],
    ["a zero-width space", "2027​T1"],
  ])("rejects a code with %s", (_label, code) => {
    expect(messageFor({ ...good, code }, "code")).toBe("invalidCode");
  });

  it("keeps inner spaces and mixed case: no code format is assumed", () => {
    expect(termInputSchema.parse({ ...good, code: "Fall 2027 a" }).code).toBe("Fall 2027 a");
  });

  it("requires the English name", () => {
    expect(messageFor({ ...good, nameEn: "" }, "nameEn")).toBe("required");
    expect(messageFor({ ...good, nameEn: "   " }, "nameEn")).toBe("required");
  });

  it("rejects over-long names", () => {
    expect(messageFor({ ...good, nameEn: "x".repeat(TERM_NAME_MAX_LENGTH + 1) }, "nameEn")).toBe("tooLong");
    expect(messageFor({ ...good, nameKm: "x".repeat(TERM_NAME_MAX_LENGTH + 1) }, "nameKm")).toBe("tooLong");
  });
});
