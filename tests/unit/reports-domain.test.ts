import { describe, expect, it } from "vitest";
import {
  buildTrend,
  daysBetween,
  defaultReportTerm,
  NEARLY_FULL_PERCENT,
  percentOf,
  resolveTermSelection,
  seatsLeft,
  seatStatus,
  TREND_DAILY_MAX_DAYS,
  TREND_MAX_POINTS,
  type ReportTermChoice,
} from "@/domain/reports";

describe("percentOf", () => {
  it("is exact for whole results and rounds DOWN to one decimal", () => {
    expect(percentOf(57, 100)).toBe(57);
    expect(percentOf(1, 3)).toBe(33.3);
    expect(percentOf(2, 3)).toBe(66.6); // not 66.7: a report never overstates
    expect(percentOf(199, 200)).toBe(99.5);
    expect(percentOf(999, 1000)).toBe(99.9);
    expect(percentOf(200, 200)).toBe(100);
    expect(percentOf(0, 50)).toBe(0);
  });

  it("is null, not NaN or 0, when there is nothing to divide by or the input is not a count", () => {
    expect(percentOf(0, 0)).toBeNull();
    expect(percentOf(5, 0)).toBeNull();
    expect(percentOf(5, -1)).toBeNull();
    expect(percentOf(-1, 10)).toBeNull();
    expect(percentOf(Number.NaN, 10)).toBeNull();
    expect(percentOf(1, Number.POSITIVE_INFINITY)).toBeNull();
  });
});

describe("seatStatus", () => {
  it("uses 90% as the nearly-full line", () => {
    expect(NEARLY_FULL_PERCENT).toBe(90);
  });

  it("classifies a section of 10 seats at every step", () => {
    const states = Array.from({ length: 11 }, (_, active) => seatStatus(active, 10));
    expect(states).toEqual(["EMPTY", "AVAILABLE", "AVAILABLE", "AVAILABLE", "AVAILABLE", "AVAILABLE", "AVAILABLE", "AVAILABLE", "AVAILABLE", "NEARLY_FULL", "FULL"]);
  });

  it("is decided by exact comparison at the 90% boundary, not by a rounded percentage", () => {
    expect(seatStatus(89, 100)).toBe("AVAILABLE");
    expect(seatStatus(90, 100)).toBe("NEARLY_FULL");
    expect(seatStatus(99, 100)).toBe("NEARLY_FULL");
    expect(seatStatus(100, 100)).toBe("FULL");
    // 89.5% would round to 90 but is not nearly full.
    expect(seatStatus(179, 200)).toBe("AVAILABLE");
    expect(seatStatus(180, 200)).toBe("NEARLY_FULL");
    // 199 of 200 is 99.5%: nearly full, not full.
    expect(seatStatus(199, 200)).toBe("NEARLY_FULL");
  });

  it("handles one-seat sections, and over-capacity data, without surprises", () => {
    expect(seatStatus(0, 1)).toBe("EMPTY");
    expect(seatStatus(1, 1)).toBe("FULL");
    expect(seatStatus(11, 10)).toBe("FULL");
    expect(seatStatus(2, 3)).toBe("AVAILABLE");
  });

  it("seats left is never negative", () => {
    expect(seatsLeft(10, 3)).toBe(7);
    expect(seatsLeft(10, 10)).toBe(0);
    expect(seatsLeft(10, 12)).toBe(0);
  });
});

const terms: ReportTermChoice[] = [
  { id: "past", startDate: "2026-01-05", endDate: "2026-05-01" },
  { id: "now", startDate: "2027-01-11", endDate: "2027-05-14" },
  { id: "later", startDate: "2027-06-07", endDate: "2027-10-15" },
];

describe("which term the reports start with", () => {
  it("the running term, else the next one to start, else the latest", () => {
    expect(defaultReportTerm(terms, "2027-02-01")).toBe("now");
    expect(defaultReportTerm(terms, "2027-05-20")).toBe("later"); // between terms: the next one
    expect(defaultReportTerm(terms, "2025-12-01")).toBe("past"); // before everything: the next one to start
    expect(defaultReportTerm(terms, "2030-01-01")).toBe("later"); // after everything: the latest
    expect(defaultReportTerm([], "2027-01-01")).toBeNull();
  });

  it("resolves the term parameter: all, a known term, or the default", () => {
    expect(resolveTermSelection("all", terms, "2027-02-01")).toBe("ALL");
    expect(resolveTermSelection("later", terms, "2027-02-01")).toBe("later");
    expect(resolveTermSelection(undefined, terms, "2027-02-01")).toBe("now");
    expect(resolveTermSelection("no-such-term", terms, "2027-02-01")).toBe("now");
    expect(resolveTermSelection("ALL", terms, "2027-02-01")).toBe("now"); // only the exact word "all"
    expect(resolveTermSelection("all", [], "2027-02-01")).toBeNull();
    expect(resolveTermSelection("now", [], "2027-02-01")).toBeNull();
  });
});

describe("daysBetween", () => {
  it("counts calendar days, across months and leap days", () => {
    expect(daysBetween("2027-01-01", "2027-01-01")).toBe(0);
    expect(daysBetween("2027-01-30", "2027-02-02")).toBe(3);
    expect(daysBetween("2028-02-28", "2028-03-01")).toBe(2);
    expect(daysBetween("2027-01-05", "2027-01-01")).toBe(-4);
  });
});

describe("buildTrend", () => {
  it("fills every day between the first and the last with zeros, and keeps a running total", () => {
    const trend = buildTrend([
      { day: "2027-01-03", registrations: 2, cancellations: 0 },
      { day: "2027-01-06", registrations: 1, cancellations: 1 },
    ]);
    expect(trend.granularity).toBe("DAY");
    expect(trend.points.map((p) => [p.key, p.registrations, p.cancellations, p.net, p.running])).toEqual([
      ["2027-01-03", 2, 0, 2, 2],
      ["2027-01-04", 0, 0, 0, 2],
      ["2027-01-05", 0, 0, 0, 2],
      ["2027-01-06", 1, 1, 0, 2],
    ]);
  });

  it("the final running total equals new registrations minus real cancellations", () => {
    const rows = [
      { day: "2027-01-03", registrations: 5, cancellations: 0 },
      { day: "2027-01-04", registrations: 3, cancellations: 2 },
      { day: "2027-01-09", registrations: 0, cancellations: 1 },
    ];
    const last = buildTrend(rows).points.at(-1)!;
    expect(last.running).toBe(5 + 3 - 2 - 1);
  });

  it("can be stretched to include other days (for example the days a term's registration opens and closes)", () => {
    const trend = buildTrend([{ day: "2027-01-05", registrations: 1, cancellations: 0 }], { from: "2027-01-03", to: "2027-01-07" });
    expect(trend.points.map((p) => p.key)).toEqual(["2027-01-03", "2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07"]);
    expect(trend.points.map((p) => p.running)).toEqual([0, 0, 1, 1, 1]);
  });

  it("a range with no registrations at all is still drawn (all zero) when a range is given, and empty when it is not", () => {
    expect(buildTrend([])).toEqual({ granularity: "DAY", points: [] });
    expect(buildTrend([], { from: "2027-01-01", to: "2027-01-02" }).points).toHaveLength(2);
  });

  it("switches to one point per week (starting on Monday) when the span is longer than the daily limit", () => {
    const trend = buildTrend([
      { day: "2027-01-05", registrations: 1, cancellations: 0 }, // a Tuesday
      { day: "2027-01-06", registrations: 2, cancellations: 0 }, // the same week
      { day: "2027-06-30", registrations: 4, cancellations: 1 },
    ]);
    expect(daysBetween("2027-01-05", "2027-06-30") + 1).toBeGreaterThan(TREND_DAILY_MAX_DAYS);
    expect(trend.granularity).toBe("WEEK");
    expect(trend.points[0]).toMatchObject({ key: "2027-01-04", registrations: 3 }); // that Monday
    expect(trend.points.every((p) => new Date(`${p.key}T00:00:00Z`).getUTCDay() === 1)).toBe(true);
    expect(trend.points.at(-1)!.running).toBe(1 + 2 + 4 - 1);
  });

  it("stays daily at exactly the limit and weekly one day beyond it", () => {
    const from = "2027-01-01";
    const edge = (n: number) => {
      const d = new Date(Date.UTC(2027, 0, 1 + n - 1)).toISOString().slice(0, 10);
      return buildTrend([{ day: from, registrations: 1, cancellations: 0 }, { day: d, registrations: 1, cancellations: 0 }]).granularity;
    };
    expect(edge(TREND_DAILY_MAX_DAYS)).toBe("DAY");
    expect(edge(TREND_DAILY_MAX_DAYS + 1)).toBe("WEEK");
  });

  it("ignores rows whose day is not a date, and merges two rows for the same day", () => {
    const trend = buildTrend([
      { day: "nonsense", registrations: 9, cancellations: 9 },
      { day: "2027-01-05", registrations: 1, cancellations: 0 },
      { day: "2027-01-05", registrations: 2, cancellations: 1 },
    ]);
    expect(trend.points).toEqual([{ key: "2027-01-05", registrations: 3, cancellations: 1, net: 2, running: 2 }]);
  });

  it("keeps at most the latest points, but the running total still counts everything before them", () => {
    const rows = [
      { day: "2020-01-06", registrations: 7, cancellations: 0 },
      { day: "2030-01-07", registrations: 1, cancellations: 0 },
    ];
    const trend = buildTrend(rows);
    expect(trend.granularity).toBe("WEEK");
    expect(trend.points).toHaveLength(TREND_MAX_POINTS);
    expect(trend.points.at(-1)!.running).toBe(8);
    expect(trend.points[0]!.running).toBe(7); // the first kept week already includes the early registrations
  });
});
