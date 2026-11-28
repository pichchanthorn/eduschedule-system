import { describe, expect, it } from "vitest";
import { parseReportQuery, reportSearch, scopeOf } from "@/features/reports/filters";

describe("parseReportQuery", () => {
  it("has no filter and the default table when the address has nothing", () => {
    expect(parseReportQuery({})).toEqual({
      term: undefined,
      type: null,
      department: null,
      course: null,
      table: { flag: null, sort: "course", dir: "asc", page: 1, pageSize: 10 },
    });
  });

  it("reads every filter", () => {
    const q = parseReportQuery({ term: "t-1", type: "BBU", department: "d-1", course: "c-1", flag: "FULL", sort: "utilization", dir: "desc", page: "3", pageSize: "25" });
    expect(q).toEqual({ term: "t-1", type: "BBU", department: "d-1", course: "c-1", table: { flag: "FULL", sort: "utilization", dir: "desc", page: 3, pageSize: 25 } });
  });

  it("keeps 'all' and 'none' as written, and trims ids", () => {
    expect(parseReportQuery({ term: "all", department: "none" })).toMatchObject({ term: "all", department: "none" });
    expect(parseReportQuery({ term: "  t-1  " }).term).toBe("t-1");
  });

  it("falls back to no filter for anything it does not know", () => {
    const q = parseReportQuery({ type: "bbu", flag: "ALMOST", sort: "name", dir: "up", page: "0", pageSize: "13", term: "", course: "   " });
    expect(q).toEqual({ term: undefined, type: null, department: null, course: null, table: { flag: null, sort: "course", dir: "asc", page: 1, pageSize: 10 } });
  });

  it("refuses absurd page numbers, fractions and text", () => {
    for (const page of ["-1", "1.5", "abc", "100001", "Infinity", "NaN"]) expect(parseReportQuery({ page }).table.page).toBe(1);
    expect(parseReportQuery({ page: "100000" }).table.page).toBe(100_000);
  });

  it("takes the first value when a parameter is repeated, and ignores over-long ids", () => {
    expect(parseReportQuery({ type: ["EXTERNAL", "BBU"] }).type).toBe("EXTERNAL");
    expect(parseReportQuery({ course: "x".repeat(101) }).course).toBeNull();
    expect(parseReportQuery({ course: "x".repeat(100) }).course).toBe("x".repeat(100));
  });

  it("never turns text into something else: script and SQL-looking values are only ever plain strings", () => {
    const q = parseReportQuery({ term: "'; DROP TABLE section;--", course: "<script>alert(1)</script>" });
    expect(q.term).toBe("'; DROP TABLE section;--");
    expect(q.course).toBe("<script>alert(1)</script>");
    // They are handled as bound parameters by the queries; see the integration tests.
  });
});

describe("scopeOf", () => {
  it("combines the resolved term with the student and course filters", () => {
    const q = parseReportQuery({ type: "EXTERNAL", department: "none", course: "c-1" });
    expect(scopeOf(q, "t-9")).toEqual({ termId: "t-9", type: "EXTERNAL", department: "none", course: "c-1" });
    expect(scopeOf(q, null).termId).toBeNull();
  });
});

describe("reportSearch", () => {
  const q = parseReportQuery({ term: "t-1", type: "BBU", flag: "FULL", sort: "utilization", dir: "desc", page: "2", pageSize: "25", course: "c-1" });

  it("writes only what is not the default", () => {
    expect(reportSearch(parseReportQuery({}), { term: null })).toBe("");
    expect(reportSearch(q)).toBe("term=t-1&type=BBU&course=c-1&flag=FULL&sort=utilization&dir=desc&pageSize=25&page=2");
  });

  it("uses the term the page resolved, so a link keeps what is on screen", () => {
    expect(reportSearch(parseReportQuery({}), { term: "t-7" })).toBe("term=t-7");
    expect(reportSearch(parseReportQuery({ term: "bogus" }), { term: "all" })).toBe("term=all");
  });

  it("changes single values without touching the rest, and can clear one", () => {
    expect(reportSearch(q, { override: { page: 3 } })).toContain("page=3");
    expect(reportSearch(q, { override: { flag: null, page: 1 } })).toBe("term=t-1&type=BBU&course=c-1&sort=utilization&dir=desc&pageSize=25");
  });

  it("can leave the table settings out (for the filter form and the exports)", () => {
    expect(reportSearch(q, { includeTable: false })).toBe("term=t-1&type=BBU&course=c-1");
  });

  it("round-trips: parsing what it wrote gives the same query", () => {
    expect(parseReportQuery(Object.fromEntries(new URLSearchParams(reportSearch(q))))).toEqual(q);
  });
});
