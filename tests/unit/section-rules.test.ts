import { describe, expect, it } from "vitest";
import {
  canTransition,
  editableSectionFields,
  parseIdFilter,
  SECTION_STATUSES,
  sourcesFor,
  type SectionStatus,
} from "@/domain/catalog";

describe("canTransition: the complete table", () => {
  // Every ordered pair of statuses, stated explicitly so a change to the rules must change this test.
  const expected: Record<SectionStatus, Record<SectionStatus, boolean>> = {
    DRAFT: { DRAFT: false, PUBLISHED: true, CANCELLED: true },
    PUBLISHED: { DRAFT: false, PUBLISHED: false, CANCELLED: true },
    CANCELLED: { DRAFT: false, PUBLISHED: false, CANCELLED: false },
  };

  for (const from of SECTION_STATUSES) {
    for (const to of SECTION_STATUSES) {
      it(`${from} -> ${to} is ${expected[from][to] ? "allowed" : "refused"}`, () => {
        expect(canTransition(from, to)).toBe(expected[from][to]);
      });
    }
  }

  it("never allows unpublishing", () => {
    expect(canTransition("PUBLISHED", "DRAFT")).toBe(false);
  });

  it("treats CANCELLED as final", () => {
    for (const to of SECTION_STATUSES) expect(canTransition("CANCELLED", to)).toBe(false);
  });
});

describe("sourcesFor", () => {
  it("lists the statuses a change to PUBLISHED may start from: only DRAFT", () => {
    expect(sourcesFor("PUBLISHED")).toEqual(["DRAFT"]);
  });

  it("lists the statuses a change to CANCELLED may start from: DRAFT and PUBLISHED", () => {
    expect(sourcesFor("CANCELLED")).toEqual(["DRAFT", "PUBLISHED"]);
  });

  it("lists no source for DRAFT: nothing may move back to draft", () => {
    expect(sourcesFor("DRAFT")).toEqual([]);
  });
});

describe("editableSectionFields", () => {
  it("lets a draft change every field", () => {
    expect([...editableSectionFields("DRAFT")].sort()).toEqual(["capacity", "courseId", "instructorId", "instructorName", "sectionCode", "termId"]);
  });

  it("lets a published section change its capacity and its instructor only", () => {
    expect([...editableSectionFields("PUBLISHED")].sort()).toEqual(["capacity", "instructorId", "instructorName"]);
  });

  it("lets a cancelled section change nothing", () => {
    expect(editableSectionFields("CANCELLED")).toEqual([]);
  });

  it("never lists status or publish time as editable: only the publish and cancel actions move those", () => {
    for (const status of SECTION_STATUSES) {
      const fields: readonly string[] = editableSectionFields(status);
      expect(fields).not.toContain("status");
      expect(fields).not.toContain("publishedAt");
    }
  });
});

describe("parseIdFilter", () => {
  it("returns a plain id as it is", () => {
    expect(parseIdFilter("3f6c1c1e-0000-4000-8000-000000000000")).toBe("3f6c1c1e-0000-4000-8000-000000000000");
  });

  it("trims surrounding spaces", () => {
    expect(parseIdFilter("  abc  ")).toBe("abc");
  });

  it.each([
    ["missing", undefined],
    ["empty", ""],
    ["only spaces", "   "],
    ["repeated (an array)", ["a", "b"]],
    ["an empty array", []],
  ])("treats a value that is %s as no filter", (_label, value) => {
    expect(parseIdFilter(value)).toBeUndefined();
  });

  it("treats an over-long value as no filter", () => {
    expect(parseIdFilter("x".repeat(101))).toBeUndefined();
    expect(parseIdFilter("x".repeat(100))).toBe("x".repeat(100));
  });

  it("does not interpret the value: it is passed through untouched", () => {
    expect(parseIdFilter("' OR 1=1 --")).toBe("' OR 1=1 --");
  });
});
