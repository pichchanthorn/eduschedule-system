import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { MATERIAL_KINDS, MATERIAL_NOTE_MAX, MATERIAL_TITLE_MAX, MATERIAL_URL_MAX, materialHost, readMaterialUrl } from "@/domain/materials";
import type { MaterialErrorCode } from "@/features/materials/errors";
import { materialInputSchema } from "@/features/materials/schemas";
import { fieldErrorsOf } from "@/lib/action-errors";

const valid = { title: "Week 1", url: "https://drive.google.com/file/d/abc/view?usp=sharing", note: "", kind: "SLIDES" };
const parse = (over: Record<string, unknown> = {}) => materialInputSchema.safeParse({ ...valid, ...over });
const errorsOf = (over: Record<string, unknown>) => {
  const result = parse(over);
  return result.success ? {} : fieldErrorsOf(result.error.issues);
};

describe("the address of a material", () => {
  it.each([
    ["https://drive.google.com/file/d/abc/view?usp=sharing#page=2", "https://drive.google.com/file/d/abc/view?usp=sharing#page=2"],
    ["  https://youtu.be/abc  ", "https://youtu.be/abc"],
    ["HTTPS://WWW.Example.com", "https://www.example.com/"],
    ["https://example.com/មេរៀន", `https://example.com/${encodeURIComponent("មេរៀន")}`],
    ['https://example.com/"><script>', "https://example.com/%22%3E%3Cscript%3E"],
  ])("accepts %s", (text, stored) => expect(readMaterialUrl(text)).toBe(stored));

  it.each([
    "http://example.com",
    "javascript:alert(1)",
    "java\nscript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "file:///etc/passwd",
    "ftp://example.com/a",
    "//example.com/a",
    "/admin",
    "drive.google.com/file",
    "https://",
    "https://localhost/a",
    "https://127.0.0.1/a",
    "https://[::1]/a",
    "https://google.com@evil.example/a",
    "https://user:secret@example.com/a",
    "not a link",
  ])("refuses %s", (text) => {
    expect(readMaterialUrl(text)).toBeNull();
    expect(errorsOf({ url: text })).toEqual({ url: "invalidLink" });
  });

  it("names the site a link really goes to", () => {
    expect(materialHost("https://www.youtube.com/watch?v=1")).toBe("youtube.com");
    // A look-alike written with other letters shows as what it is.
    expect(materialHost(readMaterialUrl("https://gооgle.com/")!)).toMatch(/^xn--/);
  });
});

describe("what a material holds", () => {
  it("is trimmed, on one line, without characters that hide or reverse text", () => {
    expect(parse({ title: "  Week\n 1 \u202Egnp.exe ", note: " \u200B ", kind: undefined }).data).toEqual({ title: "Week 1 gnp.exe", url: valid.url, note: null, kind: "OTHER" });
    // The zero-width space separates Khmer words, so it stays.
    expect(parse({ title: "មេរៀន\u200Bទី១" }).data?.title).toBe("មេរៀន\u200Bទី១");
  });

  it("names the field that is wrong", () => {
    expect(errorsOf({ title: " \u200B ", url: " " })).toEqual({ title: "required", url: "required" });
    expect(errorsOf({ title: undefined, url: undefined })).toEqual({ title: "required", url: "required" });
    expect(errorsOf({ title: "x".repeat(MATERIAL_TITLE_MAX + 1), note: "x".repeat(MATERIAL_NOTE_MAX + 1), kind: "GAME" })).toEqual({ title: "tooLong", note: "tooLong", kind: "invalidChoice" });
    expect(errorsOf({ title: "x".repeat(MATERIAL_TITLE_MAX), note: "x".repeat(MATERIAL_NOTE_MAX) })).toEqual({});
  });

  it("measures an address as it is stored", () => {
    expect(errorsOf({ url: `https://example.com/${"x".repeat(MATERIAL_URL_MAX)}` })).toEqual({ url: "tooLong" });
    expect(errorsOf({ url: `https://example.com/${"ក".repeat(300)}` })).toEqual({ url: "tooLong" });
  });
});

describe("messages", () => {
  const CODES: Record<MaterialErrorCode, true> = {
    UNAUTHENTICATED: true,
    FORBIDDEN: true,
    VALIDATION: true,
    NOT_FOUND: true,
    SECTION_CANCELLED: true,
    MATERIALS_FULL: true,
    MATERIALS_NOT_READY: true,
    BUSY: true,
    UNKNOWN: true,
  };
  it.each(["en", "km"])("every error, field error and kind has one in %s", (locale) => {
    const messages = JSON.parse(readFileSync(path.resolve(import.meta.dirname, `../../messages/${locale}.json`), "utf8"));
    for (const code of Object.keys(CODES)) expect(messages.errors[code], code).toBeTruthy();
    for (const key of ["required", "tooLong", "invalidLink", "invalidChoice"]) expect(messages.validation[key], key).toBeTruthy();
    for (const kind of MATERIAL_KINDS) expect(messages.materials.kinds[kind], kind).toBeTruthy();
  });
});
