import { describe, expect, it } from "vitest";
import { COURSE_CODE_MAX_LENGTH, MAX_INT32, sectionInputSchema } from "@/features/catalog/schemas";

const good = { courseId: "course-1", termId: "term-1", sectionCode: "A", capacity: 30 };

function issuesOf(input: unknown): { path: string; message: string }[] {
  const result = sectionInputSchema.safeParse(input);
  if (result.success) return [];
  return result.error.issues.map((issue) => ({ path: String(issue.path[0]), message: issue.message }));
}

const messageFor = (input: unknown, field: string) => issuesOf(input).find((issue) => issue.path === field)?.message;

describe("sectionInputSchema: accepted input", () => {
  it("accepts a complete section (no instructor and no meetings: a section with no fixed time)", () => {
    expect(sectionInputSchema.parse(good)).toEqual({ ...good, instructorId: null, instructorName: null, meetings: [] });
  });

  it("trims the ids and the section code", () => {
    expect(sectionInputSchema.parse({ ...good, courseId: " c ", termId: " t ", sectionCode: "\t A \n" })).toEqual({
      courseId: "c",
      termId: "t",
      sectionCode: "A",
      capacity: 30,
      instructorId: null, instructorName: null,
      meetings: [],
    });
  });

  it("keeps inner spaces and mixed case in the section code: no code format is assumed", () => {
    expect(sectionInputSchema.parse({ ...good, sectionCode: "Group a 1" }).sectionCode).toBe("Group a 1");
  });

  it("accepts the boundaries: capacity 1 and the largest database integer", () => {
    expect(sectionInputSchema.safeParse({ ...good, capacity: 1 }).success).toBe(true);
    expect(sectionInputSchema.safeParse({ ...good, capacity: MAX_INT32 }).success).toBe(true);
  });
});

describe("sectionInputSchema: fields a client must never set", () => {
  it("drops status, publish time and every other field that is not an input", () => {
    const result = sectionInputSchema.parse({
      ...good,
      status: "PUBLISHED",
      publishedAt: new Date(0),
      id: "attacker-chosen",
      createdAt: new Date(0),
      role: "ADMIN",
    });
    expect(Object.keys(result).sort()).toEqual(["capacity", "courseId", "instructorId", "instructorName", "meetings", "sectionCode", "termId"]);
  });
});

describe("sectionInputSchema: course and term references", () => {
  it.each([["courseId"], ["termId"]])("requires %s", (field) => {
    expect(messageFor({ ...good, [field]: "" }, field)).toBe("required");
    expect(messageFor({ ...good, [field]: "   " }, field)).toBe("required");
    expect(messageFor({ ...good, [field]: undefined }, field)).toBe("required");
    expect(messageFor({ ...good, [field]: null }, field)).toBe("required");
    expect(messageFor({ ...good, [field]: 7 }, field)).toBe("required");
  });

  it.each([["courseId"], ["termId"]])("rejects an over-long %s as an invalid choice", (field) => {
    expect(messageFor({ ...good, [field]: "x".repeat(101) }, field)).toBe("invalidChoice");
  });
});

describe("sectionInputSchema: section code", () => {
  it.each([["empty", ""], ["only spaces", "    "], ["only a tab", "\t"]])("rejects a code that is %s", (_label, sectionCode) => {
    expect(messageFor({ ...good, sectionCode }, "sectionCode")).toBe("required");
  });

  it("gives a missing or non-string code the same message as a blank one", () => {
    expect(messageFor({ ...good, sectionCode: undefined }, "sectionCode")).toBe("required");
    expect(messageFor({ ...good, sectionCode: 1 }, "sectionCode")).toBe("required");
  });

  it("rejects an over-long code", () => {
    expect(messageFor({ ...good, sectionCode: "x".repeat(COURSE_CODE_MAX_LENGTH + 1) }, "sectionCode")).toBe("tooLong");
  });

  it.each([
    ["a tab inside", "A\tB"],
    ["a newline inside", "A\nB"],
    ["a zero-width space", "A​B"],
    ["a null character", "A\u0000B"],
  ])("rejects a code with %s", (_label, sectionCode) => {
    expect(messageFor({ ...good, sectionCode }, "sectionCode")).toBe("invalidCode");
  });
});

describe("sectionInputSchema: capacity", () => {
  it.each([0, -1, 1.5, 0.99, Number.NaN, Number.POSITIVE_INFINITY])("rejects capacity = %s", (capacity) => {
    expect(messageFor({ ...good, capacity }, "capacity")).toBe("positiveInteger");
  });

  it("rejects a number above the database integer range", () => {
    expect(messageFor({ ...good, capacity: MAX_INT32 + 1 }, "capacity")).toBe("numberTooLarge");
  });

  it.each([["a numeric string", "30"], ["null", null], ["undefined", undefined], ["a boolean", true]])(
    "rejects capacity given as %s",
    (_label, capacity) => {
      expect(messageFor({ ...good, capacity }, "capacity")).toBe("positiveInteger");
    },
  );
});

describe("sectionInputSchema: reporting", () => {
  it("lists every invalid field, each with a translatable message key", () => {
    expect(issuesOf({})).toEqual([
      { path: "courseId", message: "required" },
      { path: "termId", message: "required" },
      { path: "sectionCode", message: "required" },
      { path: "capacity", message: "positiveInteger" },
    ]);
  });
});
