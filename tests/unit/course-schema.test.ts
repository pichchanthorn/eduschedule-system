import { describe, expect, it } from "vitest";
import {
  COURSE_CODE_MAX_LENGTH,
  COURSE_DESCRIPTION_MAX_LENGTH,
  COURSE_TITLE_MAX_LENGTH,
  courseInputSchema,
  MAX_INT32,
} from "@/features/catalog/schemas";

const good = { code: "SAD101", titleEn: "Systems Analysis and Design", titleKm: "ការវិភាគប្រព័ន្ធ", description: "Intro", credits: 3 };

function messageFor(input: unknown, field: string): string | undefined {
  const result = courseInputSchema.safeParse(input);
  if (result.success) return undefined;
  return result.error.issues.find((issue) => issue.path[0] === field)?.message;
}

describe("courseInputSchema: accepted input", () => {
  it("accepts a complete course", () => {
    const result = courseInputSchema.safeParse(good);
    expect(result.success).toBe(true);
    if (result.success) expect(result.data).toEqual(good);
  });

  it("accepts the smallest valid course: Khmer title and description are optional", () => {
    const result = courseInputSchema.safeParse({ code: "A", titleEn: "T", credits: 1 });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data).toEqual({ code: "A", titleEn: "T", titleKm: null, description: null, credits: 1 });
  });

  it("trims every text field, including tabs and newlines at the ends of the code", () => {
    const result = courseInputSchema.parse({ ...good, code: "\t SAD101\n", titleEn: "  Title  ", titleKm: "  ខ្មែរ  ", description: "  d  " });
    expect(result).toMatchObject({ code: "SAD101", titleEn: "Title", titleKm: "ខ្មែរ", description: "d" });
  });

  it("turns a blank, whitespace-only or null optional field into null", () => {
    for (const blank of ["", "   ", null, undefined]) {
      const result = courseInputSchema.parse({ ...good, titleKm: blank, description: blank });
      expect(result.titleKm).toBeNull();
      expect(result.description).toBeNull();
    }
  });

  it("keeps inner spaces and mixed case in the code (no code format is assumed)", () => {
    expect(courseInputSchema.parse({ ...good, code: "sad 101-B" }).code).toBe("sad 101-B");
  });

  it("accepts the boundaries: 1 credit, the maximum credit value and maximum lengths", () => {
    expect(courseInputSchema.safeParse({ ...good, credits: 1 }).success).toBe(true);
    expect(courseInputSchema.safeParse({ ...good, credits: MAX_INT32 }).success).toBe(true);
    expect(courseInputSchema.safeParse({ ...good, code: "x".repeat(COURSE_CODE_MAX_LENGTH) }).success).toBe(true);
    expect(courseInputSchema.safeParse({ ...good, titleEn: "x".repeat(COURSE_TITLE_MAX_LENGTH) }).success).toBe(true);
    expect(courseInputSchema.safeParse({ ...good, description: "x".repeat(COURSE_DESCRIPTION_MAX_LENGTH) }).success).toBe(true);
  });

  it("strips fields a client should never set", () => {
    const result = courseInputSchema.parse({ ...good, id: "hacker", createdAt: new Date(0), role: "ADMIN" });
    expect(result).not.toHaveProperty("id");
    expect(result).not.toHaveProperty("createdAt");
    expect(result).not.toHaveProperty("role");
  });
});

describe("courseInputSchema: code", () => {
  it.each([["empty", ""], ["only spaces", "    "], ["only a tab", "\t"]])("rejects a code that is %s", (_label, code) => {
    expect(messageFor({ ...good, code }, "code")).toBe("required");
  });

  it("rejects a code longer than the maximum", () => {
    expect(messageFor({ ...good, code: "x".repeat(COURSE_CODE_MAX_LENGTH + 1) }, "code")).toBe("tooLong");
  });

  it.each([
    ["a tab inside", "SAD\t101"],
    ["a newline inside", "SAD\n101"],
    ["a zero-width space", "SAD​101"],
    ["a null character", "SAD\u0000101"],
  ])("rejects a code with %s", (_label, code) => {
    expect(messageFor({ ...good, code }, "code")).toBe("invalidCode");
  });

  it("rejects a missing or non-string code, with the same translatable message as a blank one", () => {
    expect(messageFor({ ...good, code: undefined }, "code")).toBe("required");
    expect(messageFor({ ...good, code: 101 }, "code")).toBe("required");
  });
});

describe("courseInputSchema: titles and description", () => {
  it("requires the English title", () => {
    expect(messageFor({ ...good, titleEn: "" }, "titleEn")).toBe("required");
    expect(messageFor({ ...good, titleEn: "   " }, "titleEn")).toBe("required");
    expect(messageFor({ ...good, titleEn: undefined }, "titleEn")).toBe("required");
  });

  it("rejects over-long text", () => {
    expect(messageFor({ ...good, titleEn: "x".repeat(COURSE_TITLE_MAX_LENGTH + 1) }, "titleEn")).toBe("tooLong");
    expect(messageFor({ ...good, titleKm: "x".repeat(COURSE_TITLE_MAX_LENGTH + 1) }, "titleKm")).toBe("tooLong");
    expect(messageFor({ ...good, description: "x".repeat(COURSE_DESCRIPTION_MAX_LENGTH + 1) }, "description")).toBe("tooLong");
  });
});

describe("courseInputSchema: credits", () => {
  it.each([0, -1, 1.5, 0.99, Number.NaN, Number.POSITIVE_INFINITY])("rejects credits = %s", (credits) => {
    expect(messageFor({ ...good, credits }, "credits")).toBe("positiveInteger");
  });

  it("rejects a number above the database integer range", () => {
    expect(messageFor({ ...good, credits: MAX_INT32 + 1 }, "credits")).toBe("numberTooLarge");
  });

  it.each([["a numeric string", "3"], ["null", null], ["undefined", undefined], ["a boolean", true]])(
    "rejects credits given as %s",
    (_label, credits) => {
      expect(messageFor({ ...good, credits }, "credits")).toBe("positiveInteger");
    },
  );
});

describe("courseInputSchema: reports one message per failing field", () => {
  it("lists every invalid field", () => {
    const result = courseInputSchema.safeParse({ code: "", titleEn: "", credits: 0 });
    expect(result.success).toBe(false);
    if (!result.success) {
      const fields = new Set(result.error.issues.map((issue) => issue.path[0]));
      expect(fields).toEqual(new Set(["code", "titleEn", "credits"]));
    }
  });
});
