import { describe, expect, it } from "vitest";
import { MAX_MEETINGS_PER_SECTION } from "@/domain/schedule";
import { sectionInputSchema } from "@/features/catalog/schemas";

const base = { courseId: "course-1", termId: "term-1", sectionCode: "A", capacity: 30 };
const meeting = { day: 1, startTime: "09:00", endTime: "10:30", room: "101", building: "A" };

const issuesOf = (input: unknown) => {
  const result = sectionInputSchema.safeParse(input);
  return result.success ? [] : result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
};

describe("sectionInputSchema: instructor and meetings", () => {
  it("accepts a section with several meeting days, rooms and an instructor", () => {
    const parsed = sectionInputSchema.parse({ ...base, instructorName: "  Dr. Chan Dara ", meetings: [meeting, { ...meeting, day: 3, room: "", building: "  " }] });
    expect(parsed.instructorName).toBe("Dr. Chan Dara");
    expect(parsed.meetings).toEqual([
      { ...meeting, classroomId: null },
      { day: 3, startTime: "09:00", endTime: "10:30", classroomId: null, room: null, building: null }, // blank place becomes null
    ]);
  });

  it("treats a missing or empty list as no fixed time, and a blank instructor as none", () => {
    expect(sectionInputSchema.parse({ ...base, instructorName: "   " })).toMatchObject({ instructorName: null, meetings: [] });
    expect(sectionInputSchema.parse({ ...base, meetings: [] }).meetings).toEqual([]);
    expect(sectionInputSchema.parse({ ...base, instructorName: null }).instructorName).toBeNull();
  });

  it("reports each problem on its own row and field", () => {
    expect(issuesOf({ ...base, meetings: [{ ...meeting, endTime: "09:00" }] })).toEqual(["meetings.0.endTime: endTimeAfterStart"]);
    expect(issuesOf({ ...base, meetings: [{ ...meeting, startTime: "9am" }] })).toEqual(["meetings.0.startTime: invalidTime"]);
    expect(issuesOf({ ...base, meetings: [{ ...meeting, day: 8 }] })).toEqual(["meetings.0.day: invalidDay"]);
    expect(issuesOf({ ...base, meetings: [meeting, { ...meeting, startTime: "10:00", endTime: "11:00" }] })).toEqual(["meetings.1.startTime: meetingOverlap"]);
  });

  it("refuses a day that is not a number, or a time that is not text", () => {
    expect(issuesOf({ ...base, meetings: [{ ...meeting, day: "1" }] })[0]).toBe("meetings.0.day: invalidDay");
    expect(issuesOf({ ...base, meetings: [{ ...meeting, startTime: 900 }] })[0]).toBe("meetings.0.startTime: invalidTime");
    expect(issuesOf({ ...base, meetings: "Monday" }).length).toBeGreaterThan(0);
  });

  it("limits the number of meetings, and the length of the instructor and the places", () => {
    const tooMany = Array.from({ length: MAX_MEETINGS_PER_SECTION + 1 }, (_, i) => (i < 14 ? { day: (i % 7) + 1, startTime: i < 7 ? "08:00" : "13:00", endTime: i < 7 ? "09:00" : "14:00" } : { day: 1, startTime: "17:00", endTime: "18:00" }));
    expect(issuesOf({ ...base, meetings: tooMany })).toEqual(["meetings: tooManyMeetings"]);
    expect(issuesOf({ ...base, instructorName: "x".repeat(101) }).length).toBe(1);
    expect(issuesOf({ ...base, meetings: [{ ...meeting, room: "x".repeat(101) }] }).length).toBe(1);
  });

  it("keeps every existing rule for the other fields", () => {
    expect(issuesOf({ ...base, capacity: 0 }).length).toBeGreaterThan(0);
    expect(issuesOf({ ...base, sectionCode: "" }).length).toBeGreaterThan(0);
  });

  it("never lets a client choose an id, a section id or a timestamp for a meeting", () => {
    const parsed = sectionInputSchema.parse({ ...base, meetings: [{ ...meeting, id: "x", sectionId: "other", createdAt: new Date(0) }] });
    expect(Object.keys(parsed.meetings[0]!).sort()).toEqual(["building", "classroomId", "day", "endTime", "room", "startTime"]);
  });
});
