import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { listSectionUsage } from "@/features/catalog/usage";
import { prisma } from "@/server/db";
import { assertConnectedToTestDatabase } from "../support/db-name";
import { createAdmin, createCourse, createSection, createStudent, createTerm, NOW, plusMs, resetRegistrationData } from "../support/registration-fixtures";

// The section counts shown in the admin lists, against the real eduschedule_test database.

const HOUR = 60 * 60 * 1000;

beforeAll(async () => {
  await assertConnectedToTestDatabase(prisma);
});

beforeEach(async () => {
  await resetRegistrationData();
});

describe("listSectionUsage", () => {
  it("is for administrators only", async () => {
    await createStudent("s1");
    await expect(listSectionUsage("s1", "courseId")).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("counts drafts and published sections, leaves cancelled ones out, and says zero for what is never used", async () => {
    const admin = await createAdmin();
    const term = await createTerm("T1", NOW, plusMs(NOW, HOUR), "2027-01-10");
    const [used, unused] = [await createCourse("USED1"), await createCourse("FREE1")];
    const statuses = ["PUBLISHED", "PUBLISHED", "DRAFT", "CANCELLED"] as const;
    for (const [i, status] of statuses.entries()) await createSection({ courseId: used.id, termId: term.id, sectionCode: `S${i}`, status });

    const byCourse = await listSectionUsage(admin.id, "courseId");
    expect(byCourse(used.id)).toEqual({ total: 3, published: 2 });
    expect(byCourse(unused.id)).toEqual({ total: 0, published: 0 });
    expect((await listSectionUsage(admin.id, "termId"))(term.id)).toEqual({ total: 3, published: 2 });
  });
});
