import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Every message the profile photo screens ask for exists, in both languages (a missing message would break the page at run time),
// and the Khmer is Khmer.

const root = process.cwd();
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const messages = {
  en: JSON.parse(read("messages/en.json")) as Record<string, unknown>,
  km: JSON.parse(read("messages/km.json")) as Record<string, unknown>,
};
const lookup = (locale: "en" | "km", key: string) => key.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), messages[locale]);

const used = [
  ...["choose", "change", "upload", "uploading", "cancel", "remove", "removing", "previewAlt", "rules", "unsupported", "tooLarge", "unreadable", "saved", "removed"].map((k) => `students.photo.${k}`),
  "account.photoTitle",
  "account.photoDescription",
  "studentNav.myAccount",
];

describe("Profile photo messages", () => {
  it.each(["en", "km"] as const)("%s: every message the photo screens use exists and is not empty", (locale) => {
    expect(used.filter((key) => typeof lookup(locale, key) !== "string" || (lookup(locale, key) as string).trim() === "")).toEqual([]);
  });

  it("the Khmer photo messages are Khmer", () => {
    expect(used.filter((key) => !/[ក-៿]/.test(lookup("km", key) as string))).toEqual([]);
  });

  it("every message the uploader asks for is listed here (so none is left untested)", () => {
    const source = read("src/features/students/components/photo-uploader.tsx");
    const asked = [...source.matchAll(/\bt\("([A-Za-z]+)"\)/g)].map((m) => `students.photo.${m[1]}`);
    expect(asked.length).toBeGreaterThan(10);
    expect(asked.filter((key) => !used.includes(key))).toEqual([]);
  });

  it("says the rules the server enforces: 5 MB, and JPG, PNG or WebP", () => {
    for (const locale of ["en", "km"] as const) {
      expect(lookup(locale, "students.photo.rules")).toMatch(/5 MB/);
      expect(lookup(locale, "students.photo.rules")).toMatch(/JPG/);
      expect(lookup(locale, "students.photo.rules")).toMatch(/WebP/);
    }
  });
});
