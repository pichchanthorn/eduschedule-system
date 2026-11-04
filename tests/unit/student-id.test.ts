import { describe, expect, it } from "vitest";
import { compileStudentIdPattern, matchesStudentIdPattern } from "@/domain/student-id";
import { BBU_STUDENT_ID_MAX_LENGTH, provisionBbuStudentSchema } from "@/features/auth/schemas";

const base = { name: "Chan Sophea", email: "sophea@example.com" };
const idOk = (bbuStudentId: string) => provisionBbuStudentSchema.safeParse({ ...base, bbuStudentId }).success;

describe("BBU student ID: no format is assumed", () => {
  it("accepts a wide range of plausible formats by default", () => {
    for (const id of ["20260042", "BBU-2026-0042", "B/2026/0042", "bbu_42", "2026 0042", "២០២៦០០៤២", "A"]) {
      expect(idOk(id), id).toBe(true);
    }
  });

  it("trims surrounding whitespace", () => {
    const r = provisionBbuStudentSchema.safeParse({ ...base, bbuStudentId: "  BBU-1  " });
    expect(r.success && r.data.bbuStudentId).toBe("BBU-1");
  });

  it("rejects blank, over-long, control and invisible characters", () => {
    expect(idOk("")).toBe(false);
    expect(idOk("   ")).toBe(false);
    expect(idOk("x".repeat(BBU_STUDENT_ID_MAX_LENGTH + 1))).toBe(false);
    expect(idOk("ab\u0000cd")).toBe(false);
    expect(idOk("ab\ncd")).toBe(false);
    expect(idOk("ab\u200Bcd")).toBe(false); // zero-width space
  });
});

describe("optional owner-supplied pattern (BBU_STUDENT_ID_PATTERN)", () => {
  it("passes everything when no pattern is configured", () => {
    expect(matchesStudentIdPattern("anything at all")).toBe(true);
    expect(matchesStudentIdPattern("anything", "")).toBe(true);
    expect(matchesStudentIdPattern("anything", undefined)).toBe(true);
  });

  it("must match the WHOLE id (anchors are added automatically)", () => {
    expect(matchesStudentIdPattern("20260042", "[0-9]{8}")).toBe(true);
    expect(matchesStudentIdPattern("x20260042", "[0-9]{8}")).toBe(false);
    expect(matchesStudentIdPattern("202600420", "[0-9]{8}")).toBe(false);
  });

  it("supports alternatives without escaping the anchors", () => {
    expect(matchesStudentIdPattern("BBU-1", "BBU-[0-9]+|[0-9]{8}")).toBe(true);
    expect(matchesStudentIdPattern("12345678", "BBU-[0-9]+|[0-9]{8}")).toBe(true);
    expect(matchesStudentIdPattern("BBU-1x", "BBU-[0-9]+|[0-9]{8}")).toBe(false);
  });

  it("throws on an invalid expression (so a bad setting fails fast at startup)", () => {
    expect(() => compileStudentIdPattern("([0-9")).toThrow();
  });
});
