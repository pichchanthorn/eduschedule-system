import { describe, expect, it } from "vitest";
import { findInstructorConflict, type InstructorUse } from "@/domain/schedule";
import { shownInstructorName } from "@/features/catalog/instructor-name";
import { instructorInputSchema, sectionInputSchema } from "@/features/catalog/schemas";
import { instructorOptions } from "@/features/catalog/section-options";

const use = (instructorId: string | null, day: number, startTime: string, endTime: string): InstructorUse => ({ instructorId, day, startTime, endTime });

describe("when an instructor has two classes at once", () => {
  it("the same instructor at overlapping times on the same day", () => {
    const clash = findInstructorConflict([use("i1", 1, "09:00", "10:30")], [use("i1", 1, "10:00", "11:00")]);
    expect(clash?.other.startTime).toBe("10:00");
  });

  it("not another instructor, on another day, or when the classes only touch", () => {
    const target = [use("i1", 1, "09:00", "10:30")];
    expect(findInstructorConflict(target, [use("i2", 1, "09:00", "10:30")])).toBeNull();
    expect(findInstructorConflict(target, [use("i1", 2, "09:00", "10:30")])).toBeNull();
    expect(findInstructorConflict(target, [use("i1", 1, "10:30", "12:00"), use("i1", 1, "07:30", "09:00")])).toBeNull();
  });

  it("never when neither has an instructor from the list: two typed names are not compared", () => {
    expect(findInstructorConflict([use(null, 1, "09:00", "10:30")], [use(null, 1, "09:00", "10:30")])).toBeNull();
  });
});

describe("the instructor form", () => {
  const messages = (input: unknown) => {
    const parsed = instructorInputSchema.safeParse(input);
    return parsed.success ? [] : parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
  };

  it("trims the text, stores the email address in lower case, and turns a blank one into null", () => {
    expect(instructorInputSchema.parse({ name: " Dr. Sok Vanna ", email: " Vanna@Example.com ", isActive: false })).toEqual({ name: "Dr. Sok Vanna", email: "vanna@example.com", isActive: false });
    for (const email of ["", "  ", null, undefined]) expect(instructorInputSchema.parse({ name: "A", email })).toEqual({ name: "A", email: null, isActive: true });
  });

  it("refuses a missing name, text that is too long, and an email address that is not one", () => {
    expect(messages({ name: " " })).toEqual(["name: required"]);
    expect(messages({})).toEqual(["name: required"]);
    expect(messages({ name: "x".repeat(101) })).toEqual(["name: tooLong"]);
    expect(messages({ name: "A", email: "vanna" })).toEqual(["email: invalidEmail"]);
    expect(messages({ name: "A", email: 7 })).toEqual(["email: invalidEmail"]);
    expect(messages({ name: "A", email: `${"x".repeat(250)}@example.com` })).toContain("email: tooLong");
  });
});

describe("a section's instructor", () => {
  const section = { courseId: "c", termId: "t", sectionCode: "A", capacity: 30 };
  it("is null when it is blank, null or left out, and must be text of a sane length", () => {
    for (const instructorId of ["", "  ", null, undefined]) expect(sectionInputSchema.parse({ ...section, instructorId }).instructorId).toBeNull();
    expect(sectionInputSchema.safeParse({ ...section, instructorId: 7 }).success).toBe(false);
    expect(sectionInputSchema.safeParse({ ...section, instructorId: "x".repeat(101) }).success).toBe(false);
  });

  it("is shown by the current name from the list, or else as typed", () => {
    expect(shownInstructorName({ instructorName: null, instructor: { name: "Dr. Sok Vanna" } })).toBe("Dr. Sok Vanna");
    expect(shownInstructorName({ instructorName: "Typed", instructor: null })).toBe("Typed");
    expect(shownInstructorName({ instructorName: null, instructor: null })).toBeNull();
  });
});

describe("the instructor choices of a section", () => {
  const people = [
    { id: "1", name: "Dr. Sok Vanna", email: "vanna@example.com", isActive: true },
    { id: "2", name: "Ms. Chan Lina", email: "lina.a@example.com", isActive: true },
    { id: "3", name: "ms. chan lina", email: "lina.b@example.com", isActive: true },
    { id: "4", name: "Mr. Old", email: null, isActive: false },
  ];
  it("offers the active ones, with the email address only where two names are the same", () => {
    expect(instructorOptions(people, null, { inactive: "Inactive" })).toEqual([
      { id: "1", label: "Dr. Sok Vanna" },
      { id: "2", label: "Ms. Chan Lina (lina.a@example.com)" },
      { id: "3", label: "ms. chan lina (lina.b@example.com)" },
    ]);
  });
  it("also offers an inactive one the section already has, and says that they are inactive", () => {
    expect(instructorOptions(people, "4", { inactive: "Inactive" }).at(-1)).toEqual({ id: "4", label: "Mr. Old (Inactive)" });
  });
});
