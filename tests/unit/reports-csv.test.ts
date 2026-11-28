import { describe, expect, it } from "vitest";
import { coursesCsv, REPORT_CSV_HEADERS, REPORT_EXPORTS, sectionsCsv, trendCsv } from "@/features/reports/csv";
import type { CourseRowDto, SectionReportRow } from "@/features/reports/reports";

const section: SectionReportRow = {
  sectionId: "s-1",
  courseCode: "C-1",
  courseTitleEn: "Databases",
  courseTitleKm: "មូលដ្ឋានទិន្នន័យ",
  termCode: "T-1",
  sectionCode: "A",
  capacity: 10,
  active: 9,
  activeInGroup: 4,
  seatsLeft: 1,
  utilizationPercent: 90,
  status: "NEARLY_FULL",
  scheduled: true,
};
const course: CourseRowDto = { courseId: "c-1", code: "C-1", titleEn: "Databases", titleKm: null, sections: 2, capacity: 20, filledSeats: 9, utilizationPercent: 45, active: 9, cancelled: 2, activeBbu: 4, activeExternal: 5 };

const lines = (csv: string) => csv.replace(/^﻿/, "").split("\r\n").filter(Boolean);

describe("report CSV files", () => {
  it("start with a byte order mark (so Excel reads Khmer) and a fixed English header", () => {
    for (const csv of [sectionsCsv([]), coursesCsv([]), trendCsv({ granularity: "DAY", points: [] })]) expect(csv.startsWith("﻿")).toBe(true);
    expect(lines(sectionsCsv([]))).toEqual([REPORT_CSV_HEADERS.sections.join(",")]);
    expect(lines(coursesCsv([]))).toEqual([REPORT_CSV_HEADERS.courses.join(",")]);
    expect(lines(trendCsv({ granularity: "WEEK", points: [] }))).toEqual([REPORT_CSV_HEADERS.trend.join(",")]);
  });

  it("writes one line per row, with numbers as numbers and a blank for 'not available'", () => {
    expect(lines(sectionsCsv([section, { ...section, sectionId: "s-2", sectionCode: "B", utilizationPercent: null, scheduled: false, status: "EMPTY", active: 0, activeInGroup: 0, seatsLeft: 10 }]))).toEqual([
      REPORT_CSV_HEADERS.sections.join(","),
      "T-1,C-1,Databases,A,10,9,4,1,90,NEARLY_FULL,yes",
      "T-1,C-1,Databases,B,10,0,0,10,,EMPTY,no",
    ]);
    expect(lines(coursesCsv([course]))[1]).toBe("C-1,Databases,2,20,9,45,2,4,5");
    expect(lines(trendCsv({ granularity: "WEEK", points: [{ key: "2027-01-04", registrations: 3, cancellations: 1, net: 2, running: 2 }] }))[1]).toBe("2027-01-04,week,3,1,2");
    expect(lines(trendCsv({ granularity: "DAY", points: [{ key: "2027-01-05", registrations: 0, cancellations: 0, net: 0, running: 0 }] }))[1]).toBe("2027-01-05,day,0,0,0");
  });

  it("quotes commas and quotes, and defuses a spreadsheet formula in a course title", () => {
    const text = lines(sectionsCsv([{ ...section, courseTitleEn: '=HYPERLINK("http://evil","x"), Intro' }]))[1]!;
    expect(text).toContain("\"'=HYPERLINK(\"\"http://evil\"\",\"\"x\"\"), Intro\"");
    for (const lead of ["=1+1", "+1", "-1", "@SUM(A1)"]) expect(lines(coursesCsv([{ ...course, titleEn: lead }]))[1]!.split(",")[1]!.startsWith("'")).toBe(true);
  });

  it("never has a column that could hold personal student data", () => {
    const personal = /name|email|phone|address|birth|gender|password|token|student id|student code|photo|instructor/i;
    for (const report of REPORT_EXPORTS) {
      for (const header of REPORT_CSV_HEADERS[report]) expect(header, `${report}: ${header}`).not.toMatch(personal);
    }
    // And nothing outside the headers: a row is built only from the counted fields it is given.
    const all = sectionsCsv([section]) + coursesCsv([course]);
    expect(all).not.toMatch(/@/); // no email address
    expect(all).not.toMatch(/student (name|id|code)/i);
  });

  it("lists exactly the three exports the page offers", () => {
    expect([...REPORT_EXPORTS]).toEqual(["sections", "courses", "trend"]);
  });
});
