import { describe, expect, it } from "vitest";
import {
  attentionHref,
  attentionItems,
  recentDays,
  registrationBanner,
  seatRows,
  sumOf,
  topCourses,
  topDepartments,
  weekOf,
  type DashboardSection,
  type DashboardTerm,
} from "@/features/dashboard/rules";

const NOW = new Date("2027-01-05T03:00:00.000Z");
const TODAY = "2027-01-05";
const at = (days: number) => new Date(NOW.getTime() + days * 86_400_000);

const term = (id: string, over: Partial<DashboardTerm> = {}): DashboardTerm => ({
  id,
  code: id.toUpperCase(),
  nameEn: id,
  nameKm: null,
  startDate: "2027-01-01",
  endDate: "2027-05-01",
  registrationOpensAt: at(-10),
  registrationClosesAt: at(10),
  ...over,
});

const section = (id: string, over: Partial<DashboardSection> = {}): DashboardSection => ({
  id,
  sectionCode: "A",
  status: "PUBLISHED",
  capacity: 10,
  active: 5,
  hasInstructor: true,
  termId: "now",
  course: { code: id.toUpperCase(), titleEn: id, titleKm: null },
  meetings: [{ day: 1, startTime: "08:00", endTime: "09:30", room: null, building: null }],
  ...over,
});

describe("recentDays", () => {
  it("has a point for every day, ends today, and its last running figure is the number there is now", () => {
    const points = recentDays([{ day: "2027-01-03", registrations: 3, cancellations: 1 }, { day: TODAY, registrations: 1, cancellations: 0 }], TODAY, 4, 20);
    expect(points).toEqual([
      { day: "2027-01-02", registrations: 0, cancellations: 0, active: 17 },
      { day: "2027-01-03", registrations: 3, cancellations: 1, active: 19 },
      { day: "2027-01-04", registrations: 0, cancellations: 0, active: 19 },
      { day: TODAY, registrations: 1, cancellations: 0, active: 20 },
    ]);
    expect(sumOf(points, "registrations")).toBe(4);
    expect(sumOf(points, "cancellations")).toBe(1);
  });
});

describe("registrationBanner", () => {
  it("shows the open term that closes first, and counts the other open ones", () => {
    const banner = registrationBanner([term("late", { registrationClosesAt: at(30) }), term("soon", { registrationOpensAt: at(-15), registrationClosesAt: at(4.5) }), term("future", { registrationOpensAt: at(1) })], NOW);
    expect(banner).toMatchObject({ state: "OPEN", term: { id: "soon" }, daysLeft: 5, elapsedPercent: 77, others: 1 });
  });

  it("with none open, shows the next one to open; closing is exact to the moment", () => {
    const closed = term("closed", { registrationClosesAt: NOW });
    expect(registrationBanner([closed, term("b", { registrationOpensAt: at(9), registrationClosesAt: at(20) }), term("a", { registrationOpensAt: at(3), registrationClosesAt: at(20) })], NOW)).toMatchObject({ state: "UPCOMING", term: { id: "a" }, daysLeft: 3 });
    expect(registrationBanner([closed], NOW)).toEqual({ state: "NONE" });
    expect(registrationBanner([], NOW)).toEqual({ state: "NONE" });
  });
});

describe("the seats and the week of one term", () => {
  const sections = [
    section("b", { active: 9 }),
    section("a", { active: 10 }),
    section("draft", { status: "DRAFT" }),
    section("other", { termId: "next" }),
    section("c", { active: 0, meetings: [{ day: 3, startTime: "13:00", endTime: "15:00", room: "1", building: null }, { day: 1, startTime: "07:00", endTime: "08:00", room: null, building: null }] }),
  ];

  it("lists only its published sections, the fullest first", () => {
    expect(seatRows(sections, "now").map((r) => [r.id, r.percent, r.seats])).toEqual([["a", 100, "FULL"], ["b", 90, "NEARLY_FULL"], ["c", 0, "EMPTY"]]);
  });

  it("puts each class on its day, in time order, and keeps the empty days", () => {
    const week = weekOf(sections, "now");
    expect(week.map((d) => d.classes.length)).toEqual([3, 0, 1, 0, 0, 0, 0]);
    expect(week[0]!.classes.map((c) => c.section.id)).toEqual(["c", "a", "b"]);
  });
});

describe("the course columns and the department ring", () => {
  it("keeps the six busiest courses, in the order of their codes", () => {
    const row = (code: string, bbu: number, external = 0) => ({ code, titleEn: code, titleKm: null, bbu, external });
    const rows = [row("G", 1), row("F", 2), row("E", 0, 3), row("D", 0), row("C", 5), row("B", 6), row("A", 1, 6)];
    expect(topCourses(rows).map((r) => r.code)).toEqual(["A", "B", "C", "E", "F", "G"]);
    expect(topCourses([])).toEqual([]);
  });

  it("names the largest departments and adds up the rest, without losing a student", () => {
    const row = (name: string | null, students: number) => ({ name, students });
    const five = [row("a", 5), row(null, 4), row("b", 3), row("c", 2), row("d", 1), row("nobody", 0)];
    expect(topDepartments(five)).toEqual({ named: five.slice(0, 5), others: 0 }); // a lone fifth is named, not hidden
    const six = topDepartments([...five, row("e", 1)]);
    expect(six.named.map((r) => r.name)).toEqual(["a", null, "b", "c"]);
    expect(six.others).toBe(2);
  });
});

describe("attentionItems", () => {
  const terms = [term("now"), term("next", { startDate: "2027-06-01", endDate: "2027-09-01", registrationOpensAt: at(60), registrationClosesAt: at(90) }), term("past", { startDate: "2026-06-01", endDate: "2027-01-04" })];
  const items = (sections: DashboardSection[], newAccounts = 0) => attentionItems({ sections, terms, now: NOW, today: TODAY, newAccounts });

  it("is empty when all is well", () => {
    expect(items([section("a")])).toEqual([]);
  });

  it("names every kind, the most urgent first", () => {
    const found = items(
      [section("full", { active: 10 }), section("nearly", { active: 9 }), section("draft", { status: "DRAFT", meetings: [], hasInstructor: false, active: 0 }), section("notime", { meetings: [] }), section("nobody", { hasInstructor: false }), section("empty", { active: 0 })],
      2,
    );
    // A draft is unfinished by definition: it is not also listed as having no schedule, instructor or students.
    expect(found.map((i) => [i.kind, i.count, i.sections.map((s) => s.id)])).toEqual([
      ["FULL", 1, ["full"]],
      ["NEARLY_FULL", 1, ["nearly"]],
      ["DRAFT", 1, ["draft"]],
      ["UNSCHEDULED", 1, ["notime"]],
      ["NO_INSTRUCTOR", 1, ["nobody"]],
      ["EMPTY", 1, ["empty"]],
      ["NEW_ACCOUNTS", 2, []],
    ]);
  });

  it("ignores terms that are over, and an empty section whose registration has not opened", () => {
    expect(items([section("old", { termId: "past", active: 10 }), section("early", { termId: "next", active: 0 })])).toEqual([]);
  });

  it("leads to the section, to the filtered report, or to the list", () => {
    const href = (sections: DashboardSection[]) => attentionHref(items(sections)[0]!);
    expect(href([section("x", { active: 10 })])).toBe("/admin/sections/x/roster");
    expect(href([section("x", { status: "DRAFT" })])).toBe("/admin/sections/x");
    expect(href([section("x", { active: 10 }), section("y", { active: 10 })])).toBe("/admin/reports?term=now&flag=FULL");
    expect(href([section("x", { status: "DRAFT" }), section("y", { status: "DRAFT" })])).toBe("/admin/sections?term=now");
    expect(href([section("x", { active: 10 }), section("y", { active: 10, termId: "next" })])).toBe("/admin/sections");
    expect(attentionHref(items([], 1)[0]!)).toBe("/admin/students");
  });
});
