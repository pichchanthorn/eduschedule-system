import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { CatalogError, type CatalogErrorCode } from "@/features/catalog/errors";
import { cancelSection, createSection, findSection, publishSection, updateSection } from "@/features/catalog/sections";
import { prisma } from "@/server/db";
import { createAdminUser, createCourseRow, createTermRow, resetCatalogTables, sectionInput } from "../support/catalog-fixtures";
import { assertConnectedToTestDatabase } from "../support/db-name";

// Real PostgreSQL. Section meetings (days, times, room, building) and the instructor: creating and editing them,
// the lock on days and times once a section is published, and the database's own CHECK and UNIQUE rules.

beforeAll(async () => {
  await assertConnectedToTestDatabase(prisma);
});

beforeEach(async () => {
  await resetCatalogTables();
});

const monday = { day: 1, startTime: "09:00", endTime: "10:30", room: "101", building: "A" };
const wednesday = { day: 3, startTime: "09:00", endTime: "10:30", room: "101", building: "A" };

async function setup() {
  const admin = await createAdminUser();
  const course = await createCourseRow("C-1");
  const term = await createTermRow("T-1");
  return { admin: admin.id, base: sectionInput(course.id, term.id) };
}

async function codeOf(work: Promise<unknown>): Promise<string> {
  try {
    await work;
    return "OK";
  } catch (error) {
    return error instanceof CatalogError ? (error.code as CatalogErrorCode) : `THROWN:${String(error)}`;
  }
}

describe("creating a section with a schedule", () => {
  it("saves the instructor and the meetings, returned in day and time order", async () => {
    const { admin, base } = await setup();
    const created = await createSection(admin, { ...base, instructorName: "Dr. Chan Dara", meetings: [wednesday, monday, { ...monday, startTime: "14:00", endTime: "15:00" }] });
    expect(created.instructorName).toBe("Dr. Chan Dara");
    expect(created.meetings.map((m) => `${m.day} ${m.startTime}-${m.endTime}`)).toEqual(["1 09:00-10:30", "1 14:00-15:00", "3 09:00-10:30"]);
    expect(created.meetings[0]).toMatchObject({ room: "101", building: "A" });
    expect(await findSection(admin, created.id)).toEqual(created);
  });

  it("still creates a section with no schedule and no instructor", async () => {
    const { admin, base } = await setup();
    const created = await createSection(admin, base);
    expect(created.instructorName).toBeNull();
    expect(created.meetings).toEqual([]);
    expect(created.status).toBe("DRAFT");
  });

  it("refuses an end time that is not after the start, and overlapping meetings, saving nothing", async () => {
    const { admin, base } = await setup();
    expect(await codeOf(createSection(admin, { ...base, meetings: [{ ...monday, endTime: "09:00" }] }))).toBe("VALIDATION");
    expect(await codeOf(createSection(admin, { ...base, meetings: [monday, { ...monday, startTime: "10:00", endTime: "11:00" }] }))).toBe("VALIDATION");
    expect(await prisma.section.count()).toBe(0);
    expect(await prisma.sectionMeeting.count()).toBe(0);
  });
});

describe("editing a draft section", () => {
  it("replaces the meetings, the instructor and the other fields", async () => {
    const { admin, base } = await setup();
    const created = await createSection(admin, { ...base, instructorName: "A", meetings: [monday, wednesday] });
    const updated = await updateSection(admin, created.id, { ...base, capacity: 12, instructorName: "B", meetings: [{ day: 5, startTime: "13:00", endTime: "14:00", room: null, building: null }] });
    expect(updated.capacity).toBe(12);
    expect(updated.instructorName).toBe("B");
    expect(updated.meetings).toEqual([{ day: 5, startTime: "13:00", endTime: "14:00", classroomId: null, room: null, building: null }]);
    expect(await prisma.sectionMeeting.count()).toBe(1);
  });

  it("can remove every meeting and the instructor", async () => {
    const { admin, base } = await setup();
    const created = await createSection(admin, { ...base, instructorName: "A", meetings: [monday] });
    const updated = await updateSection(admin, created.id, { ...base, instructorName: "", meetings: [] });
    expect(updated.meetings).toEqual([]);
    expect(updated.instructorName).toBeNull();
  });

  it("keeps the old schedule when the new one is invalid", async () => {
    const { admin, base } = await setup();
    const created = await createSection(admin, { ...base, meetings: [monday] });
    expect(await codeOf(updateSection(admin, created.id, { ...base, meetings: [{ ...monday, endTime: "08:00" }] }))).toBe("VALIDATION");
    expect((await findSection(admin, created.id))?.meetings).toHaveLength(1);
  });
});

describe("editing a published section", () => {
  async function published(meetings: unknown[] = [monday, wednesday]) {
    const { admin, base } = await setup();
    const created = await createSection(admin, { ...base, instructorName: "Dr. A", meetings });
    await publishSection(admin, created.id);
    return { admin, base, id: created.id };
  }

  it("lets capacity, instructor, room and building change", async () => {
    const { admin, base, id } = await published();
    const updated = await updateSection(admin, id, {
      ...base,
      capacity: 45,
      instructorName: "Dr. B",
      meetings: [
        { ...monday, room: "202", building: "B" },
        { ...wednesday, room: null, building: null },
      ],
    });
    expect(updated.capacity).toBe(45);
    expect(updated.instructorName).toBe("Dr. B");
    expect(updated.meetings.map((m) => [m.day, m.room, m.building])).toEqual([
      [1, "202", "B"],
      [3, null, null],
    ]);
    expect(updated.status).toBe("PUBLISHED");
  });

  it("refuses to change a day or a time, and changes nothing", async () => {
    const { admin, base, id } = await published();
    expect(await codeOf(updateSection(admin, id, { ...base, meetings: [{ ...monday, day: 2 }, wednesday] }))).toBe("PUBLISHED_LOCKED");
    expect(await codeOf(updateSection(admin, id, { ...base, meetings: [{ ...monday, endTime: "11:00" }, wednesday] }))).toBe("PUBLISHED_LOCKED");
    expect(await codeOf(updateSection(admin, id, { ...base, instructorName: "Changed", meetings: [monday] }))).toBe("PUBLISHED_LOCKED");
    expect(await codeOf(updateSection(admin, id, { ...base, instructorName: "Changed", meetings: [monday, wednesday, { ...monday, day: 5 }] }))).toBe("PUBLISHED_LOCKED");
    const after = await findSection(admin, id);
    expect(after?.instructorName).toBe("Dr. A");
    expect(after?.meetings).toHaveLength(2);
    expect(after?.meetings[0]).toMatchObject({ day: 1, startTime: "09:00", endTime: "10:30", room: "101" });
  });

  it("keeps the existing rules: course, term and code stay locked", async () => {
    const { admin, base, id } = await published();
    const other = await createCourseRow("C-2");
    expect(await codeOf(updateSection(admin, id, { ...base, courseId: other.id, meetings: [monday, wednesday] }))).toBe("PUBLISHED_LOCKED");
    expect(await codeOf(updateSection(admin, id, { ...base, sectionCode: "Z", meetings: [monday, wednesday] }))).toBe("PUBLISHED_LOCKED");
  });

  it("an unscheduled published section stays unscheduled and still works", async () => {
    const { admin, base, id } = await published([]);
    const same = await updateSection(admin, id, { ...base, capacity: 5, meetings: [] });
    expect(same.capacity).toBe(5);
    expect(same.meetings).toEqual([]);
    expect(same.status).toBe("PUBLISHED");
  });

  it("an unscheduled published section can be given its first schedule once; after that the days and times are locked for good", async () => {
    const { admin, base, id } = await published([]);
    const scheduled = await updateSection(admin, id, { ...base, capacity: 8, instructorName: "Dr. New", meetings: [monday, wednesday] });
    expect(scheduled.status).toBe("PUBLISHED");
    expect(scheduled.capacity).toBe(8);
    expect(scheduled.instructorName).toBe("Dr. New");
    expect(scheduled.meetings.map((m) => [m.day, m.startTime, m.endTime, m.room, m.building])).toEqual([
      [1, "09:00", "10:30", "101", "A"],
      [3, "09:00", "10:30", "101", "A"],
    ]);
    expect((await prisma.section.findUniqueOrThrow({ where: { id } })).publishedAt).not.toBeNull();

    // Locked now: no change of a day or time, no extra day, no removal of a day.
    expect(await codeOf(updateSection(admin, id, { ...base, capacity: 8, instructorName: "Dr. New", meetings: [{ ...monday, startTime: "10:00", endTime: "11:00" }, wednesday] }))).toBe("PUBLISHED_LOCKED");
    expect(await codeOf(updateSection(admin, id, { ...base, capacity: 8, instructorName: "Dr. New", meetings: [monday, wednesday, { ...monday, day: 5 }] }))).toBe("PUBLISHED_LOCKED");
    expect(await codeOf(updateSection(admin, id, { ...base, capacity: 8, instructorName: "Dr. New", meetings: [monday] }))).toBe("PUBLISHED_LOCKED");
    expect(await codeOf(updateSection(admin, id, { ...base, capacity: 8, instructorName: "Dr. New", meetings: [] }))).toBe("PUBLISHED_LOCKED");
    // The rooms, buildings, instructor and capacity are still editable.
    const edited = await updateSection(admin, id, { ...base, capacity: 9, instructorName: "Dr. Newer", meetings: [{ ...monday, room: "9" }, { ...wednesday, building: null }] });
    expect(edited.capacity).toBe(9);
    expect(edited.meetings.map((m) => [m.room, m.building])).toEqual([["9", "A"], ["101", null]]);
    expect(await prisma.sectionMeeting.count({ where: { sectionId: id } })).toBe(2);
  });

  it("refuses an invalid first schedule and writes nothing, not even the other fields", async () => {
    const { admin, base, id } = await published([]);
    expect(await codeOf(updateSection(admin, id, { ...base, capacity: 7, meetings: [{ ...monday, endTime: "09:00" }] }))).toBe("VALIDATION");
    expect(await codeOf(updateSection(admin, id, { ...base, capacity: 7, meetings: [monday, { ...monday, startTime: "10:00", endTime: "11:00" }] }))).toBe("VALIDATION");
    const after = await findSection(admin, id);
    expect(after?.meetings).toEqual([]);
    expect(after?.capacity).toBe(30);
  });

  it("a draft with no meetings is unchanged by this: it can still be scheduled as before", async () => {
    const { admin, base } = await setup();
    const draft = await createSection(admin, base);
    expect((await updateSection(admin, draft.id, { ...base, meetings: [monday] })).meetings).toHaveLength(1);
  });

  it("a cancelled section without meetings cannot be given a schedule", async () => {
    const { admin, base, id } = await published([]);
    await cancelSection(admin, id);
    expect(await codeOf(updateSection(admin, id, { ...base, meetings: [monday] }))).toBe("SECTION_CANCELLED");
    expect((await findSection(admin, id))?.meetings).toEqual([]);
  });

  it("a cancelled section cannot be edited at all", async () => {
    const { admin, base, id } = await published();
    await cancelSection(admin, id);
    expect(await codeOf(updateSection(admin, id, { ...base, meetings: [monday, wednesday] }))).toBe("SECTION_CANCELLED");
    expect((await findSection(admin, id))?.meetings).toHaveLength(2);
  });
});

describe("database rules for meetings", () => {
  async function sectionId() {
    const { admin, base } = await setup();
    return (await createSection(admin, base)).id;
  }
  const insert = (id: string, over: Record<string, unknown> = {}) =>
    prisma.$executeRawUnsafe(
      `INSERT INTO "section_meeting" ("id","section_id","day_of_week","start_time","end_time","room","building","updated_at")
       VALUES ($1,$2,$3,$4::time,$5::time,$6,$7,now())`,
      String(over.id ?? crypto.randomUUID()),
      id,
      over.day ?? 1,
      over.start ?? "09:00",
      over.end ?? "10:00",
      over.room ?? null,
      over.building ?? null,
    );

  it("accepts a valid meeting", async () => {
    await expect(insert(await sectionId())).resolves.toBe(1);
  });

  it("rejects a day outside 1..7", async () => {
    const id = await sectionId();
    await expect(insert(id, { day: 0 })).rejects.toThrow();
    await expect(insert(id, { day: 8 })).rejects.toThrow();
  });

  it("rejects an end time that is not after the start", async () => {
    const id = await sectionId();
    await expect(insert(id, { start: "10:00", end: "10:00" })).rejects.toThrow();
    await expect(insert(id, { start: "11:00", end: "10:00" })).rejects.toThrow();
  });

  it("rejects a blank or over-long room or building", async () => {
    const id = await sectionId();
    await expect(insert(id, { room: "   " })).rejects.toThrow();
    await expect(insert(id, { building: "x".repeat(101) })).rejects.toThrow();
  });

  it("rejects a second meeting with the same day and start", async () => {
    const id = await sectionId();
    await insert(id);
    await expect(insert(id, { end: "11:00" })).rejects.toThrow();
  });

  it("rejects a meeting for a section that does not exist", async () => {
    await expect(insert("missing-section")).rejects.toThrow();
  });

  it("rejects a blank or over-long instructor name", async () => {
    const id = await sectionId();
    await expect(prisma.$executeRawUnsafe(`UPDATE "section" SET "instructor_name" = '  ' WHERE "id" = $1`, id)).rejects.toThrow();
    await expect(prisma.$executeRawUnsafe(`UPDATE "section" SET "instructor_name" = $2 WHERE "id" = $1`, id, "x".repeat(101))).rejects.toThrow();
    await expect(prisma.$executeRawUnsafe(`UPDATE "section" SET "instructor_name" = 'Dr. A' WHERE "id" = $1`, id)).resolves.toBe(1);
  });

  it("will not delete a section that still has meetings (history stays safe)", async () => {
    const id = await sectionId();
    await insert(id);
    await expect(prisma.$executeRawUnsafe(`DELETE FROM "section" WHERE "id" = $1`, id)).rejects.toThrow();
  });
});
