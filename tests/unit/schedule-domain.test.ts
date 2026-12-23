import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { meetingPlacesEditable, scheduleEditable } from "@/domain/catalog";
import {
  addDays,
  clampWeek,
  defaultTerm,
  defaultWeek,
  findFirstConflict,
  findNextMeeting,
  groupMeetings,
  isDateOnly,
  MAX_MEETINGS_PER_SECTION,
  meetingsOverlap,
  minutesOf,
  mondayOf,
  sameSchedule,
  termWeekBounds,
  validateMeetings,
  monthWeeks,
  weekDates,
  weekdayOf,
  type Meeting,
  type MeetingTime,
} from "@/domain/schedule";
import { cambodiaToday } from "@/domain/timezone";

const m = (day: number, startTime: string, endTime: string): MeetingTime => ({ day, startTime, endTime });
const place = (day: number, startTime: string, endTime: string, room: string | null = null, building: string | null = null): Meeting => ({ day, startTime, endTime, room, building });

describe("when two meetings overlap", () => {
  it("overlap on the same day when each starts before the other ends", () => {
    expect(meetingsOverlap(m(1, "09:00", "10:30"), m(1, "10:00", "11:00"))).toBe(true); // partial
    expect(meetingsOverlap(m(1, "10:00", "11:00"), m(1, "09:00", "10:30"))).toBe(true); // the same, the other way round
    expect(meetingsOverlap(m(1, "09:00", "12:00"), m(1, "10:00", "11:00"))).toBe(true); // one inside the other
    expect(meetingsOverlap(m(1, "09:00", "10:00"), m(1, "09:00", "10:00"))).toBe(true); // identical
    expect(meetingsOverlap(m(1, "09:00", "10:00"), m(1, "09:59", "11:00"))).toBe(true); // one minute
  });

  it("do NOT overlap when they only touch, or are apart, or are on different days", () => {
    expect(meetingsOverlap(m(1, "09:00", "10:00"), m(1, "10:00", "11:00"))).toBe(false); // back to back
    expect(meetingsOverlap(m(1, "10:00", "11:00"), m(1, "09:00", "10:00"))).toBe(false);
    expect(meetingsOverlap(m(1, "09:00", "10:00"), m(1, "13:00", "14:00"))).toBe(false);
    expect(meetingsOverlap(m(1, "09:00", "10:00"), m(2, "09:00", "10:00"))).toBe(false); // same time, another day
    expect(meetingsOverlap(m(6, "09:00", "10:00"), m(7, "09:00", "10:00"))).toBe(false); // Saturday and Sunday
  });

  it("finds a conflict across several days, and names the meeting it clashes with", () => {
    const target = [m(1, "09:00", "10:30"), m(3, "09:00", "10:30")]; // Monday and Wednesday
    const existing = [{ ...m(2, "09:00", "10:30"), id: "tue" }, { ...m(3, "10:00", "12:00"), id: "wed" }, { ...m(5, "09:00", "10:30"), id: "fri" }];
    const clash = findFirstConflict(target, existing);
    expect(clash?.other.id).toBe("wed");
    expect(clash?.target).toEqual(m(3, "09:00", "10:30"));
  });

  it("finds nothing when no day clashes, when either side has no meetings, and reports the earliest clash first", () => {
    expect(findFirstConflict([m(1, "09:00", "10:00")], [m(1, "10:00", "11:00"), m(2, "09:00", "10:00")])).toBeNull();
    expect(findFirstConflict([], [m(1, "09:00", "10:00")])).toBeNull();
    expect(findFirstConflict([m(1, "09:00", "10:00")], [])).toBeNull();
    const first = findFirstConflict([m(1, "09:00", "18:00")], [{ ...m(3, "09:00", "10:00"), id: "wed" }, { ...m(1, "13:00", "14:00"), id: "mon" }]);
    expect(first?.other.id).toBe("mon"); // Monday before Wednesday, whatever the order given
  });
});

describe("validating one section's meetings", () => {
  it("accepts no meetings (no fixed time) and a good list", () => {
    expect(validateMeetings([])).toEqual([]);
    expect(validateMeetings([m(1, "09:00", "10:30"), m(3, "09:00", "10:30"), m(1, "10:30", "12:00")])).toEqual([]);
  });

  it("refuses an end that is not after the start, on that row", () => {
    expect(validateMeetings([m(1, "10:00", "10:00")])).toEqual([{ index: 0, field: "endTime", message: "endTimeAfterStart" }]);
    expect(validateMeetings([m(1, "09:00", "10:00"), m(2, "11:00", "10:00")])).toEqual([{ index: 1, field: "endTime", message: "endTimeAfterStart" }]);
  });

  it("refuses a day outside 1 to 7 and a time that is not a time of day", () => {
    expect(validateMeetings([m(0, "09:00", "10:00")]).map((i) => i.message)).toEqual(["invalidDay"]);
    expect(validateMeetings([m(8, "09:00", "10:00")]).map((i) => i.message)).toEqual(["invalidDay"]);
    expect(validateMeetings([m(1.5, "09:00", "10:00")]).map((i) => i.message)).toEqual(["invalidDay"]);
    for (const bad of ["", "9:00", "24:00", "12:60", "09:00:00", "abc", "09-00"]) {
      expect(validateMeetings([m(1, bad, "23:59")]).map((i) => i.message), bad).toEqual(["invalidTime"]);
    }
    expect(validateMeetings([m(1, "00:00", "23:59")])).toEqual([]);
  });

  it("refuses two meetings of the section that overlap or repeat, on the later row, but allows back to back and other days", () => {
    expect(validateMeetings([m(1, "09:00", "10:30"), m(1, "10:00", "11:00")])).toEqual([{ index: 1, field: "startTime", message: "meetingOverlap" }]);
    expect(validateMeetings([m(2, "09:00", "10:30"), m(2, "09:00", "10:30")])).toEqual([{ index: 1, field: "startTime", message: "meetingOverlap" }]);
    expect(validateMeetings([m(1, "09:00", "10:00"), m(1, "10:00", "11:00"), m(2, "09:00", "10:00")])).toEqual([]);
  });

  it("limits the number of meetings in a week", () => {
    // Fourteen distinct weekly slots (each day at 08:00 and at 13:00), then one more (Monday at 17:00).
    const many = Array.from({ length: MAX_MEETINGS_PER_SECTION + 1 }, (_, i) => (i < 14 ? m((i % 7) + 1, i < 7 ? "08:00" : "13:00", i < 7 ? "09:00" : "14:00") : m(1, "17:00", "18:00")));
    expect(validateMeetings(many)).toEqual([{ index: -1, field: "meetings", message: "tooManyMeetings" }]);
    expect(validateMeetings(many.slice(0, MAX_MEETINGS_PER_SECTION))).toEqual([]);
  });

  it("compares two schedules by days and times, ignoring order and rooms", () => {
    expect(sameSchedule([m(1, "09:00", "10:00"), m(3, "09:00", "10:00")], [m(3, "09:00", "10:00"), m(1, "09:00", "10:00")])).toBe(true);
    expect(sameSchedule([m(1, "09:00", "10:00")], [m(1, "09:00", "10:30")])).toBe(false);
    expect(sameSchedule([m(1, "09:00", "10:00")], [m(2, "09:00", "10:00")])).toBe(false);
    expect(sameSchedule([m(1, "09:00", "10:00")], [])).toBe(false);
    expect(sameSchedule([], [])).toBe(true);
  });

  it("reads minutes after midnight", () => {
    expect([minutesOf("00:00"), minutesOf("09:30"), minutesOf("23:59")]).toEqual([0, 570, 1439]);
  });
});

describe("what may change after a section is published", () => {
  it("the days and times in a draft, or once in a published section that has none; the rooms until it is cancelled", () => {
    expect([scheduleEditable("DRAFT", 0), scheduleEditable("DRAFT", 3)]).toEqual([true, true]);
    // A published section: open only while it has no meetings at all, and locked for good as soon as it has one.
    expect([scheduleEditable("PUBLISHED", 0), scheduleEditable("PUBLISHED", 1), scheduleEditable("PUBLISHED", 7)]).toEqual([true, false, false]);
    expect([scheduleEditable("CANCELLED", 0), scheduleEditable("CANCELLED", 2)]).toEqual([false, false]);
    expect([meetingPlacesEditable("DRAFT"), meetingPlacesEditable("PUBLISHED"), meetingPlacesEditable("CANCELLED")]).toEqual([true, true, false]);
  });
});

describe("summarising meetings", () => {
  it("puts days with the same time and place together, Monday first", () => {
    const groups = groupMeetings([place(3, "09:00", "10:30", "101", "A"), place(1, "09:00", "10:30", "101", "A"), place(5, "13:00", "14:00"), place(2, "09:00", "10:30", "202", "A")]);
    expect(groups.map((g) => [g.days, g.startTime, g.room])).toEqual([
      [[1, 3], "09:00", "101"],
      [[2], "09:00", "202"],
      [[5], "13:00", null],
    ]);
  });

  it("has no group for no meetings", () => {
    expect(groupMeetings([])).toEqual([]);
  });
});

describe("weeks", () => {
  it("knows the weekday of a date and the Monday of its week (2026-11-23 is a Monday)", () => {
    expect(weekdayOf("2026-11-23")).toBe(1);
    expect(weekdayOf("2026-11-29")).toBe(7);
    expect(mondayOf("2026-11-23")).toBe("2026-11-23");
    expect(mondayOf("2026-11-26")).toBe("2026-11-23");
    expect(mondayOf("2026-11-29")).toBe("2026-11-23"); // Sunday belongs to the week that started on Monday
    expect(mondayOf("2026-11-30")).toBe("2026-11-30");
  });

  it("counts across months and years, and in a leap year", () => {
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
    expect(addDays("2027-01-02", -3)).toBe("2026-12-30");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2027-02-28", 1)).toBe("2027-03-01");
    // A month is whole weeks, Monday first: five here, six when the month starts late in a week, four in a short February.
    const december = monthWeeks("2026-12-22");
    expect(december).toHaveLength(5);
    expect(december[0]![0]).toBe("2026-11-30");
    expect(december[4]![6]).toBe("2027-01-03");
    expect(monthWeeks("2026-08-31")).toHaveLength(6);
    expect(monthWeeks("2027-02-01")).toHaveLength(4);
    expect(weekDates("2026-12-28")).toEqual(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"]);
  });

  it("recognises only real calendar dates", () => {
    expect(isDateOnly("2026-11-23")).toBe(true);
    for (const bad of ["2026-02-30", "2026-13-01", "2026-1-1", "20261123", "", "not a date", "2026-11-23T00:00"]) expect(isDateOnly(bad), bad).toBe(false);
    expect(() => addDays("nope", 1)).toThrow();
  });

  it("keeps a requested week inside the term's weeks", () => {
    // A term from Wednesday 6 Jan to Friday 5 Feb 2027: its weeks start on Monday 4 Jan and end with the week of Monday 1 Feb.
    expect(termWeekBounds("2027-01-06", "2027-02-05")).toEqual({ first: "2027-01-04", last: "2027-02-01" });
    expect(clampWeek("2026-12-14", "2027-01-06", "2027-02-05")).toBe("2027-01-04");
    expect(clampWeek("2027-01-18", "2027-01-06", "2027-02-05")).toBe("2027-01-18");
    expect(clampWeek("2027-03-01", "2027-01-06", "2027-02-05")).toBe("2027-02-01");
  });

  it("starts on this week when it is in the term, otherwise on the nearest week of the term", () => {
    expect(defaultWeek("2027-01-20", "2027-01-06", "2027-02-05")).toBe("2027-01-18");
    expect(defaultWeek("2026-11-01", "2027-01-06", "2027-02-05")).toBe("2027-01-04"); // not started
    expect(defaultWeek("2027-06-01", "2027-01-06", "2027-02-05")).toBe("2027-02-01"); // over
  });
});

describe("which term to show first", () => {
  const terms = [
    { id: "past", startDate: "2026-01-05", endDate: "2026-05-29" },
    { id: "running", startDate: "2026-11-02", endDate: "2027-03-26" },
    { id: "next", startDate: "2027-05-03", endDate: "2027-09-24" },
  ];

  it("the term that is running today", () => {
    expect(defaultTerm(terms, "2026-12-01")?.id).toBe("running");
  });

  it("otherwise the next term to start, otherwise the one that ended last", () => {
    expect(defaultTerm(terms, "2026-08-01")?.id).toBe("running");
    expect(defaultTerm(terms, "2027-04-10")?.id).toBe("next");
    expect(defaultTerm(terms, "2028-01-01")?.id).toBe("next"); // the latest end date
    expect(defaultTerm([terms[0]!], "2026-12-01")?.id).toBe("past");
  });

  it("nothing when there are no terms", () => {
    expect(defaultTerm([], "2026-12-01")).toBeNull();
  });
});

describe("today in Cambodia", () => {
  it("is the day in Phnom Penh, which is already tomorrow late in the evening in UTC", () => {
    expect(cambodiaToday(new Date("2026-11-26T16:59:00.000Z"))).toBe("2026-11-26"); // 23:59 in Phnom Penh
    expect(cambodiaToday(new Date("2026-11-26T17:00:00.000Z"))).toBe("2026-11-27"); // midnight in Phnom Penh
    expect(cambodiaToday(new Date("2026-12-31T20:00:00.000Z"))).toBe("2027-01-01");
  });
});

describe("first-schedule messages", () => {
  const read = (locale: "en" | "km") => JSON.parse(readFileSync(path.join(process.cwd(), "messages", `${locale}.json`), "utf8")) as { errors: Record<string, string>; schedule: Record<string, string> };
  it.each(["en", "km"] as const)("%s: the clash message carries every value the form fills in, and the notice exists", (locale) => {
    const m = read(locale);
    for (const name of ["count", "student", "course", "section", "day", "start", "end"]) expect(m.errors.STUDENT_SCHEDULE_CONFLICT).toContain(`{${name}`);
    expect((m.schedule.firstScheduleNotice ?? "").length).toBeGreaterThan(20);
  });
  it("the Khmer messages are Khmer", () => {
    const km = read("km");
    expect(km.errors.STUDENT_SCHEDULE_CONFLICT).toMatch(/[ក-៿]/);
    expect(km.schedule.firstScheduleNotice).toMatch(/[ក-៿]/);
  });
});

describe("the next meeting", () => {
  // 2026-12-23 is a Wednesday.
  const TODAY = "2026-12-23";
  const inTerm = (id: string, day: number, startTime: string, endTime: string, startDate = "2026-12-14", endDate = "2027-04-12") => ({ id, day, startTime, endTime, startDate, endDate });
  const next = (meetings: ReturnType<typeof inTerm>[], time: string, today = TODAY) => {
    const found = findNextMeeting(meetings, today, time);
    return found ? [found.meeting.id, found.date, found.inProgress] : null;
  };

  it("is the first one after now, across days", () => {
    const week = [inTerm("mon", 1, "08:00", "09:30"), inTerm("fri", 5, "08:00", "09:30"), inTerm("thu", 4, "13:00", "14:30"), inTerm("thu-early", 4, "08:00", "09:30")];
    expect(next(week, "10:00")).toEqual(["thu-early", "2026-12-24", false]);
  });

  it("is a class of today until that class ends, then a week later", () => {
    const wed = [inTerm("wed", 3, "08:00", "09:30")];
    expect(next(wed, "07:59")).toEqual(["wed", "2026-12-23", false]);
    expect(next(wed, "08:00")).toEqual(["wed", "2026-12-23", true]);
    expect(next(wed, "09:29")).toEqual(["wed", "2026-12-23", true]);
    expect(next(wed, "09:30")).toEqual(["wed", "2026-12-30", false]);
  });

  it("stays inside the dates of the class's own term", () => {
    expect(next([inTerm("future", 1, "08:00", "09:30", "2027-01-06", "2027-05-01")], "10:00")).toEqual(["future", "2027-01-11", false]); // the first Monday after the term starts
    expect(next([inTerm("last-day", 3, "08:00", "09:30", "2026-07-01", TODAY)], "08:30")).toEqual(["last-day", TODAY, true]); // the last day counts
    expect(next([inTerm("over", 3, "08:00", "09:30", "2026-07-01", TODAY)], "09:30")).toBeNull();
    expect(next([inTerm("past", 4, "08:00", "09:30", "2026-07-01", "2026-11-30")], "08:00")).toBeNull();
  });

  it("looks at every term when terms overlap, and is null with no meetings", () => {
    expect(next([inTerm("long", 5, "08:00", "09:30"), inTerm("short", 4, "18:00", "20:00", "2026-12-20", "2026-12-31")], "10:00")).toEqual(["short", "2026-12-24", false]);
    expect(next([], "10:00")).toBeNull();
  });
});
