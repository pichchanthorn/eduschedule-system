import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  COURSE_POSTER_KEYS,
  COURSE_POSTER_KEY_FORMAT,
  FALLBACK_VARIANT_COUNT,
  fallbackVariant,
  normalizeCourseCode,
  toPosterKey,
} from "@/features/catalog/course-poster-keys";

const ROOT = path.resolve(import.meta.dirname, "../..");
const ART_DIR = path.join(ROOT, "src/assets/course-posters");

describe("poster keys", () => {
  it("are exactly the 12 approved keys, in order", () => {
    expect([...COURSE_POSTER_KEYS]).toEqual([
      "programming",
      "database-systems",
      "web-development",
      "networking",
      "software-engineering",
      "information-systems",
      "business-management",
      "accounting",
      "marketing",
      "english-language",
      "mathematics",
      "computer-science",
    ]);
  });

  it("are unique", () => {
    expect(new Set(COURSE_POSTER_KEYS).size).toBe(COURSE_POSTER_KEYS.length);
    expect(COURSE_POSTER_KEYS).toHaveLength(12);
  });

  it.each([...COURSE_POSTER_KEYS])("%s has the key format (lowercase words joined by single hyphens)", (key) => {
    expect(key).toMatch(COURSE_POSTER_KEY_FORMAT);
    expect(key.length).toBeLessThanOrEqual(40);
  });

  it("the format rejects what a key must never look like", () => {
    for (const bad of ["", "Programming", "web_development", "web--development", "-web", "web-", "web development", "../x", "a/b", "a.b"]) {
      expect(bad).not.toMatch(COURSE_POSTER_KEY_FORMAT);
    }
  });
});

describe("toPosterKey", () => {
  it.each([...COURSE_POSTER_KEYS])("accepts %s", (key) => {
    expect(toPosterKey(key)).toBe(key);
  });

  it.each([
    ["an unknown key", "chemistry"],
    ["an empty string", ""],
    ["wrong casing", "Programming"],
    ["upper case", "PROGRAMMING"],
    ["surrounding spaces", " programming "],
    ["a trailing newline", "programming\n"],
    ["a file name", "programming.webp"],
    ["a path with a folder", "course-posters/programming"],
    ["a relative path", "../programming"],
    ["a parent path", "../../etc/passwd"],
    ["an absolute path", "/etc/passwd"],
    ["a Windows path", "C:\\Windows\\win.ini"],
    ["an encoded path", "%2e%2e%2fprogramming"],
    ["a URL", "https://example.com/programming.webp"],
    ["a protocol-relative URL", "//example.com/programming"],
    ["a data URL", "data:image/png;base64,AAAA"],
    ["a javascript URL", "javascript:alert(1)"],
    ["a key with an extra suffix", "programming-2"],
    ["a null byte", "programming\0"],
    ["a prototype name", "constructor"],
    ["a prototype name (toString)", "toString"],
    ["a prototype name (__proto__)", "__proto__"],
  ])("rejects %s", (_label, value) => {
    expect(toPosterKey(value)).toBeNull();
  });

  it.each([
    ["null", null],
    ["undefined", undefined],
    ["a number", 1],
    ["a boolean", true],
    ["an object", { key: "programming" }],
    ["an array", ["programming"]],
    ["a function", () => "programming"],
    ["a symbol", Symbol("programming")],
  ])("rejects a non-string: %s", (_label, value) => {
    expect(toPosterKey(value)).toBeNull();
  });
});

describe("neutral fallback", () => {
  it("has a fixed number of photos", () => {
    expect(FALLBACK_VARIANT_COUNT).toBe(6);
  });

  it("always gives a whole number from 0 to 5", () => {
    for (const code of ["", "CS101", "សាកល", "A".repeat(500), "🙂", "  "]) {
      const v = fallbackVariant(code);
      expect(Number.isInteger(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(FALLBACK_VARIANT_COUNT);
    }
  });

  it("is deterministic: the same code gives the same photo every time", () => {
    for (let i = 0; i < 50; i++) expect(fallbackVariant("DEMO-CS101")).toBe(fallbackVariant("DEMO-CS101"));
  });

  it("is pinned, so a change to the hash is noticed (a course would change its look)", () => {
    expect(fallbackVariant("CS101")).toBe(3);
    expect(fallbackVariant("DEMO-CS101")).toBe(5);
    expect(fallbackVariant("DEMO-CS201")).toBe(0);
    expect(fallbackVariant("DEMO-IS220")).toBe(1);
    expect(fallbackVariant("DEMO-BA110")).toBe(2);
    expect(fallbackVariant("DEMO-EN101")).toBe(4);
  });

  it("treats codes that differ only by case or spacing at the edges as the same course", () => {
    expect(normalizeCourseCode("  cs   101 ")).toBe("CS 101");
    expect(fallbackVariant("cs 101")).toBe(fallbackVariant("CS 101"));
    expect(fallbackVariant("  CS   101  ")).toBe(fallbackVariant("CS 101"));
    expect(fallbackVariant("demo-cs101")).toBe(fallbackVariant("DEMO-CS101"));
    expect(fallbackVariant("\tDEMO-CS101\n")).toBe(fallbackVariant("DEMO-CS101"));
  });

  it("normalises compatible Unicode forms the same way", () => {
    // Full-width letters and digits normalise to ASCII (NFKC), so they are the same code.
    expect(normalizeCourseCode("ＣＳ１０１")).toBe("CS101");
    expect(fallbackVariant("ＣＳ１０１")).toBe(fallbackVariant("CS101"));
  });

  it("survives input that is not a string", () => {
    for (const value of [null, undefined, 5, {}, []]) {
      expect(normalizeCourseCode(value)).toBe("");
      expect(fallbackVariant(value)).toBe(fallbackVariant(""));
    }
  });

  it("reaches every one of the 6 photos", () => {
    const seen = new Set<number>();
    for (let i = 0; i < 300; i++) seen.add(fallbackVariant(`CODE-${i}`));
    expect([...seen].sort()).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it("is spread out: no photo takes more than a third of 600 sample codes", () => {
    const counts = new Array<number>(FALLBACK_VARIANT_COUNT).fill(0);
    for (let i = 0; i < 600; i++) counts[fallbackVariant(`COURSE-${i}`)]!++;
    expect(Math.max(...counts)).toBeLessThan(200);
  });
});

describe("course photo files", () => {
  const photosIn = (folder: string) => readdirSync(path.join(ART_DIR, folder)).filter((f) => f.endsWith(".webp"));
  const files = [...photosIn("."), ...photosIn("neutral").map((f) => `neutral/${f}`)];

  it("there is one subject photo per key, and none without a key", () => {
    expect(photosIn(".").sort()).toEqual(COURSE_POSTER_KEYS.map((key) => `${key}.webp`).sort());
  });

  it("there are as many neutral photos as the course code can pick", () => {
    expect(photosIn("neutral")).toHaveLength(FALLBACK_VARIANT_COUNT);
  });

  it.each(files)("%s is small enough for a card (under 100 KB) and is a real WebP", (name) => {
    const file = path.join(ART_DIR, name);
    expect(statSync(file).size).toBeLessThan(100 * 1024);
    const head = readFileSync(file).subarray(0, 12);
    expect(head.subarray(0, 4).toString("ascii")).toBe("RIFF");
    expect(head.subarray(8, 12).toString("ascii")).toBe("WEBP");
  });

  it.each(files)("%s has its source and licence written down", (name) => {
    expect(readFileSync(path.join(ART_DIR, "CREDITS.md"), "utf8")).toContain(`| \`${name}\` |`);
  });
});

describe("poster labels in both languages", () => {
  type Tree = { [key: string]: string | Tree };
  const load = (locale: string) => JSON.parse(readFileSync(path.join(ROOT, `messages/${locale}.json`), "utf8")) as { coursePoster: { options: Record<string, string> } & Record<string, unknown> } & Tree;
  const en = load("en").coursePoster;
  const km = load("km").coursePoster;
  const KHMER = /[ក-៿]/;

  it.each([...COURSE_POSTER_KEYS])("%s has a name in English and in Khmer (Khmer script, not a copy)", (key) => {
    expect(en.options[key]?.trim()).toBeTruthy();
    expect(km.options[key]?.trim()).toBeTruthy();
    expect(km.options[key]).toMatch(KHMER);
    expect(km.options[key]).not.toBe(en.options[key]);
  });

  it("has no label for a key that does not exist", () => {
    expect(Object.keys(en.options).sort()).toEqual([...COURSE_POSTER_KEYS].sort());
    expect(Object.keys(km.options).sort()).toEqual([...COURSE_POSTER_KEYS].sort());
  });

  it("has the picker texts in both languages", () => {
    for (const key of ["legend", "hint", "automatic", "preview"]) {
      expect(String(en[key]).trim(), `en ${key}`).toBeTruthy();
      expect(String(km[key]).trim(), `km ${key}`).toBeTruthy();
    }
    expect(String(en.preview)).toContain("{name}");
    expect(String(km.preview)).toContain("{name}");
  });
});
