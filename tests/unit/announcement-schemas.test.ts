import { describe, expect, it } from "vitest";
import { announcementSchema, audienceFilter, parseDateTime, scheduleSchema, uniqueAudiences } from "@/features/announcements/schemas";
import { isAuthorizedJobRequest } from "@/server/jobs-auth";

describe("parseDateTime", () => {
  it("reads a typed time as Cambodia time (UTC+7)", () => {
    expect(parseDateTime("2027-01-05T10:00")?.toISOString()).toBe("2027-01-05T03:00:00.000Z");
    expect(parseDateTime("2027-01-05T10:00:30")?.toISOString()).toBe("2027-01-05T03:00:30.000Z");
  });

  it("keeps an instant that already has a zone", () => {
    expect(parseDateTime("2027-01-05T03:00:00Z")?.toISOString()).toBe("2027-01-05T03:00:00.000Z");
    expect(parseDateTime("2027-01-05T10:00:00+07:00")?.toISOString()).toBe("2027-01-05T03:00:00.000Z");
  });

  it("refuses anything else", () => {
    for (const bad of ["", "tomorrow", "2027-13-01T10:00", "2027-01-05", "2027-01-05 10:00", "2027-02-30T10:00x", "2027-02-30T10:00", "2027-04-31T10:00", "2027-01-05T25:00"]) {
      expect(parseDateTime(bad), bad).toBeNull();
    }
    expect(parseDateTime("2028-02-29T10:00")).not.toBeNull(); // a real leap day
  });
});

describe("announcementSchema", () => {
  const ok = { title: "  Holiday ", content: "Closed Monday", priority: "HIGH", audiences: [{ kind: "ALL" }], expiresAt: "2027-02-01T10:00" };

  it("trims, defaults the priority to Low, and turns a blank expiry into none", () => {
    const parsed = announcementSchema.parse({ title: "T", content: "C", audiences: [], expiresAt: "" });
    expect(parsed).toMatchObject({ title: "T", priority: "LOW", audiences: [], expiresAt: null });
    expect(announcementSchema.parse(ok)).toMatchObject({ title: "Holiday", priority: "HIGH", expiresAt: new Date("2027-02-01T03:00:00.000Z") });
  });

  it("needs a title and text, and keeps them within the limits", () => {
    expect(announcementSchema.safeParse({ ...ok, title: "  " }).success).toBe(false);
    expect(announcementSchema.safeParse({ ...ok, content: "" }).success).toBe(false);
    expect(announcementSchema.safeParse({ ...ok, title: "x".repeat(151) }).success).toBe(false);
    expect(announcementSchema.safeParse({ ...ok, content: "x".repeat(5001) }).success).toBe(false);
    expect(announcementSchema.safeParse({ ...ok, content: "x".repeat(5000) }).success).toBe(true);
  });

  it("rejects an unknown priority or audience, a department audience with no department, and a bad expiry", () => {
    expect(announcementSchema.safeParse({ ...ok, priority: "URGENT" }).success).toBe(false);
    expect(announcementSchema.safeParse({ ...ok, audiences: [{ kind: "EVERYONE" }] }).success).toBe(false);
    expect(announcementSchema.safeParse({ ...ok, audiences: [{ kind: "DEPARTMENT" }] }).success).toBe(false);
    expect(announcementSchema.safeParse({ ...ok, expiresAt: "soon" }).success).toBe(false);
  });

  it("drops a department id that is not for a department audience", () => {
    expect(announcementSchema.parse({ ...ok, audiences: [{ kind: "BBU", departmentId: "d1" }] }).audiences).toEqual([{ kind: "BBU", departmentId: null }]);
  });
});

describe("scheduleSchema", () => {
  it("needs a real time", () => {
    expect(scheduleSchema.safeParse({ publishAt: "2027-01-05T10:00" }).success).toBe(true);
    expect(scheduleSchema.safeParse({ publishAt: "" }).success).toBe(false);
    expect(scheduleSchema.safeParse({ publishAt: "later" }).success).toBe(false);
    expect(scheduleSchema.safeParse({}).success).toBe(false);
  });
});

describe("audiences", () => {
  it("the same audience listed twice counts once", () => {
    const list = uniqueAudiences([
      { kind: "BBU", departmentId: null },
      { kind: "DEPARTMENT", departmentId: "d1" },
      { kind: "BBU", departmentId: null },
      { kind: "DEPARTMENT", departmentId: "d1" },
      { kind: "DEPARTMENT", departmentId: "d2" },
    ]);
    expect(list).toHaveLength(3);
  });

  it("All covers everyone and nothing else narrows it", () => {
    expect(audienceFilter([{ kind: "ALL", departmentId: null }, { kind: "BBU", departmentId: null }])).toEqual({ all: true });
  });

  it("otherwise it is the union of the types and departments chosen", () => {
    expect(
      audienceFilter([
        { kind: "BBU", departmentId: null },
        { kind: "DEPARTMENT", departmentId: "d1" },
        { kind: "DEPARTMENT", departmentId: "d1" },
        { kind: "DEPARTMENT", departmentId: "d2" },
      ]),
    ).toEqual({ all: false, bbu: true, external: false, departmentIds: ["d1", "d2"] });
    expect(audienceFilter([])).toEqual({ all: false, bbu: false, external: false, departmentIds: [] });
  });
});

describe("the scheduler's secret", () => {
  it("accepts only the exact bearer secret", () => {
    const secret = "s".repeat(40);
    expect(isAuthorizedJobRequest(`Bearer ${secret}`, secret)).toBe(true);
    expect(isAuthorizedJobRequest(`Bearer ${secret}x`, secret)).toBe(false);
    expect(isAuthorizedJobRequest(secret, secret)).toBe(false);
    expect(isAuthorizedJobRequest(null, secret)).toBe(false);
    expect(isAuthorizedJobRequest("", secret)).toBe(false);
  });

  it("with no secret configured, nothing is accepted, not even an empty header", () => {
    expect(isAuthorizedJobRequest("Bearer ", undefined)).toBe(false);
    expect(isAuthorizedJobRequest("", undefined)).toBe(false);
    expect(isAuthorizedJobRequest(null, "")).toBe(false);
  });
});
