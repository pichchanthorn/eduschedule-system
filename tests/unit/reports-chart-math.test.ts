import { describe, expect, it } from "vitest";
import { axisLabelIndexes, axisTicks, barPercent, columnHeight, columnPath, niceMax } from "@/features/reports/components/chart-math";

describe("niceMax", () => {
  it("rounds up to 1, 2 or 5 times a power of ten", () => {
    expect([0, 1, 2, 3, 4, 5, 6, 9, 10, 11, 19, 20, 21, 49, 50, 51, 99, 100, 101, 999].map(niceMax)).toEqual([1, 1, 2, 5, 5, 5, 10, 10, 10, 20, 20, 20, 50, 50, 50, 100, 100, 100, 200, 1000]);
  });
  it("is 1 for anything that is not a usable number", () => {
    for (const v of [Number.NaN, Number.POSITIVE_INFINITY, -3]) expect(niceMax(v)).toBe(1);
  });
});

describe("columnHeight", () => {
  it("is proportional, never above the drawing, and at least 2 for any value above zero", () => {
    expect(columnHeight(5, 10, 100)).toBe(50);
    expect(columnHeight(10, 10, 100)).toBe(100);
    expect(columnHeight(20, 10, 100)).toBe(100);
    expect(columnHeight(1, 1000, 100)).toBe(2);
  });
  it("is 0 for zero, negative or unusable input", () => {
    expect([columnHeight(0, 10, 100), columnHeight(-1, 10, 100), columnHeight(5, 0, 100), columnHeight(5, 10, 0), columnHeight(Number.NaN, 10, 100)]).toEqual([0, 0, 0, 0, 0]);
  });
});

describe("columnPath", () => {
  it("draws a column with a rounded top and a square bottom", () => {
    expect(columnPath(10, 100, 20, 50)).toBe("M10,100 V54 Q10,50 14,50 H26 Q30,50 30,54 V100 Z");
  });
  it("never rounds more than half the width or the height", () => {
    expect(columnPath(0, 10, 2, 50)).toBe("M0,10 V-39 Q0,-40 1,-40 H1 Q2,-40 2,-39 V10 Z"); // radius 1 for a 2-wide column
    expect(columnPath(0, 10, 20, 2)).toContain("Q0,8 2,8"); // radius 2 for a 2-tall column
  });
  it("is empty when there is nothing to draw", () => {
    expect(columnPath(0, 10, 0, 5)).toBe("");
    expect(columnPath(0, 10, 5, 0)).toBe("");
  });
});

describe("barPercent and axisLabelIndexes", () => {
  it("is a share of the maximum, capped at 100, and 0 for null or unusable values", () => {
    expect(barPercent(25, 100)).toBe(25);
    expect(barPercent(150, 100)).toBe(100);
    expect([barPercent(null, 100), barPercent(0, 100), barPercent(5, 0), barPercent(-5, 10)]).toEqual([0, 0, 0, 0]);
  });
  it("labels the first, middle and last point only", () => {
    expect(axisLabelIndexes(0)).toEqual([]);
    expect(axisLabelIndexes(1)).toEqual([0]);
    expect(axisLabelIndexes(2)).toEqual([0, 1]);
    expect(axisLabelIndexes(3)).toEqual([0, 1, 2]);
    expect(axisLabelIndexes(10)).toEqual([0, 4, 9]);
  });
});

describe("axisTicks", () => {
  it("goes from 0 to at least the value, in clean steps", () => {
    expect(axisTicks(22)).toEqual([0, 10, 20, 30]);
    expect(axisTicks(30)).toEqual([0, 10, 20, 30]);
    expect(axisTicks(3)).toEqual([0, 1, 2, 3]);
    expect(axisTicks(5)).toEqual([0, 2, 4, 6]);
    expect(axisTicks(900)).toEqual([0, 500, 1000]);
  });
  it("still draws an axis for zero or a value that is not a number", () => {
    expect(axisTicks(0)).toEqual([0, 1]);
    expect(axisTicks(Number.NaN)).toEqual([0, 1]);
  });
});
