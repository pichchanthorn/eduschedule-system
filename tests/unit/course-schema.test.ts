import { describe, expect, it } from "vitest";
import { COURSE_POSTER_KEYS } from "@/features/catalog/course-poster-keys";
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

describe("courseInputSchema: poster (imageKey)", () => {
  it.each([...COURSE_POSTER_KEYS])("accepts the poster key %s", (key) => {
    expect(courseInputSchema.parse({ ...good, imageKey: key }).imageKey).toBe(key);
  });

  it("null means Automatic and stays null", () => {
    const result = courseInputSchema.parse({ ...good, imageKey: null });
    expect(result.imageKey).toBeNull();
  });

  it("an empty string from a form also means Automatic (null)", () => {
    expect(courseInputSchema.parse({ ...good, imageKey: "" }).imageKey).toBeNull();
  });

  it("a poster that is left out stays unset, which means 'leave the stored poster as it is' on an update", () => {
    const result = courseInputSchema.parse(good);
    // Not null: null would clear the stored poster. Undefined is ignored by Prisma on update.
    expect(result.imageKey).toBeUndefined();
    expect(result.imageKey).not.toBeNull();
    // ...and it is not the same as an explicit Automatic.
    expect(courseInputSchema.parse({ ...good, imageKey: null }).imageKey).toBeNull();
  });

  it("an explicit undefined behaves like leaving it out", () => {
    expect(courseInputSchema.parse({ ...good, imageKey: undefined }).imageKey).toBeUndefined();
  });

  it("the rest of the course is unaffected by the poster", () => {
    expect(courseInputSchema.parse({ ...good, imageKey: "networking" })).toEqual({ ...good, imageKey: "networking" });
    expect(courseInputSchema.parse(good)).toEqual(good);
  });

  it.each([
    ["an unknown key", "chemistry"],
    ["wrong casing", "Programming"],
    ["upper case", "NETWORKING"],
    ["surrounding spaces", " programming "],
    ["a file name", "programming.webp"],
    ["a relative path", "../programming"],
    ["a parent path", "../../etc/passwd"],
    ["an absolute path", "/etc/passwd"],
    ["a Windows path", "C:\Windows\win.ini"],
    ["a URL", "https://example.com/programming.webp"],
    ["a protocol-relative URL", "//example.com/x"],
    ["a data URL", "data:image/png;base64,AAAA"],
    ["a javascript URL", "javascript:alert(1)"],
    ["a prototype name", "constructor"],
    ["a number", 5],
    ["a boolean", true],
    ["an object", { key: "programming" }],
    ["an array", ["programming"]],
    ["a blank string", "   "],
  ])("rejects %s with the 'invalidChoice' message, on the imageKey field", (_label, imageKey) => {
    expect(messageFor({ ...good, imageKey }, "imageKey")).toBe("invalidChoice");
  });

  it("an invalid poster does not hide, or add to, the other field messages", () => {
    const result = courseInputSchema.safeParse({ code: "", titleEn: "", credits: 0, imageKey: "nope" });
    expect(result.success).toBe(false);
    if (!result.success) {
      const fields = new Set(result.error.issues.map((issue) => issue.path[0]));
      expect(fields).toEqual(new Set(["code", "titleEn", "credits", "imageKey"]));
    }
  });

  it("only the 12 known keys can reach the database through this schema", () => {
    const accepted = ["programming", "chemistry", "x", "Programming", "../a", "a--b", "web-development"].filter(
      (key) => courseInputSchema.safeParse({ ...good, imageKey: key }).success,
    );
    expect(accepted).toEqual(["programming", "web-development"]);
  });
});

describe("courseInputSchema: uploaded poster (posterUploadId)", () => {
  const id = "3b1f8f9e-6d0a-4c5e-9d57-2f1f0c5a7b11";

  it("accepts a uuid and keeps it as it is", () => {
    expect(courseInputSchema.parse({ ...good, posterUploadId: id }).posterUploadId).toBe(id);
  });

  it("null means no uploaded poster, and so does an empty string from a form", () => {
    expect(courseInputSchema.parse({ ...good, posterUploadId: null }).posterUploadId).toBeNull();
    expect(courseInputSchema.parse({ ...good, posterUploadId: "" }).posterUploadId).toBeNull();
  });

  it("left out stays out (undefined, not null), which means 'leave the poster alone' on an update", () => {
    const result = courseInputSchema.parse(good);
    expect(result.posterUploadId).toBeUndefined();
    expect(result.posterUploadId).not.toBeNull();
    expect(courseInputSchema.parse(good)).toEqual(good); // nothing extra appears in the parsed data
  });

  it.each([
    ["text", "not-a-uuid"],
    ["a number as text", "123"],
    ["a uuid with spaces around it", ` ${id} `],
    ["a file path", "../../etc/passwd"],
    ["a number", 5],
    ["a boolean", true],
    ["an object", { id }],
    ["an array", [id]],
  ])("rejects %s with the 'invalidChoice' message, on the posterUploadId field", (_label, posterUploadId) => {
    expect(messageFor({ ...good, posterUploadId }, "posterUploadId")).toBe("invalidChoice");
  });

  it("a built-in key and an uploaded poster together are refused, with the message on posterUploadId", () => {
    expect(messageFor({ ...good, imageKey: "networking", posterUploadId: id }, "posterUploadId")).toBe("invalidChoice");
    expect(messageFor({ ...good, imageKey: "networking", posterUploadId: id }, "imageKey")).toBeUndefined();
  });

  it.each([
    ["a built-in key with no upload", { imageKey: "networking" }],
    ["a built-in key with a null upload", { imageKey: "networking", posterUploadId: null }],
    ["a built-in key with an empty upload from a form", { imageKey: "networking", posterUploadId: "" }],
    ["an upload with no key", { posterUploadId: id }],
    ["an upload with a null key (Automatic)", { imageKey: null, posterUploadId: id }],
    ["an upload with an empty key from a form", { imageKey: "", posterUploadId: id }],
    ["Automatic and no upload", { imageKey: null, posterUploadId: null }],
  ])("accepts %s", (_label, poster) => {
    expect(courseInputSchema.safeParse({ ...good, ...poster }).success).toBe(true);
  });

  it("an invalid upload id does not hide, or add to, the other field messages", () => {
    const result = courseInputSchema.safeParse({ code: "", titleEn: "", credits: 0, posterUploadId: "nope" });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(new Set(result.error.issues.map((issue) => issue.path[0]))).toEqual(new Set(["code", "titleEn", "credits", "posterUploadId"]));
    }
  });
});
