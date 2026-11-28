import { describe, expect, it } from "vitest";
import {
  ACTION_TEXT,
  ACTIVITY_TYPES,
  activityQueryToParams,
  csvCell,
  csvRow,
  dayRange,
  activityDetailItems,
  describeDetails,
  describeItems,
  formatCsvTime,
  parseActivityQuery,
  parseDay,
  withoutSecrets,
} from "@/features/students/activity-query";

describe("parseActivityQuery", () => {
  it("uses safe defaults for an empty address", () => {
    expect(parseActivityQuery({})).toEqual({ q: "", type: null, admin: null, student: null, from: null, to: null, page: 1, pageSize: 25 });
  });

  it("reads valid filters", () => {
    const query = parseActivityQuery({ q: " dara ", type: "ACCOUNT_SUSPENDED", admin: "adm-1", student: "stu_1", from: "2026-11-01", to: "2026-11-30", page: "3", pageSize: "50" });
    expect(query).toEqual({ q: "dara", type: "ACCOUNT_SUSPENDED", admin: "adm-1", student: "stu_1", from: "2026-11-01", to: "2026-11-30", page: 3, pageSize: 50 });
  });

  it("ignores anything unknown or invalid instead of failing", () => {
    const query = parseActivityQuery({ type: "DROP TABLE", admin: "a b; --", student: "../x", from: "2026-02-31", to: "tomorrow", page: "-4", pageSize: "9999" });
    expect(query).toMatchObject({ type: null, admin: null, student: null, from: null, to: null, page: 1, pageSize: 25 });
  });

  it("takes the first value when a parameter is repeated, and limits the search text", () => {
    expect(parseActivityQuery({ type: ["PASSWORD_RESET", "SECTION_CHANGED"] }).type).toBe("PASSWORD_RESET");
    expect(parseActivityQuery({ q: "x".repeat(500) }).q).toHaveLength(100);
  });

  it("puts a reversed date range the right way round", () => {
    const query = parseActivityQuery({ from: "2026-12-01", to: "2026-11-01" });
    expect([query.from, query.to]).toEqual(["2026-11-01", "2026-12-01"]);
  });

  it("knows every activity type, each with a plain-English action", () => {
    expect(ACTIVITY_TYPES).toHaveLength(10);
    for (const type of ACTIVITY_TYPES) expect(ACTION_TEXT[type]).toBeTruthy();
  });

  it("writes the filters (not the page) back as address text", () => {
    const params = activityQueryToParams(parseActivityQuery({ q: "dara", type: "PASSWORD_RESET", from: "2026-11-01", page: "4" }));
    expect(params.toString()).toBe("q=dara&type=PASSWORD_RESET&from=2026-11-01");
  });
});

describe("dates are Cambodia days", () => {
  it("accepts only real calendar days", () => {
    expect(parseDay("2026-11-30")).toBe("2026-11-30");
    expect(parseDay("2026-02-29")).toBeNull();
    expect(parseDay("2026-13-01")).toBeNull();
    expect(parseDay("2026-1-1")).toBeNull();
  });

  it("a day starts at 00:00 in Phnom Penh (17:00 UTC the day before) and the end date is included", () => {
    const range = dayRange("2026-11-10", "2026-11-12");
    expect(range.gte?.toISOString()).toBe("2026-11-09T17:00:00.000Z");
    expect(range.lt?.toISOString()).toBe("2026-11-12T17:00:00.000Z");
    expect(dayRange(null, null)).toEqual({});
    expect(dayRange("2026-11-10", null).lt).toBeUndefined();
  });

  it("formats an instant in Cambodia time", () => {
    expect(formatCsvTime(new Date("2026-11-20T03:00:00.000Z"))).toBe("2026-11-20 10:00:00");
    expect(formatCsvTime(new Date("2026-11-20T18:30:00.000Z"))).toBe("2026-11-21 01:30:00");
  });
});

describe("CSV", () => {
  it("quotes what needs it and doubles quotes", () => {
    expect(csvCell("plain")).toBe("plain");
    expect(csvCell("a,b")).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell("two\nlines")).toBe('"two\nlines"');
    expect(csvCell(null)).toBe("");
    expect(csvCell(7)).toBe("7");
  });

  it("defuses a cell that a spreadsheet would run as a formula", () => {
    for (const text of ["=1+1", "+SUM(A1)", "-2+3", "@cmd", "\tx", "\rx"]) expect(csvCell(text).startsWith("'") || csvCell(text).startsWith('"\'')).toBe(true);
  });

  it("keeps Khmer text as it is", () => {
    expect(csvCell("សុខ ដារ៉ា")).toBe("សុខ ដារ៉ា");
  });

  it("ends each row with CRLF", () => {
    expect(csvRow(["a", "b,c"])).toBe('a,"b,c"\r\n');
  });
});

describe("details", () => {
  it("removes secret-looking keys at every level", () => {
    const clean = withoutSecrets({ note: "ok", password: "x", nested: { passwordHash: "y", token: "z", keep: 1 }, list: [{ apiKey: "k", a: 1 }] });
    expect(clean).toEqual({ note: "ok", nested: { keep: 1 }, list: [{ a: 1 }] });
  });

  it("describes details on one line, with before and after", () => {
    expect(describeDetails({ note: "Tuesday", before: { sectionCode: "A" }, after: { sectionCode: "B" }, password: "no" })).toBe(
      "note: Tuesday; before.sectionCode: A; after.sectionCode: B",
    );
    expect(describeDetails(null)).toBe("");
    expect(describeDetails({})).toBe("");
  });
});

describe("readable details", () => {
  it("a department change is the names before and after, with no ID", () => {
    const items = activityDetailItems("DEPARTMENT_CHANGED", { from: { id: "d-1", name: "Computer Science" }, to: { id: "d-2", name: "Law" } });
    expect(items).toEqual([{ field: "department", from: "Computer Science", to: "Law" }]);
    expect(describeItems(items)).toBe("Department: Computer Science → Law");
    expect(JSON.stringify(items)).not.toMatch(/d-1|d-2/);
  });

  it("a missing side is 'none', and an ID with no name is not shown as the name", () => {
    expect(describeItems(activityDetailItems("DEPARTMENT_CHANGED", { from: null, to: { id: "d-2", name: "Law" } }))).toBe("Department: (none) → Law");
    expect(describeItems(activityDetailItems("DEPARTMENT_CHANGED", { from: { id: "d-1", name: "Law" }, to: { id: "d-2", name: null } }))).toBe("Department: Law → (none)");
  });

  it("a profile update lists each changed field from and to", () => {
    const items = activityDetailItems("PROFILE_UPDATED", { changes: { phone: { from: "012", to: "098" }, address: { from: null, to: "Battambang" } } });
    expect(items).toEqual([{ field: "phone", from: "012", to: "098" }, { field: "address", from: null, to: "Battambang" }]);
  });

  it("registrations and section changes show the course, section and term, not IDs", () => {
    const base = { registrationId: "r-1", sectionId: "s-1", courseCode: "CS101", sectionCode: "A", termCode: "2027-S1" };
    expect(describeItems(activityDetailItems("REGISTRATION_ADDED", { ...base, source: "ADMIN" }))).toBe("Course: CS101; Section: A; Term: 2027-S1; Made by: ADMIN");
    const changed = activityDetailItems("SECTION_CHANGED", { note: "Tuesdays", before: { ...base }, after: { ...base, sectionCode: "B" } });
    expect(describeItems(changed)).toBe("Course: CS101; Section: A → B; Term: 2027-S1; Note: Tuesdays");
    expect(JSON.stringify(changed)).not.toMatch(/r-1|s-1/);
  });

  it("a creation record shows the EduSchedule ID and the University ID; an older one shows the ID it was made with", () => {
    expect(describeItems(activityDetailItems("STUDENT_CREATED", { systemStudentId: "EDU-BBU-2026-000001", universityStudentId: "UNI-1", studentType: "BBU", departmentId: "d-1", departmentName: "Law" }))).toBe("Student ID: EDU-BBU-2026-000001; University student ID: UNI-1; Type: BBU; Department: Law");
    expect(describeItems(activityDetailItems("STUDENT_CREATED", { systemStudentId: "EDU-EXT-2026-000001", universityStudentId: null, studentType: "EXTERNAL" }))).toBe("Student ID: EDU-EXT-2026-000001; Type: EXTERNAL");
  });

  it("creation, suspension and sessions read plainly; secrets never appear", () => {
    expect(describeItems(activityDetailItems("STUDENT_CREATED", { studentCode: "EXT-2026-0001", studentType: "EXTERNAL", departmentId: "d-1", departmentName: "Law" }))).toBe("Student ID: EXT-2026-0001; Type: EXTERNAL; Department: Law");
    expect(describeItems(activityDetailItems("ACCOUNT_SUSPENDED", { note: "n", sessionsRevoked: 2 }))).toBe("Note: n; Sessions revoked: 2");
    expect(activityDetailItems("PASSWORD_RESET", {})).toEqual([]);
    expect(describeItems(activityDetailItems("SESSION_REVOKED", { sessionsRevoked: 0, password: "x" }))).toBe("Sessions revoked: 0");
  });

  it("an unknown shape falls back to key: value lines without database keys or secrets", () => {
    const items = activityDetailItems("PASSWORD_RESET", { reasonText: "x", studentId: "s-1", nested: { departmentId: "d-1", ok: "yes" }, token: "t" });
    expect(describeItems(items)).toBe("reasonText: x; nested.ok: yes");
  });
});
