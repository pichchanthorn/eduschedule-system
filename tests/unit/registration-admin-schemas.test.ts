import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { catalogCodeFor, type CatalogErrorCode } from "@/features/catalog/errors";
import {
  parseAdminRegisterInput,
  parseEntityId,
  parseStudentQuery,
  STUDENT_QUERY_MAX_LENGTH,
} from "@/features/registration/admin-schemas";
import { RegistrationError, type RegistrationErrorCode } from "@/features/registration/errors";
import { MAX_ID_LENGTH } from "@/features/registration/schemas";

function errorOf(work: () => unknown): RegistrationError {
  try {
    work();
  } catch (error) {
    expect(error).toBeInstanceOf(RegistrationError);
    return error as RegistrationError;
  }
  throw new Error("expected a RegistrationError, but nothing was thrown");
}

describe("parseAdminRegisterInput", () => {
  it("accepts a student id and a section id, and trims them", () => {
    expect(parseAdminRegisterInput({ studentId: "stu-1", sectionId: "sec-1" })).toEqual({ studentId: "stu-1", sectionId: "sec-1" });
    expect(parseAdminRegisterInput({ studentId: "  stu-1 ", sectionId: " sec-1  " })).toEqual({ studentId: "stu-1", sectionId: "sec-1" });
  });

  it("ignores extra fields: the registrar and the source can never come from the client", () => {
    expect(
      parseAdminRegisterInput({ studentId: "stu-1", sectionId: "sec-1", source: "STUDENT", registeredById: "someone", status: "CANCELLED" }),
    ).toEqual({ studentId: "stu-1", sectionId: "sec-1" });
  });

  it.each([
    ["no student id", { sectionId: "sec-1" }, { studentId: "required" }],
    ["no section id", { studentId: "stu-1" }, { sectionId: "required" }],
    ["both missing", {}, { studentId: "required", sectionId: "required" }],
    ["a blank student id", { studentId: "  ", sectionId: "sec-1" }, { studentId: "required" }],
    ["a number as the section id", { studentId: "stu-1", sectionId: 7 }, { sectionId: "required" }],
    ["null as the student id", { studentId: null, sectionId: "sec-1" }, { studentId: "required" }],
    ["an array as the student id", { studentId: ["a"], sectionId: "sec-1" }, { studentId: "required" }],
    ["an over-long section id", { studentId: "stu-1", sectionId: "x".repeat(MAX_ID_LENGTH + 1) }, { sectionId: "tooLong" }],
  ])("rejects %s, with translation keys only", (_label, raw, expected) => {
    const error = errorOf(() => parseAdminRegisterInput(raw));
    expect(error.code).toBe("VALIDATION");
    expect(error.fieldErrors).toEqual(expected);
  });

  it.each([["null", null], ["a string", "abc"], ["undefined", undefined], ["a number", 5]])(
    "rejects input that is %s with the 'required' key",
    (_label, raw) => {
      const error = errorOf(() => parseAdminRegisterInput(raw));
      expect(error.code).toBe("VALIDATION");
      expect(error.fieldErrors).toEqual({ form: "required" });
    },
  );
});

describe("parseEntityId", () => {
  it("accepts and trims an id", () => {
    expect(parseEntityId("abc")).toBe("abc");
    expect(parseEntityId("  abc ")).toBe("abc");
  });

  it.each([
    ["a number", 5],
    ["null", null],
    ["undefined", undefined],
    ["an empty string", ""],
    ["whitespace", "   "],
    ["an object", {}],
    ["an over-long id", "x".repeat(MAX_ID_LENGTH + 1)],
  ])("treats %s as 'not found', revealing nothing else", (_label, raw) => {
    expect(errorOf(() => parseEntityId(raw)).code).toBe("NOT_FOUND");
  });
});

describe("parseStudentQuery", () => {
  it("accepts an email address or a BBU student ID, trimmed, and changes nothing else", () => {
    expect(parseStudentQuery("Student@Example.com")).toBe("Student@Example.com"); // the data layer lower-cases emails itself
    expect(parseStudentQuery("  BBU-2026-001  ")).toBe("BBU-2026-001");
  });

  it("keeps characters that would be wildcards in a pattern match as plain text", () => {
    expect(parseStudentQuery("%")).toBe("%");
    expect(parseStudentQuery("a_b")).toBe("a_b");
  });

  it.each([
    ["an empty string", "", "required"],
    ["whitespace", "   ", "required"],
    ["a number", 5, "required"],
    ["null", null, "required"],
    ["undefined", undefined, "required"],
    ["an object", {}, "required"],
    ["a text longer than any email address", "x".repeat(STUDENT_QUERY_MAX_LENGTH + 1), "tooLong"],
  ])("rejects %s with the '%s' key", (_label, raw, key) => {
    const error = errorOf(() => parseStudentQuery(raw));
    expect(error.code).toBe("VALIDATION");
    expect(error.fieldErrors).toEqual({ query: key });
  });

  it("accepts a text of exactly the maximum length", () => {
    expect(parseStudentQuery("x".repeat(STUDENT_QUERY_MAX_LENGTH))).toHaveLength(STUDENT_QUERY_MAX_LENGTH);
  });
});

describe("catalogCodeFor: how the section lock's own errors read in the catalog", () => {
  // Typed as a full record, so adding a registration code without deciding its catalog meaning is a compile error.
  const expected: Record<RegistrationErrorCode, CatalogErrorCode> = {
    UNAUTHENTICATED: "UNKNOWN",
    FORBIDDEN: "UNKNOWN",
    VALIDATION: "UNKNOWN",
    NOT_FOUND: "NOT_FOUND",
    SECTION_NOT_OPEN: "UNKNOWN",
    REGISTRATION_NOT_OPEN_YET: "UNKNOWN",
    REGISTRATION_CLOSED: "UNKNOWN",
    ALREADY_REGISTERED: "UNKNOWN",
    SAME_COURSE_REGISTERED: "UNKNOWN",
    SECTION_FULL: "UNKNOWN",
    REGISTRATION_NOT_ACTIVE: "UNKNOWN",
    CANCELLATION_CLOSED: "UNKNOWN",
    STUDENT_SUSPENDED: "UNKNOWN",
    SAME_SECTION: "UNKNOWN",
    SCHEDULE_CONFLICT: "UNKNOWN",
    BUSY: "BUSY",
    UNKNOWN: "UNKNOWN",
  };

  for (const [code, catalogCode] of Object.entries(expected)) {
    it(`${code} -> ${catalogCode}`, () => {
      expect(catalogCodeFor(code as RegistrationErrorCode)).toBe(catalogCode);
    });
  }
});

describe("the two new catalog messages", () => {
  const load = (locale: string) =>
    (JSON.parse(readFileSync(path.resolve(import.meta.dirname, `../../messages/${locale}.json`), "utf8")) as {
      errors: Record<string, string>;
    }).errors;
  const en = load("en");
  const km = load("km");

  it.each(["BUSY", "CAPACITY_BELOW_ENROLLMENT"])("%s has a non-empty message in English and in Khmer", (key) => {
    expect(en[key]?.trim()).toBeTruthy();
    expect(km[key]?.trim()).toBeTruthy();
  });

  it("the Khmer messages are not just the English text", () => {
    expect(km.BUSY).not.toBe(en.BUSY);
    expect(km.CAPACITY_BELOW_ENROLLMENT).not.toBe(en.CAPACITY_BELOW_ENROLLMENT);
    expect(km.BUSY).toMatch(/[ក-៿]/);
    expect(km.CAPACITY_BELOW_ENROLLMENT).toMatch(/[ក-៿]/);
  });

  it("every catalog error code the data layer can raise has a message in both languages", () => {
    const codes: CatalogErrorCode[] = [
      "UNAUTHENTICATED", "FORBIDDEN", "VALIDATION", "COURSE_CODE_TAKEN", "TERM_CODE_TAKEN", "SECTION_CODE_TAKEN",
      "INVALID_TRANSITION", "PUBLISHED_LOCKED", "SECTION_CANCELLED", "STUDENT_SCHEDULE_CONFLICT", "CAPACITY_BELOW_ENROLLMENT", "BUSY", "NOT_FOUND", "UNKNOWN",
    ];
    for (const code of codes) {
      expect(en[code], `English message for ${code}`).toBeTruthy();
      expect(km[code], `Khmer message for ${code}`).toBeTruthy();
    }
  });
});
