import { describe, expect, it } from "vitest";
import { dateRangesOverlap, findClassroomConflict, type ClassroomUse } from "@/domain/schedule";
import { classroomInputSchema, meetingInputSchema } from "@/features/catalog/schemas";
import { classroomOptions } from "@/features/catalog/section-options";

const use = (classroomId: string | null, day: number, startTime: string, endTime: string): ClassroomUse => ({ classroomId, day, startTime, endTime });

describe("when two uses of a classroom clash", () => {
  it("the same classroom at overlapping times on the same day", () => {
    const clash = findClassroomConflict([use("r1", 1, "09:00", "10:30")], [use("r1", 1, "10:00", "11:00")]);
    expect(clash?.other.startTime).toBe("10:00");
  });

  it("not in another classroom, on another day, or when the classes only touch", () => {
    const target = [use("r1", 1, "09:00", "10:30")];
    expect(findClassroomConflict(target, [use("r2", 1, "09:00", "10:30")])).toBeNull();
    expect(findClassroomConflict(target, [use("r1", 2, "09:00", "10:30")])).toBeNull();
    expect(findClassroomConflict(target, [use("r1", 1, "10:30", "12:00"), use("r1", 1, "07:30", "09:00")])).toBeNull();
  });

  it("never when neither has a classroom: two typed places are not compared", () => {
    expect(findClassroomConflict([use(null, 1, "09:00", "10:30")], [use(null, 1, "09:00", "10:30")])).toBeNull();
  });

  it("compares each meeting with its own classroom, and reports the earliest clash first", () => {
    const target = [use("r1", 1, "09:00", "10:00"), use("r2", 3, "09:00", "10:00")];
    expect(findClassroomConflict(target, [use("r2", 1, "09:00", "10:00"), use("r1", 3, "09:00", "10:00")])).toBeNull();
    const clash = findClassroomConflict(target, [use("r2", 3, "09:30", "11:00"), use("r1", 1, "08:00", "09:30")]);
    expect(clash?.other).toEqual(use("r1", 1, "08:00", "09:30"));
    expect(clash?.target).toEqual(target[0]);
  });
});

describe("whether two terms run at the same time", () => {
  const range = (startDate: string, endDate: string) => ({ startDate, endDate });
  it("they do when they share at least one day, the first and last day included", () => {
    expect(dateRangesOverlap(range("2027-01-10", "2027-05-30"), range("2027-05-30", "2027-09-01"))).toBe(true);
    expect(dateRangesOverlap(range("2027-01-10", "2027-05-30"), range("2027-02-01", "2027-03-01"))).toBe(true);
    expect(dateRangesOverlap(range("2027-02-01", "2027-03-01"), range("2027-01-10", "2027-05-30"))).toBe(true);
  });
  it("they do not when one ends before the other starts", () => {
    expect(dateRangesOverlap(range("2027-01-10", "2027-05-30"), range("2027-05-31", "2027-09-01"))).toBe(false);
    expect(dateRangesOverlap(range("2028-01-10", "2028-05-30"), range("2027-01-10", "2027-05-30"))).toBe(false);
  });
});

describe("the classroom form", () => {
  const messages = (input: unknown) => {
    const parsed = classroomInputSchema.safeParse(input);
    return parsed.success ? [] : parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
  };

  it("trims the text, and turns blank optional fields into null", () => {
    expect(classroomInputSchema.parse({ name: " 101 ", building: "  ", capacity: null, isActive: true })).toEqual({ name: "101", building: null, capacity: null, isActive: true });
    expect(classroomInputSchema.parse({ name: "101" })).toEqual({ name: "101", building: null, capacity: null, isActive: true });
  });

  it("refuses a missing name, text that is too long, and a seat count that is not a whole number from 1", () => {
    expect(messages({ name: " " })).toEqual(["name: required"]);
    expect(messages({ name: "x".repeat(101) })).toEqual(["name: tooLong"]);
    expect(messages({ name: "1", building: "x".repeat(101) })).toEqual(["building: tooLong"]);
    for (const capacity of [0, -1, 1.5, Number.NaN, "40"]) expect(messages({ name: "1", capacity }), String(capacity)).toEqual(["capacity: positiveInteger"]);
  });
});

describe("a meeting's classroom", () => {
  const meeting = { day: 1, startTime: "09:00", endTime: "10:30" };
  it("is null when it is blank, null or left out", () => {
    for (const classroomId of ["", "  ", null, undefined]) expect(meetingInputSchema.parse({ ...meeting, classroomId }).classroomId).toBeNull();
  });
  it("must be text of a sane length", () => {
    expect(meetingInputSchema.safeParse({ ...meeting, classroomId: 7 }).success).toBe(false);
    expect(meetingInputSchema.safeParse({ ...meeting, classroomId: "x".repeat(101) }).success).toBe(false);
  });
});

describe("the classroom choices of a section", () => {
  const labels = { building: (b: string) => `Building ${b}`, room: (r: string) => `Room ${r}`, seats: (n: number) => `${n} seats`, inactive: "Inactive" };
  const rooms = [
    { id: "1", name: "101", building: "A", capacity: 40, isActive: true },
    { id: "2", name: "Lab", building: null, capacity: null, isActive: true },
    { id: "3", name: "Old", building: "B", capacity: 20, isActive: false },
  ];
  it("offers the active classrooms, with the seats when they are known", () => {
    expect(classroomOptions(rooms, [], labels)).toEqual([
      { id: "1", label: "Building A, Room 101 (40 seats)" },
      { id: "2", label: "Room Lab" },
    ]);
  });
  it("also offers an inactive one the section already uses, and says that it is inactive", () => {
    expect(classroomOptions(rooms, ["3", null], labels).at(-1)).toEqual({ id: "3", label: "Building B, Room Old (20 seats, Inactive)" });
  });
});
