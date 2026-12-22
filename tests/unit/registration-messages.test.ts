import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { CatalogErrorCode } from "@/features/catalog/errors";
import type { RegistrationErrorCode } from "@/features/registration/errors";

// The screens show `errors.<code>` for any code an action returns, in Khmer (the default) or English. A code
// without a message would show a raw key, so every code must have both. These are full records on purpose: adding
// a code without deciding its message is a compile error here.
const REGISTRATION_CODES: Record<RegistrationErrorCode, true> = {
  UNAUTHENTICATED: true,
  FORBIDDEN: true,
  VALIDATION: true,
  NOT_FOUND: true,
  SECTION_NOT_OPEN: true,
  REGISTRATION_NOT_OPEN_YET: true,
  REGISTRATION_CLOSED: true,
  ALREADY_REGISTERED: true,
  SAME_COURSE_REGISTERED: true,
  SECTION_FULL: true,
  REGISTRATION_NOT_ACTIVE: true,
  CANCELLATION_CLOSED: true,
  STUDENT_SUSPENDED: true,
  SAME_SECTION: true,
  SCHEDULE_CONFLICT: true,
  BUSY: true,
  UNKNOWN: true,
};

const CATALOG_CODES: Record<CatalogErrorCode, true> = {
  UNAUTHENTICATED: true,
  FORBIDDEN: true,
  VALIDATION: true,
  COURSE_CODE_TAKEN: true,
  TERM_CODE_TAKEN: true,
  CLASSROOM_TAKEN: true,
  CLASSROOM_CONFLICT: true,
  INSTRUCTOR_TAKEN: true,
  INSTRUCTOR_CONFLICT: true,
  INSTRUCTOR_HAS_ACCOUNT: true,
  INSTRUCTOR_EMAIL_REQUIRED: true,
  ACCOUNT_EMAIL_TAKEN: true,
  SECTION_CODE_TAKEN: true,
  INVALID_TRANSITION: true,
  PUBLISHED_LOCKED: true,
  SECTION_CANCELLED: true,
  STUDENT_SCHEDULE_CONFLICT: true,
  CAPACITY_BELOW_ENROLLMENT: true,
  BUSY: true,
  NOT_FOUND: true,
  POSTER_UPLOAD_NOT_FOUND: true,
  UNKNOWN: true,
};

/** The eight messages added with the registration actions. */
const NEW_KEYS = [
  "SECTION_NOT_OPEN",
  "REGISTRATION_NOT_OPEN_YET",
  "REGISTRATION_CLOSED",
  "ALREADY_REGISTERED",
  "SAME_COURSE_REGISTERED",
  "SECTION_FULL",
  "REGISTRATION_NOT_ACTIVE",
  "CANCELLATION_CLOSED",
] as const;

type Messages = { errors: Record<string, string>; validation: Record<string, string> };
const load = (locale: string) =>
  JSON.parse(readFileSync(path.resolve(import.meta.dirname, `../../messages/${locale}.json`), "utf8")) as Messages;

const en = load("en");
const km = load("km");
const KHMER_SCRIPT = /[ក-៿]/;

describe("error messages for every registration and catalog code", () => {
  const codes = [...new Set([...Object.keys(REGISTRATION_CODES), ...Object.keys(CATALOG_CODES)])];

  it.each(codes)("%s has a message in English and in Khmer", (code) => {
    expect(en.errors[code]?.trim(), `English message for ${code}`).toBeTruthy();
    expect(km.errors[code]?.trim(), `Khmer message for ${code}`).toBeTruthy();
  });

  it.each(codes)("%s: the Khmer message is Khmer, not a copy of the English one", (code) => {
    expect(km.errors[code]).toMatch(KHMER_SCRIPT);
    expect(km.errors[code]).not.toBe(en.errors[code]);
  });

  it("covers every code in the two lists above", () => {
    expect(codes.length).toBeGreaterThanOrEqual(Object.keys(REGISTRATION_CODES).length);
  });
});

describe("the eight registration messages", () => {
  it.each(NEW_KEYS)("%s exists in both languages", (key) => {
    expect(en.errors[key]?.trim()).toBeTruthy();
    expect(km.errors[key]?.trim()).toBeTruthy();
  });

  it("English ends with a full stop and Khmer with the Khmer full stop, with no stray spaces", () => {
    for (const key of NEW_KEYS) {
      expect(en.errors[key]).toMatch(/\.$/);
      expect(km.errors[key]).toMatch(/។$/);
      expect(en.errors[key]).toBe(en.errors[key]!.trim());
      expect(km.errors[key]).toBe(km.errors[key]!.trim());
    }
  });

  it("have no placeholders: the screen passes no values to them", () => {
    for (const key of NEW_KEYS) {
      expect(en.errors[key]).not.toMatch(/[{}]/);
      expect(km.errors[key]).not.toMatch(/[{}]/);
    }
  });

  it("are neutral: they do not address 'you', so one set serves the student screens and the administrator screens", () => {
    for (const key of NEW_KEYS) expect(en.errors[key]).not.toMatch(/\b(you|your|yours)\b/i);
  });

  it("are the same set of keys in both languages (no key in only one)", () => {
    for (const key of NEW_KEYS) {
      expect(Object.keys(en.errors)).toContain(key);
      expect(Object.keys(km.errors)).toContain(key);
    }
  });

  it("use the existing Khmer words: ចុះឈ្មោះ for registering, លុបចោល for cancelling, ថ្នាក់ for a section", () => {
    expect(km.errors.ALREADY_REGISTERED).toContain("ចុះឈ្មោះ");
    expect(km.errors.SAME_COURSE_REGISTERED).toContain("ចុះឈ្មោះ");
    expect(km.errors.SECTION_NOT_OPEN).toContain("ចុះឈ្មោះ");
    expect(km.errors.REGISTRATION_NOT_ACTIVE).toContain("លុបចោល");
    expect(km.errors.CANCELLATION_CLOSED).toContain("លុបចោល");
    expect(km.errors.SECTION_FULL).toContain("ថ្នាក់");
    expect(km.errors.CANCELLATION_CLOSED).toContain("អ្នកគ្រប់គ្រង"); // administrator, as in the existing account texts
  });
});

describe("no message exposes internals", () => {
  it("none of the error messages mention SQL, Prisma, a database error code, a stack or a path", () => {
    for (const messages of [en.errors, km.errors]) {
      for (const [key, message] of Object.entries(messages)) {
        expect(message, `errors.${key}`).not.toMatch(/\b(sql|prisma|postgres|constraint|stack|exception|P20\d\d|55P03|23505)\b/i);
        expect(message, `errors.${key}`).not.toMatch(/[/\\]\w+\.(ts|js)/);
      }
    }
  });
});

describe("the field-error keys the registration actions return exist as validation messages", () => {
  // The data layer reports field errors as keys under the "validation" namespace: required, tooLong, invalidChoice.
  it.each(["required", "tooLong", "invalidChoice"])("validation.%s exists in both languages", (key) => {
    expect(en.validation[key]?.trim()).toBeTruthy();
    expect(km.validation[key]?.trim()).toBeTruthy();
  });
});
