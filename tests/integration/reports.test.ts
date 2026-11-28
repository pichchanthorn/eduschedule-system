import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { CatalogError } from "@/features/catalog/errors";
import { getAdminOverview } from "@/features/catalog/overview";
import { cancelSection } from "@/features/catalog/sections";
import { adminCancelRegistration, adminChangeSection, adminRegisterStudent } from "@/features/registration/admin";
import { cancelMyRegistration, registerForSection } from "@/features/registration/registrations";
import { parseReportQuery, scopeOf, type ReportScope } from "@/features/reports/filters";
import {
  getCourseSummary,
  getDepartmentDistribution,
  getReport,
  getReportFilterOptions,
  getReportSummary,
  getSectionReport,
  getStatusBreakdown,
  getTermComparison,
  getTrendReport,
  getTypeDistribution,
  listSectionReportRows,
} from "@/features/reports/reports";
import { prisma } from "@/server/db";
import { assertConnectedToTestDatabase } from "../support/db-name";
import {
  createAdmin,
  createCourse,
  createSection,
  createStudent,
  createTerm,
  fixedClock,
  NOW,
  resetRegistrationData,
  T1_CLOSES,
  T1_OPENS,
} from "../support/registration-fixtures";

// Real PostgreSQL. The reports only count, so every figure here is worked out by hand from a small, realistic scenario that is
// built through the real registration functions (student, administrator, Change Section, cancel, section cancellation).

const ctx = { clock: fixedClock(NOW) };
const clock = fixedClock(NOW);

interface World {
  admin: string;
  t1: string;
  t2: string;
  c1: string;
  c2: string;
  c3: string;
  d1: string;
  d2: string;
  secA: string;
  secB: string;
  secC: string;
  secD: string;
  secX: string;
  secDraft: string;
  secE: string;
}
let w: World;

beforeAll(async () => {
  await assertConnectedToTestDatabase(prisma);
});

async function buildScenario(): Promise<World> {
  await resetRegistrationData();
  await prisma.$executeRawUnsafe('TRUNCATE TABLE "department" CASCADE');
  const admin = await createAdmin("adm1");
  const d1 = await prisma.department.create({ data: { name: "Computer Science" } });
  const d2 = await prisma.department.create({ data: { name: "Business" } });
  await prisma.department.create({ data: { name: "Empty Department" } });
  // Five students: s1, s3 and b2 are in Computer Science, b1 in Business, s2 in none. b1 and b2 are BBU students.
  await createStudent("s1");
  await createStudent("s2");
  await createStudent("s3");
  await createStudent("b1", { bbuVerifiedById: admin.id });
  await createStudent("b2", { bbuVerifiedById: admin.id });
  await prisma.user.update({ where: { id: "s1" }, data: { departmentId: d1.id } });
  await prisma.user.update({ where: { id: "s3" }, data: { departmentId: d1.id } });
  await prisma.user.update({ where: { id: "b2" }, data: { departmentId: d1.id } });
  await prisma.user.update({ where: { id: "b1" }, data: { departmentId: d2.id } });

  const c1 = await createCourse("C-1");
  const c2 = await createCourse("C-2");
  const c3 = await createCourse("C-3");
  const t1 = await createTerm("T-1", T1_OPENS, T1_CLOSES, "2027-01-10"); // registration is open at NOW
  const t2 = await createTerm("T-2", new Date("2026-01-01T01:00:00.000Z"), new Date("2026-02-01T10:00:00.000Z"), "2026-03-01"); // closed
  const secA = await createSection({ courseId: c1.id, termId: t1.id, sectionCode: "A", capacity: 10 });
  const secB = await createSection({ courseId: c1.id, termId: t1.id, sectionCode: "B", capacity: 2 });
  const secC = await createSection({ courseId: c2.id, termId: t1.id, sectionCode: "A", capacity: 10 });
  const secD = await createSection({ courseId: c3.id, termId: t1.id, sectionCode: "A", capacity: 1 });
  const secX = await createSection({ courseId: c2.id, termId: t1.id, sectionCode: "X", capacity: 5 });
  const secDraft = await createSection({ courseId: c3.id, termId: t1.id, sectionCode: "Z", capacity: 5, status: "DRAFT" });
  const secE = await createSection({ courseId: c1.id, termId: t2.id, sectionCode: "A", capacity: 4 });

  const reg = (student: string, sectionId: string) => registerForSection(student, { sectionId }, ctx);
  await reg("s1", secA.id);
  await reg("s1", secC.id);
  await reg("s2", secB.id);
  await reg("s2", secD.id); // D has one seat: now full
  const s3a = await reg("s3", secA.id);
  await cancelMyRegistration("s3", s3a.id, ctx); // cancelled by the student
  await reg("s3", secC.id);
  const b1a = await adminRegisterStudent(admin.id, { studentId: "b1", sectionId: secA.id }, ctx);
  await adminChangeSection(admin.id, b1a.id, { newSectionId: secB.id, reason: "OTHER" }, ctx); // moved: A -> B (B is now full)
  const b2c = await reg("b2", secC.id);
  await adminCancelRegistration(admin.id, b2c.id, ctx); // cancelled by an administrator
  await reg("b2", secX.id);
  await reg("s2", secX.id);
  await cancelSection(admin.id, secX.id, { clock }); // both registrations in X are cancelled with the section
  await reg("b2", secA.id);
  await prisma.user.update({ where: { id: "b2" }, data: { accountStatus: "SUSPENDED", suspendedAt: NOW, suspendedById: admin.id, suspensionReason: "OTHER" } });
  // Another term: one active registration (written directly: its window is closed).
  await prisma.registration.create({
    data: { studentId: "s1", sectionId: secE.id, courseId: c1.id, termId: t2.id, status: "ACTIVE", source: "STUDENT", registeredById: "s1", registeredAt: NOW },
  });

  return {
    admin: admin.id, t1: t1.id, t2: t2.id, c1: c1.id, c2: c2.id, c3: c3.id, d1: d1.id, d2: d2.id,
    secA: secA.id, secB: secB.id, secC: secC.id, secD: secD.id, secX: secX.id, secDraft: secDraft.id, secE: secE.id,
  };
}

// The shared setup empties the users before every test, so the scenario is rebuilt each time; it is small.
beforeEach(async () => {
  w = await buildScenario();
});

const scope = (over: Partial<ReportScope> = {}): ReportScope => ({ termId: w.t1, type: null, department: null, course: null, ...over });

describe("authorization: administrators only, checked in the database", () => {
  it("refuses a student, an unknown account and an administrator with a temporary password", async () => {
    await prisma.user.update({ where: { id: "adm1" }, data: { mustChangePassword: true } });
    for (const actor of ["s1", "b1", "nobody", "adm1"]) {
      await expect(getReportSummary(actor, scope())).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    await prisma.user.update({ where: { id: "adm1" }, data: { mustChangePassword: false } });
    await expect(getReportSummary("adm1", scope())).resolves.toBeDefined();
  });

  it("every exported report function refuses a student", async () => {
    const calls: Promise<unknown>[] = [
      getReportFilterOptions("s1"),
      getReportSummary("s1", scope()),
      getTermComparison("s1", scope()),
      getCourseSummary("s1", scope()),
      getSectionReport("s1", scope(), parseReportQuery({}).table),
      listSectionReportRows("s1", scope(), parseReportQuery({}).table),
      getTypeDistribution("s1", scope()),
      getDepartmentDistribution("s1", scope()),
      getStatusBreakdown("s1", scope()),
      getTrendReport("s1", scope()),
      getReport("s1", parseReportQuery({})),
    ];
    for (const result of await Promise.allSettled(calls)) {
      expect(result.status).toBe("rejected");
      expect(((result as PromiseRejectedResult).reason as CatalogError).code).toBe("FORBIDDEN");
    }
  });
});

describe("summary for one term", () => {
  it("counts students, registrations, seats and cancellations as worked out by hand", async () => {
    const { summary, attention } = await getReportSummary(w.admin, scope());
    expect(summary).toEqual({
      students: 5,
      registeredStudents: 5,
      participationPercent: 100,
      activeRegistrations: 7,
      cancelledRegistrations: 4, // s3 in A, b2 in C, and the two registrations in the cancelled section X
      newRegistrations: 11,
      cancellationPercent: 36.3, // 4 of 11, rounded down
      publishedSections: 4, // A, B, C, D: X is cancelled and Z is a draft
      capacity: 23,
      filledSeats: 7,
      seatsLeft: 16,
      utilizationPercent: 30.4,
      groupSeatsPercent: null,
      suspendedRegistered: 1, // b2
    });
    expect(attention).toEqual({ full: 2, nearlyFull: 0, available: 2, empty: 0, unscheduled: 4 });
  });

  it("new registrations minus cancellations is always the number of active registrations", async () => {
    const { summary } = await getReportSummary(w.admin, scope());
    expect(summary.newRegistrations - summary.cancelledRegistrations).toBe(summary.activeRegistrations);
    const all = (await getReportSummary(w.admin, scope({ termId: null }))).summary;
    expect(all.newRegistrations - all.cancelledRegistrations).toBe(all.activeRegistrations);
  });

  it("another term has its own numbers, and an empty scope is all zeros without dividing by zero", async () => {
    const t2 = (await getReportSummary(w.admin, scope({ termId: w.t2 }))).summary;
    expect(t2).toMatchObject({ activeRegistrations: 1, cancelledRegistrations: 0, publishedSections: 1, capacity: 4, filledSeats: 1, utilizationPercent: 25, registeredStudents: 1 });
    const none = (await getReportSummary(w.admin, scope({ termId: "no-such-term" }))).summary;
    expect(none).toMatchObject({ activeRegistrations: 0, cancelledRegistrations: 0, publishedSections: 0, capacity: 0, filledSeats: 0, registeredStudents: 0 });
    expect(none.utilizationPercent).toBeNull();
    expect(none.cancellationPercent).toBeNull();
    expect(none.participationPercent).toBe(0); // 0 of 5 students
  });

  it("all terms together match the dashboard's totals", async () => {
    const { summary } = await getReportSummary(w.admin, scope({ termId: null }));
    const overview = await getAdminOverview(w.admin, { clock });
    expect(summary.activeRegistrations).toBe(overview.activeRegistrations);
    expect(summary.filledSeats).toBe(overview.seats.filled);
    expect(summary.capacity).toBe(overview.seats.capacity);
    expect(summary.publishedSections).toBe(overview.sections.published);
    expect(summary.students).toBe(overview.students.total);
  });
});

describe("student filters", () => {
  it("BBU: only BBU registrations are counted, but a section is as full as it really is", async () => {
    const { summary } = await getReportSummary(w.admin, scope({ type: "BBU" }));
    expect(summary).toMatchObject({ students: 2, registeredStudents: 2, activeRegistrations: 2, cancelledRegistrations: 2, filledSeats: 7, capacity: 23, utilizationPercent: 30.4, groupSeatsPercent: 8.6, suspendedRegistered: 1 });
    const rows = (await getSectionReport(w.admin, scope({ type: "BBU" }), parseReportQuery({}).table)).rows;
    const byCode = (course: string, section: string) => rows.find((r) => r.courseCode === course && r.sectionCode === section)!;
    expect(byCode("C-1", "A")).toMatchObject({ active: 2, activeInGroup: 1 }); // s1 and b2: one is BBU
    expect(byCode("C-1", "B")).toMatchObject({ active: 2, activeInGroup: 1, status: "FULL" });
  });

  it("External: the rest", async () => {
    const { summary } = await getReportSummary(w.admin, scope({ type: "EXTERNAL" }));
    expect(summary).toMatchObject({ students: 3, registeredStudents: 3, activeRegistrations: 5, cancelledRegistrations: 2, suspendedRegistered: 0 });
  });

  it("current department: a department, and 'none'", async () => {
    const cs = (await getReportSummary(w.admin, scope({ department: w.d1 }))).summary;
    expect(cs).toMatchObject({ students: 3, registeredStudents: 3, activeRegistrations: 4, cancelledRegistrations: 3 });
    const none = (await getReportSummary(w.admin, scope({ department: "none" }))).summary;
    expect(none).toMatchObject({ students: 1, registeredStudents: 1, activeRegistrations: 2, cancelledRegistrations: 1 });
    const both = (await getReportSummary(w.admin, scope({ department: w.d1, type: "BBU" }))).summary;
    expect(both).toMatchObject({ students: 1, activeRegistrations: 1, cancelledRegistrations: 2 }); // b2 only
  });

  it("a course filter narrows the registrations and the sections", async () => {
    const { summary } = await getReportSummary(w.admin, scope({ course: w.c1 }));
    expect(summary).toMatchObject({ activeRegistrations: 4, cancelledRegistrations: 1, publishedSections: 2, capacity: 12, filledSeats: 4 });
  });
});

describe("sections", () => {
  it("lists published sections with seats left, percent and a status, and never a draft or cancelled section", async () => {
    const page = await getSectionReport(w.admin, scope(), parseReportQuery({}).table);
    expect(page.total).toBe(4);
    expect(page.rows.map((r) => [r.courseCode, r.sectionCode, r.capacity, r.active, r.seatsLeft, r.utilizationPercent, r.status, r.scheduled])).toEqual([
      ["C-1", "A", 10, 2, 8, 20, "AVAILABLE", false],
      ["C-1", "B", 2, 2, 0, 100, "FULL", false],
      ["C-2", "A", 10, 2, 8, 20, "AVAILABLE", false],
      ["C-3", "A", 1, 1, 0, 100, "FULL", false],
    ]);
  });

  it("the nearly-full line is exact: 9 of 10 is nearly full, 8 of 10 is not", async () => {
    const extra = await createCourse("C-9");
    const nine = await createSection({ courseId: extra.id, termId: w.t1, sectionCode: "N", capacity: 10 });
    for (let i = 0; i < 9; i += 1) {
      await createStudent(`n${i}`);
      await prisma.registration.create({ data: { studentId: `n${i}`, sectionId: nine.id, courseId: extra.id, termId: w.t1, status: "ACTIVE", source: "STUDENT", registeredById: `n${i}`, registeredAt: NOW } });
    }
    const rows = (await getSectionReport(w.admin, scope({ course: extra.id }), parseReportQuery({}).table)).rows;
    expect(rows[0]).toMatchObject({ active: 9, status: "NEARLY_FULL", utilizationPercent: 90 });
    await prisma.registration.deleteMany({ where: { studentId: "n8" } });
    expect((await getSectionReport(w.admin, scope({ course: extra.id }), parseReportQuery({}).table)).rows[0]).toMatchObject({ active: 8, status: "AVAILABLE" });
  });

  it("flags empty and unscheduled sections", async () => {
    const empty = await createCourse("C-E");
    const sec = await createSection({ courseId: empty.id, termId: w.t1, sectionCode: "E", capacity: 5 });
    await prisma.sectionMeeting.create({ data: { sectionId: sec.id, dayOfWeek: 2, startTime: new Date("1970-01-01T09:00:00Z"), endTime: new Date("1970-01-01T10:00:00Z") } });
    const { attention } = await getReportSummary(w.admin, scope());
    expect(attention).toEqual({ full: 2, nearlyFull: 0, available: 2, empty: 1, unscheduled: 4 }); // the new section is empty but scheduled
    const page = await getSectionReport(w.admin, scope(), parseReportQuery({ flag: "EMPTY" }).table);
    expect(page.rows.map((r) => r.courseCode)).toEqual(["C-E"]);
    expect((await getSectionReport(w.admin, scope(), parseReportQuery({ flag: "UNSCHEDULED" }).table)).total).toBe(4);
    expect((await getSectionReport(w.admin, scope(), parseReportQuery({ flag: "FULL" }).table)).total).toBe(2);
  });

  it("sorts, pages and clamps the page number", async () => {
    const byUtil = await getSectionReport(w.admin, scope(), parseReportQuery({ sort: "utilization", dir: "desc" }).table);
    expect(byUtil.rows[0]!.utilizationPercent).toBe(100);
    expect(byUtil.rows.at(-1)!.utilizationPercent).toBe(20);
    const bySeats = await getSectionReport(w.admin, scope(), parseReportQuery({ sort: "seatsLeft" }).table);
    expect(bySeats.rows.map((r) => r.seatsLeft)).toEqual([0, 0, 8, 8]);
    const paged = await getSectionReport(w.admin, scope(), { ...parseReportQuery({}).table, pageSize: 10, page: 99 });
    expect(paged).toMatchObject({ page: 1, pageCount: 1, total: 4 });
    const all = await listSectionReportRows(w.admin, scope(), parseReportQuery({}).table);
    expect(all).toHaveLength(4);
  });
});

describe("terms and courses", () => {
  it("compares every term, whatever term is selected", async () => {
    const rows = await getTermComparison(w.admin, scope(), { clock });
    const t1 = rows.find((r) => r.term.id === w.t1)!;
    const t2 = rows.find((r) => r.term.id === w.t2)!;
    expect(t1).toMatchObject({ publishedSections: 4, capacity: 23, filledSeats: 7, utilizationPercent: 30.4, active: 7, cancelled: 4, registeredStudents: 5, activeBbu: 2, activeExternal: 5 });
    expect(t2).toMatchObject({ publishedSections: 1, capacity: 4, filledSeats: 1, utilizationPercent: 25, active: 1, cancelled: 0, registeredStudents: 1, activeBbu: 0, activeExternal: 1 });
    expect(t1.term.windowState).toBe("OPEN");
    expect(t2.term.windowState).toBe("CLOSED");
    expect(rows.map((r) => r.term.code)).toEqual(["T-1", "T-2"]); // newest first (T-1 starts 2027-01-10)
  });

  it("summarises each course that has a published section in scope, with the BBU/External split", async () => {
    const rows = await getCourseSummary(w.admin, scope());
    expect(rows.map((r) => [r.code, r.sections, r.capacity, r.filledSeats, r.utilizationPercent, r.active, r.cancelled, r.activeBbu, r.activeExternal])).toEqual([
      ["C-1", 2, 12, 4, 33.3, 4, 1, 2, 2],
      ["C-2", 1, 10, 2, 20, 2, 3, 0, 2], // X is cancelled, but its cancelled registrations are history that still counts
      ["C-3", 1, 1, 1, 100, 1, 0, 0, 1],
    ]);
  });
});

describe("student type and department", () => {
  it("BBU against External, even when a type filter is on (the filter would hide the comparison)", async () => {
    const expected = [
      { type: "BBU", students: 2, registeredStudents: 2, active: 2, cancelled: 2 },
      { type: "EXTERNAL", students: 3, registeredStudents: 3, active: 5, cancelled: 2 },
    ];
    expect(await getTypeDistribution(w.admin, scope())).toEqual(expected);
    expect(await getTypeDistribution(w.admin, scope({ type: "BBU" }))).toEqual(expected);
  });

  it("by current department with 'No department', skipping departments nobody is in", async () => {
    const rows = await getDepartmentDistribution(w.admin, scope());
    expect(rows.map((r) => [r.name, r.students, r.registeredStudents, r.activeRegistrations, r.cancelled])).toEqual([
      ["Computer Science", 3, 3, 4, 3],
      [null, 1, 1, 2, 1],
      ["Business", 1, 1, 1, 0],
    ]);
    // A department filter does not hide the comparison either.
    expect((await getDepartmentDistribution(w.admin, scope({ department: w.d2 }))).length).toBe(3);
    // A department change moves the student's registrations to the new department (current department only).
    await prisma.user.update({ where: { id: "s2" }, data: { departmentId: w.d2 } });
    const after = await getDepartmentDistribution(w.admin, scope());
    expect(after.find((r) => r.name === "Business")).toMatchObject({ students: 2, activeRegistrations: 3 });
    expect(after.find((r) => r.name === null)).toBeUndefined();
  });
});

describe("active against cancelled", () => {
  it("separates who cancelled, treats a section change as a move, and splits self-service from administrator-made registrations", async () => {
    expect(await getStatusBreakdown(w.admin, scope())).toEqual({
      active: 7,
      cancelledByStudent: 1,
      cancelledByAdmin: 1, // b2 in C (the administrator's section change is not here)
      cancelledBySection: 2,
      moved: 1, // b1: A -> B
      newBySelfService: 10,
      newByAdmin: 1, // b1's registration in A (its replacement in B is not new)
    });
  });
});

describe("registration trend", () => {
  it("counts new registrations and real cancellations per Cambodia day; the running total is the active count", async () => {
    const trend = await getTrendReport(w.admin, scope(), { clock });
    expect(trend.granularity).toBe("DAY");
    const day = trend.points.find((p) => p.key === "2027-01-05")!; // 03:00 UTC is 10:00 in Cambodia
    expect(day).toMatchObject({ registrations: 11, cancellations: 4, net: 7, running: 7 });
    expect(trend.points.at(-1)!.running).toBe(7);
  });

  it("draws the term's registration window up to today and marks its days", async () => {
    const trend = await getTrendReport(w.admin, scope(), { clock });
    // T-1's window opened on 2026-12-01 (08:00 Cambodia) and closes on 2027-01-20, which is after "today" (2027-01-05).
    expect(trend.windowOpensDay).toBe("2026-12-01");
    expect(trend.windowClosesDay).toBeNull();
    expect(trend.points[0]!.key).toBe("2026-12-01");
    expect(trend.points.at(-1)!.key).toBe("2027-01-05");
  });

  it("puts an instant on the right Cambodia day at midnight: 16:59:59 UTC is still the 5th, 17:00:00 UTC is the 6th", async () => {
    await prisma.registration.updateMany({ where: { studentId: "s1", termId: w.t1, sectionId: w.secA }, data: { registeredAt: new Date("2027-01-05T16:59:59.000Z") } });
    await prisma.registration.updateMany({ where: { studentId: "s1", termId: w.t1, sectionId: w.secC }, data: { registeredAt: new Date("2027-01-05T17:00:00.000Z") } });
    const trend = await getTrendReport(w.admin, scope({ course: w.c1 }), { clock });
    expect(trend.points.find((p) => p.key === "2027-01-05")!.registrations).toBeGreaterThanOrEqual(1);
    const c2 = await getTrendReport(w.admin, scope({ course: w.c2 }), { clock });
    expect(c2.points.find((p) => p.key === "2027-01-06")).toMatchObject({ registrations: 1 }); // s1's C-2 registration at 17:00:00 UTC
    expect(c2.points.find((p) => p.key === "2027-01-05")!.registrations).toBeGreaterThanOrEqual(1);
  });

  it("all terms: no window markers, and no future days", async () => {
    const trend = await getTrendReport(w.admin, scope({ termId: null }), { clock });
    expect(trend.windowOpensDay).toBeNull();
    expect(trend.points.at(-1)!.running).toBe(8);
  });
});

describe("getReport: the whole page in one call", () => {
  it("picks the running or next term by default, 'all' on request, and ignores an unknown term", async () => {
    // At NOW (2027-01-05) T-1 starts on 2027-01-10 (the next to start) and T-2 ended long ago: T-1 is the default.
    expect((await getReport(w.admin, parseReportQuery({}), { clock })).term?.code).toBe("T-1");
    expect((await getReport(w.admin, parseReportQuery({ term: w.t2 }), { clock })).term?.code).toBe("T-2");
    const everything = await getReport(w.admin, parseReportQuery({ term: "all" }), { clock });
    expect(everything.selection).toBe("ALL");
    expect(everything.term).toBeNull();
    expect(everything.summary.activeRegistrations).toBe(8);
    expect((await getReport(w.admin, parseReportQuery({ term: "bogus" }), { clock })).term?.code).toBe("T-1");
  });

  it("returns the same numbers as the individual reports", async () => {
    const report = await getReport(w.admin, parseReportQuery({}), { clock });
    expect(report.summary).toEqual((await getReportSummary(w.admin, scope())).summary);
    expect(report.termComparison).toEqual(await getTermComparison(w.admin, scope(), { clock }));
    expect(report.courses).toEqual(await getCourseSummary(w.admin, scope()));
    expect(report.types).toEqual(await getTypeDistribution(w.admin, scope()));
    expect(report.departments).toEqual(await getDepartmentDistribution(w.admin, scope()));
    expect(report.status).toEqual(await getStatusBreakdown(w.admin, scope()));
    expect(report.trend).toEqual(await getTrendReport(w.admin, scope(), { clock }));
    expect(report.sections.total).toBe(4);
    expect(report.scope).toEqual(scopeOf(parseReportQuery({}), w.t1));
  });

  it("with no term at all everything is empty, and nothing throws", async () => {
    await resetRegistrationData();
    const report = await getReport(w.admin, parseReportQuery({}), { clock });
    expect(report.selection).toBeNull();
    expect(report.term).toBeNull();
    expect(report.summary).toMatchObject({ activeRegistrations: 0, publishedSections: 0, capacity: 0, utilizationPercent: null });
    expect(report.termComparison).toEqual([]);
    expect(report.courses).toEqual([]);
    expect(report.sections).toMatchObject({ rows: [], total: 0, page: 1, pageCount: 1 });
    expect(report.trend.points).toEqual([]);
  });
});

describe("safety", () => {
  it("filter values are bound parameters: text that looks like SQL matches nothing and changes nothing", async () => {
    const evil = "'; DROP TABLE section; --";
    for (const over of [{ termId: evil }, { course: evil }, { department: evil }, { termId: evil, course: evil, department: evil }]) {
      const { summary } = await getReportSummary(w.admin, scope(over));
      expect(summary.activeRegistrations).toBe(0);
      await getCourseSummary(w.admin, scope(over));
      await getTrendReport(w.admin, scope(over), { clock });
      await getDepartmentDistribution(w.admin, scope(over));
    }
    expect(await prisma.section.count()).toBe(7);
    expect(await prisma.registration.count()).toBeGreaterThan(0);
  });

  it("an unknown student type is ignored, not passed to the database", async () => {
    const bad = { ...scope(), type: "ROBOT" as unknown as "BBU" };
    await expect(getReportSummary(w.admin, bad)).resolves.toMatchObject({ summary: { activeRegistrations: 7 } });
  });

  it("the reports never write: nothing changes after running every one of them", async () => {
    const before = { registrations: await prisma.registration.count(), users: await prisma.user.count(), sections: await prisma.section.count() };
    await getReport(w.admin, parseReportQuery({ term: "all" }), { clock });
    await getReport(w.admin, parseReportQuery({}), { clock });
    expect({ registrations: await prisma.registration.count(), users: await prisma.user.count(), sections: await prisma.section.count() }).toEqual(before);
  });
});

describe("filter choices", () => {
  it("lists every term (newest first), every department (including empty ones) and every course", async () => {
    const options = await getReportFilterOptions(w.admin, { clock });
    expect(options.terms.map((t) => t.code)).toEqual(["T-1", "T-2"]);
    expect(options.terms[0]).toMatchObject({ startDate: "2027-01-10", windowState: "OPEN" });
    expect(options.departments.map((d) => d.name)).toEqual(["Business", "Computer Science", "Empty Department"]);
    expect(options.courses.map((c) => c.code)).toEqual(["C-1", "C-2", "C-3"]);
  });
});
