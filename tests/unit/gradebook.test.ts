import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CODE_SYMBOL, codeFromSymbol, DEFAULT_RULES, ongoingWeight, parsePoints, studentResult, WEIGHT_KEYS, type GradingRules } from "@/domain/gradebook";
import { gradebookCsv } from "@/features/gradebook/csv";
import type { Gradebook } from "@/features/gradebook/gradebook";
import en from "../../messages/en.json";

const marks = (letters: string) => [...letters].map((letter) => codeFromSymbol(letter));
const result = (letters: string, scores = {}, rules: GradingRules = DEFAULT_RULES) => studentResult(marks(letters), scores, rules);

describe("the codes", () => {
  it("are the six of the BBU sheet, in either letter case", () => {
    expect(Object.values(CODE_SYMBOL)).toEqual(["1", "A", "P", "L", "D", "Q"]);
    expect(codeFromSymbol(" l ")).toBe("LATE");
    expect(codeFromSymbol("p")).toBe("EXCUSED");
    for (const text of ["", "0", "X", "11"]) expect(codeFromSymbol(text), text).toBeNull();
  });
});

describe("the default weights", () => {
  it("are the sheet's: 60 before the final and 40 for it", () => {
    expect(WEIGHT_KEYS.reduce((sum, key) => sum + DEFAULT_RULES.weights[key], 0)).toBe(100);
    expect(ongoingWeight(DEFAULT_RULES.weights)).toBe(60);
  });
});

describe("a student's result", () => {
  it("has nothing while nothing is recorded", () => {
    expect(result("")).toMatchObject({ marked: 0, attendancePercent: null, attendanceScore: null, ongoing: 0, final: null, total: 0, standing: "OK" });
  });

  it("works out the attendance score as the sheet does: only a 1 counts, over the planned sessions", () => {
    expect(result("1".repeat(30)).attendanceScore).toBe(5);
    expect(result("1".repeat(22) + "AAPPLLD1").attendanceScore).toBe(3.83); // 23 x 5 / 30
    expect(result("1".repeat(40)).attendanceScore).toBe(5);
    expect(result("11", {}, { ...DEFAULT_RULES, weights: { ...DEFAULT_RULES.weights, ATTENDANCE: 0, QUIZ: 15 } }).attendanceScore).toBeNull();
  });

  it("counts a late arrival and a discipline mark as having come, over the sessions with a mark", () => {
    expect(result("1LDAP").attendancePercent).toBe(60);
    expect(studentResult([null, "PRESENT", undefined, "ABSENT"], {}, DEFAULT_RULES)).toMatchObject({ marked: 2, attendancePercent: 50 });
  });

  it("adds the scores without the dust of binary fractions", () => {
    const scores = { PARTICIPATION: 5, QUIZ: 9.1, LAB: 8.2, MINI_PROJECT: 9, MIDTERM: 17, FINAL: 34 };
    expect(result("1".repeat(30), scores)).toMatchObject({ ongoing: 53.3, final: 34, deduction: 0, total: 87.3 });
  });

  it("takes 5 points off for each discipline mark, and never goes below 0", () => {
    expect(result("DD", { QUIZ: 10, LAB: 10 })).toMatchObject({ ongoing: 20, deduction: 10, total: 10 });
    expect(result("DDD", { QUIZ: 3 }).total).toBe(0);
  });

  it("keeps a student with 10 late arrivals out of the final, whatever its score", () => {
    expect(result("L".repeat(9), { FINAL: 30 })).toMatchObject({ standing: "AT_RISK", final: 30 });
    expect(result("L".repeat(10), { FINAL: 30, QUIZ: 8 })).toMatchObject({ standing: "NO_FINAL", final: 0, total: 8 });
    expect(result("L".repeat(10)).final).toBeNull();
  });

  it("warns from 6 absences without permission or half of the late limit", () => {
    expect(result("AAAAA").standing).toBe("OK");
    expect(result("AAAAAA").standing).toBe("AT_RISK");
    expect(result("PPPPPPPP").standing).toBe("OK");
    expect(result("LLLL").standing).toBe("OK");
    expect(result("LLLLL").standing).toBe("AT_RISK");
  });

  it("shows a student who quit, until a later mark says they came back", () => {
    expect(result("AAAAAAQ").standing).toBe("QUIT");
    expect(result("11Q1").standing).toBe("OK");
  });
});

describe("a typed score", () => {
  it("has at most two decimals, with a point or a comma, and is not above the weight", () => {
    expect(parsePoints("8.5", 10)).toBe(8.5);
    expect(parsePoints(" 8,25 ", 10)).toBe(8.25);
    expect(parsePoints("0", 10)).toBe(0);
    for (const text of ["", "10.5", "-1", "8.555", "abc", "1e1", "."]) expect(parsePoints(text, 10), text).toBeNull();
  });
});

describe("the CSV file", () => {
  const book: Gradebook = {
    section: { id: "s", sectionCode: "A", course: { code: "C-1", titleEn: "Course", titleKm: null }, term: { code: "T-1", nameEn: "Term", nameKm: null, startDate: "2027-01-10", endDate: "2027-04-20" } },
    rules: DEFAULT_RULES,
    sessions: [{ id: "x", date: "2027-01-11", slot: 1 }, { id: "y", date: "2027-01-11", slot: 2 }],
    students: [
      { id: "1", name: "=Fake, One", systemStudentId: "EDU-1", marks: { x: "PRESENT", y: "LATE" }, scores: { QUIZ: 8.5, FINAL: 30 } },
      { id: "2", name: "Fake Two", systemStudentId: null, marks: { y: "DISCIPLINE" }, scores: {} },
    ],
  };
  const lines = gradebookCsv(book).replace(/^\uFEFF/, "").trimEnd().split("\r\n");

  it("has the columns of the sheet, a column for each session, and empty cells for what is not recorded", () => {
    expect(lines[0]).toBe(
      "No,Student ID,Name,2027-01-11,2027-01-11 (2),Total 1,Total A,Total P,Total L,Total D,Total Q,Attendance (%),Attendance (5),Participation (5),Quiz (10),Lab (10),Mini project (10),Mid-term exam (20),Before the final (60),Final exam (40),Deduction,Total (100),Status",
    );
    expect(lines[2]).toBe("2,,Fake Two,,D,0,0,0,0,1,0,100,0,,,,,,0,,5,0,");
  });

  it("makes a name that a spreadsheet would run as a formula harmless", () => {
    expect(lines[1]).toBe(`1,EDU-1,"'=Fake, One",1,L,1,0,0,1,0,0,100,0.17,,8.5,,,,8.67,30,0,38.67,`);
  });
});

describe("the messages", () => {
  it("exist for every error code of these pages", () => {
    const source = readFileSync(path.resolve(import.meta.dirname, "../../src/features/gradebook/errors.ts"), "utf8");
    const codes = [...source.matchAll(/^ {2}\| "([A-Z_]+)"/gm)].map((match) => match[1]!);
    expect(codes.length).toBeGreaterThan(5);
    expect(codes.filter((code) => !(code in en.gradebook.errors))).toEqual([]);
  });
});
