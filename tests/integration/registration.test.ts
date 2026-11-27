import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import { createPosterUpload } from "@/features/catalog/poster-upload/posters";
import type { ProcessedPoster } from "@/features/catalog/poster-upload/process-image";
import { classifyPersistenceError, RegistrationError } from "@/features/registration/errors";
import {
  cancelMyRegistration,
  findBrowsableSection,
  listBrowsableSections,
  listMyRegistrations,
  registerForSection,
  type RegistrationOptions,
} from "@/features/registration/registrations";
import { prisma } from "@/server/db";
import { assertConnectedToTestDatabase } from "../support/db-name";
import {
  buildWorld,
  createSection,
  fixedClock,
  insertActiveRegistration,
  NOW,
  plusMs,
  resetRegistrationData,
  T1_CLOSES,
  T1_OPENS,
  type World,
} from "../support/registration-fixtures";

// Runs against the real _test database only. The data layer under test takes a fixed clock, so no test
// depends on the real time, and nothing here sleeps.

let w: World;
const at = (moment: Date): RegistrationOptions => ({ clock: fixedClock(moment) });
const ctx = at(NOW);

beforeAll(async () => {
  // Defence in depth on top of the suffix guard in the shared setup: ask the SERVER which database this
  // connection really uses, before any test writes.
  await assertConnectedToTestDatabase(prisma);
});

beforeEach(async () => {
  // The shared setup already truncated the auth tables; this clears the catalog and registrations too.
  await resetRegistrationData();
  w = await buildWorld();
});

/** "OK" when the call succeeds, otherwise the RegistrationError code (or THROWN:... for anything else). */
async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    return "OK";
  } catch (error) {
    return error instanceof RegistrationError ? error.code : `THROWN:${error instanceof Error ? error.message : String(error)}`;
  }
}

const rowsFor = (where: Prisma.RegistrationWhereInput) => prisma.registration.findMany({ where, orderBy: { registeredAt: "asc" } });

// --- authorization ---------------------------------------------------------------------------------------

describe("authorization", () => {
  it("refuses an unknown user", async () => {
    expect(await codeOf(registerForSection("ghost", { sectionId: w.secB }, ctx))).toBe("FORBIDDEN");
    expect(await rowsFor({})).toHaveLength(0);
  });

  it("refuses an administrator in every function", async () => {
    expect(await codeOf(registerForSection(w.admin, { sectionId: w.secB }, ctx))).toBe("FORBIDDEN");
    expect(await codeOf(cancelMyRegistration(w.admin, "anything", ctx))).toBe("FORBIDDEN");
    expect(await codeOf(listMyRegistrations(w.admin, ctx))).toBe("FORBIDDEN");
    expect(await codeOf(listBrowsableSections(w.admin, {}, ctx))).toBe("FORBIDDEN");
    expect(await codeOf(findBrowsableSection(w.admin, w.secB, ctx))).toBe("FORBIDDEN");
    expect(await rowsFor({})).toHaveLength(0);
  });

  it("refuses a student who still has a temporary password, in every function", async () => {
    expect(await codeOf(registerForSection(w.pending, { sectionId: w.secB }, ctx))).toBe("FORBIDDEN");
    expect(await codeOf(cancelMyRegistration(w.pending, "anything", ctx))).toBe("FORBIDDEN");
    expect(await codeOf(listMyRegistrations(w.pending, ctx))).toBe("FORBIDDEN");
    expect(await codeOf(listBrowsableSections(w.pending, {}, ctx))).toBe("FORBIDDEN");
    expect(await rowsFor({})).toHaveLength(0);
  });

  it("checks authorization before validation: bad input from an administrator reveals nothing but FORBIDDEN", async () => {
    expect(await codeOf(registerForSection(w.admin, {}, ctx))).toBe("FORBIDDEN");
    expect(await codeOf(registerForSection("ghost", null, ctx))).toBe("FORBIDDEN");
  });

  it("lets external and BBU students register alike", async () => {
    expect(await codeOf(registerForSection(w.s1, { sectionId: w.secB }, ctx))).toBe("OK");
    expect(await codeOf(registerForSection(w.bbu, { sectionId: w.secB }, ctx))).toBe("OK");
    expect(await rowsFor({ status: "ACTIVE" })).toHaveLength(2);
  });
});

// --- validation ------------------------------------------------------------------------------------------

describe("validation", () => {
  it.each([
    ["a missing section id", {}],
    ["a blank section id", { sectionId: "  " }],
    ["a number", { sectionId: 7 }],
    ["input that is not an object", "abc"],
    ["null", null],
  ])("rejects %s", async (_label, input) => {
    expect(await codeOf(registerForSection(w.s1, input, ctx))).toBe("VALIDATION");
    expect(await rowsFor({})).toHaveLength(0);
  });

  it("reports the field that is wrong, with a translation key", async () => {
    const error = await registerForSection(w.s1, { sectionId: "" }, ctx).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RegistrationError);
    expect((error as RegistrationError).fieldErrors).toEqual({ sectionId: "required" });
  });

  it("reports an unknown section as NOT_FOUND and writes nothing", async () => {
    expect(await codeOf(registerForSection(w.s1, { sectionId: "no-such-section" }, ctx))).toBe("NOT_FOUND");
    expect(await rowsFor({})).toHaveLength(0);
  });

  it("ignores any student id, source or registrar a client tries to send", async () => {
    const dto = await registerForSection(w.s1, { sectionId: w.secB, studentId: w.s2, source: "ADMIN", registeredById: w.admin }, ctx);
    const [row] = await rowsFor({});
    expect(row).toMatchObject({ studentId: w.s1, source: "STUDENT", registeredById: w.s1 });
    expect(dto.source).toBe("STUDENT");
  });
});

// --- registering: the rules ------------------------------------------------------------------------------------

describe("registering", () => {
  it("writes the registration the way the database design expects", async () => {
    const dto = await registerForSection(w.s1, { sectionId: w.secB }, ctx);
    const rows = await rowsFor({});
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row).toMatchObject({
      id: dto.id,
      studentId: w.s1,
      sectionId: w.secB,
      courseId: w.c1,
      termId: w.t1,
      status: "ACTIVE",
      source: "STUDENT",
      registeredById: w.s1, // the student registered themself: student and registrar are the same user
      cancelledAt: null,
      cancelledById: null,
      cancelReason: null,
    });
    expect(row!.registeredAt.toISOString()).toBe(NOW.toISOString()); // the moment the rules were judged
  });

  it("returns only what a screen needs", async () => {
    const dto = await registerForSection(w.s1, { sectionId: w.secB }, ctx);
    expect(Object.keys(dto).sort()).toEqual(
      ["canCancel", "cancelReason", "cancelledAt", "id", "registeredAt", "section", "sectionCancelled", "source", "status"].sort(),
    );
    expect(Object.keys(dto.section).sort()).toEqual(
      ["course", "id", "registrationClosesAt", "registrationOpensAt", "sectionCode", "status", "term"].sort(),
    );
    expect(dto).toMatchObject({ status: "ACTIVE", source: "STUDENT", cancelReason: null, sectionCancelled: false, canCancel: true });
    expect(dto.section).toMatchObject({ id: w.secB, sectionCode: "B", status: "PUBLISHED" });
    expect(dto.section.course.code).toBe("C-1");
    expect(dto.section.term.code).toBe("T-1");
  });

  describe("section status", () => {
    it("refuses a draft section", async () => {
      expect(await codeOf(registerForSection(w.s1, { sectionId: w.secDraft }, ctx))).toBe("SECTION_NOT_OPEN");
    });

    it("refuses a cancelled section", async () => {
      expect(await codeOf(registerForSection(w.s1, { sectionId: w.secCancelled }, ctx))).toBe("SECTION_NOT_OPEN");
    });
  });

  describe("registration window (opens inclusive, closes exclusive)", () => {
    it.each<[string, Date, string]>([
      ["one millisecond before it opens", plusMs(T1_OPENS, -1), "REGISTRATION_NOT_OPEN_YET"],
      ["at the exact opening instant", T1_OPENS, "OK"],
      ["inside the window", NOW, "OK"],
      ["one millisecond before it closes", plusMs(T1_CLOSES, -1), "OK"],
      ["at the exact closing instant", T1_CLOSES, "REGISTRATION_CLOSED"],
      ["well after it closes", plusMs(T1_CLOSES, 86_400_000), "REGISTRATION_CLOSED"],
    ])("%s", async (_label, moment, expected) => {
      expect(await codeOf(registerForSection(w.s1, { sectionId: w.secB }, at(moment)))).toBe(expected);
      expect(await rowsFor({})).toHaveLength(expected === "OK" ? 1 : 0);
    });

    it("refuses a section whose term has not opened yet, and one whose term has closed", async () => {
      expect(await codeOf(registerForSection(w.s1, { sectionId: w.secFuture }, ctx))).toBe("REGISTRATION_NOT_OPEN_YET");
      expect(await codeOf(registerForSection(w.s1, { sectionId: w.secClosed }, ctx))).toBe("REGISTRATION_CLOSED");
      expect(await rowsFor({})).toHaveLength(0);
    });
  });

  describe("duplicates", () => {
    it("refuses a second registration in the same section", async () => {
      await registerForSection(w.s1, { sectionId: w.secB }, ctx);
      expect(await codeOf(registerForSection(w.s1, { sectionId: w.secB }, ctx))).toBe("ALREADY_REGISTERED");
      expect(await rowsFor({})).toHaveLength(1);
    });

    it("refuses another section of the same course in the same term", async () => {
      await registerForSection(w.s1, { sectionId: w.secB }, ctx);
      expect(await codeOf(registerForSection(w.s1, { sectionId: w.secA }, ctx))).toBe("SAME_COURSE_REGISTERED");
      expect(await rowsFor({})).toHaveLength(1);
    });

    it("allows another course in the same term", async () => {
      await registerForSection(w.s1, { sectionId: w.secB }, ctx);
      expect(await codeOf(registerForSection(w.s1, { sectionId: w.secC }, ctx))).toBe("OK");
    });

    it("allows the same course in another term", async () => {
      await insertActiveRegistration({ studentId: w.s1, sectionId: w.secB, courseId: w.c1, termId: w.t1 });
      // secFuture is the same course in another term; it is not open at NOW, so judge it inside its own window.
      const futureOpen = new Date("2027-03-15T03:00:00.000Z");
      expect(await codeOf(registerForSection(w.s1, { sectionId: w.secFuture }, at(futureOpen)))).toBe("OK");
    });

    it("lets different students take the same section and the other section of the same course", async () => {
      expect(await codeOf(registerForSection(w.s1, { sectionId: w.secB }, ctx))).toBe("OK");
      expect(await codeOf(registerForSection(w.s2, { sectionId: w.secB }, ctx))).toBe("OK");
      expect(await codeOf(registerForSection(w.s3, { sectionId: w.secA }, ctx))).toBe("OK");
    });
  });

  describe("capacity", () => {
    it("fills a section exactly and then refuses (capacity 2)", async () => {
      expect(await codeOf(registerForSection(w.s1, { sectionId: w.secA }, ctx))).toBe("OK");
      expect(await codeOf(registerForSection(w.s2, { sectionId: w.secA }, ctx))).toBe("OK");
      expect(await codeOf(registerForSection(w.s3, { sectionId: w.secA }, ctx))).toBe("SECTION_FULL");
      expect(await rowsFor({ sectionId: w.secA, status: "ACTIVE" })).toHaveLength(2);
    });

    it("counts only ACTIVE registrations: a cancelled one frees its seat", async () => {
      const first = await registerForSection(w.s1, { sectionId: w.secA }, ctx);
      await registerForSection(w.s2, { sectionId: w.secA }, ctx);
      expect(await codeOf(registerForSection(w.s3, { sectionId: w.secA }, ctx))).toBe("SECTION_FULL");
      await cancelMyRegistration(w.s1, first.id, ctx);
      expect(await codeOf(registerForSection(w.s3, { sectionId: w.secA }, ctx))).toBe("OK");
    });

    it("reports a duplicate before 'full' for a student who is already in a full section", async () => {
      await registerForSection(w.s1, { sectionId: w.secA }, ctx);
      await registerForSection(w.s2, { sectionId: w.secA }, ctx);
      expect(await codeOf(registerForSection(w.s1, { sectionId: w.secA }, ctx))).toBe("ALREADY_REGISTERED");
    });
  });
});

// --- cancelling ------------------------------------------------------------------------------------------------

describe("cancelling", () => {
  it("cancels the student's own registration and keeps it as history", async () => {
    const registered = await registerForSection(w.s1, { sectionId: w.secB }, ctx);
    const later = plusMs(NOW, 60_000);
    const cancelled = await cancelMyRegistration(w.s1, registered.id, at(later));

    expect(cancelled).toMatchObject({ id: registered.id, status: "CANCELLED", cancelReason: "STUDENT", sectionCancelled: false, canCancel: false });
    const [row] = await rowsFor({});
    expect(row).toMatchObject({ id: registered.id, status: "CANCELLED", cancelledById: w.s1, cancelReason: "STUDENT" });
    expect(row!.cancelledAt!.toISOString()).toBe(later.toISOString());
    expect(await rowsFor({})).toHaveLength(1); // not deleted
  });

  it("lets a student register again after cancelling, as a NEW row (history is kept)", async () => {
    const first = await registerForSection(w.s1, { sectionId: w.secB }, ctx);
    await cancelMyRegistration(w.s1, first.id, ctx);
    const second = await registerForSection(w.s1, { sectionId: w.secB }, ctx);

    expect(second.id).not.toBe(first.id);
    const rows = await rowsFor({});
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.id === first.id)).toMatchObject({ status: "CANCELLED" }); // never reactivated
    expect(rows.find((r) => r.id === second.id)).toMatchObject({ status: "ACTIVE" });
  });

  it("lets a student switch to the other section of the same course after cancelling", async () => {
    const first = await registerForSection(w.s1, { sectionId: w.secB }, ctx);
    expect(await codeOf(registerForSection(w.s1, { sectionId: w.secA }, ctx))).toBe("SAME_COURSE_REGISTERED");
    await cancelMyRegistration(w.s1, first.id, ctx);
    expect(await codeOf(registerForSection(w.s1, { sectionId: w.secA }, ctx))).toBe("OK");
  });

  it("refuses to cancel twice", async () => {
    const registered = await registerForSection(w.s1, { sectionId: w.secB }, ctx);
    await cancelMyRegistration(w.s1, registered.id, ctx);
    expect(await codeOf(cancelMyRegistration(w.s1, registered.id, ctx))).toBe("REGISTRATION_NOT_ACTIVE");
  });

  it("treats another student's registration, an unknown id and a malformed id alike: NOT_FOUND", async () => {
    const registered = await registerForSection(w.s1, { sectionId: w.secB }, ctx);
    expect(await codeOf(cancelMyRegistration(w.s2, registered.id, ctx))).toBe("NOT_FOUND");
    expect(await codeOf(cancelMyRegistration(w.s1, "no-such-registration", ctx))).toBe("NOT_FOUND");
    for (const bad of [null, undefined, 5, "", "   ", {}]) {
      expect(await codeOf(cancelMyRegistration(w.s1, bad, ctx))).toBe("NOT_FOUND");
    }
    expect((await rowsFor({}))[0]).toMatchObject({ status: "ACTIVE" }); // untouched
  });

  describe("deadline: until the registration window closes", () => {
    it("allows cancelling one millisecond before the window closes", async () => {
      const registered = await registerForSection(w.s1, { sectionId: w.secB }, ctx);
      expect(await codeOf(cancelMyRegistration(w.s1, registered.id, at(plusMs(T1_CLOSES, -1))))).toBe("OK");
    });

    it("refuses cancelling at the exact closing instant, and the registration stays active", async () => {
      const registered = await registerForSection(w.s1, { sectionId: w.secB }, ctx);
      expect(await codeOf(cancelMyRegistration(w.s1, registered.id, at(T1_CLOSES)))).toBe("CANCELLATION_CLOSED");
      expect((await rowsFor({}))[0]).toMatchObject({ status: "ACTIVE", cancelledAt: null });
    });

    it("allows cancelling before the window opens (an administrator may have registered the student early)", async () => {
      const early = await insertActiveRegistration({
        studentId: w.s1,
        sectionId: w.secFuture,
        courseId: w.c1,
        termId: w.tFuture,
        source: "ADMIN",
        registeredById: w.admin,
      });
      expect(await codeOf(cancelMyRegistration(w.s1, early.id, ctx))).toBe("OK"); // NOW is before tFuture opens
    });
  });
});

// --- reading ---------------------------------------------------------------------------------------------------

describe("browsing published sections", () => {
  it("lists published sections only, newest term first, then course and section code", async () => {
    const sections = await listBrowsableSections(w.s1, {}, ctx);
    expect(sections.map((s) => s.id)).toEqual([w.secFuture, w.secA, w.secB, w.secC, w.secClosed]);
    expect(sections.map((s) => s.id)).not.toContain(w.secDraft);
    expect(sections.map((s) => s.id)).not.toContain(w.secCancelled);
  });

  it("filters by term", async () => {
    const sections = await listBrowsableSections(w.s1, { termId: w.t1 }, ctx);
    expect(sections.map((s) => s.id)).toEqual([w.secA, w.secB, w.secC]);
    expect(await listBrowsableSections(w.s1, { termId: "no-such-term" }, ctx)).toEqual([]);
  });

  it("states the registration window of each section at the given moment", async () => {
    const byId = Object.fromEntries((await listBrowsableSections(w.s1, {}, ctx)).map((s) => [s.id, s]));
    expect(byId[w.secB]!.windowState).toBe("OPEN");
    expect(byId[w.secFuture]!.windowState).toBe("NOT_OPEN_YET");
    expect(byId[w.secClosed]!.windowState).toBe("CLOSED");
    expect(byId[w.secB]!.registrationOpensAt).toBe(T1_OPENS.toISOString());
    expect(byId[w.secB]!.registrationClosesAt).toBe(T1_CLOSES.toISOString());
  });

  it("shows exact seats remaining, counting only active registrations (display only)", async () => {
    const find = async (id: string) => (await listBrowsableSections(w.s3, {}, ctx)).find((s) => s.id === id)!;
    expect((await find(w.secA)).seatsRemaining).toBe(2);
    const first = await registerForSection(w.s1, { sectionId: w.secA }, ctx);
    expect((await find(w.secA)).seatsRemaining).toBe(1);
    await registerForSection(w.s2, { sectionId: w.secA }, ctx);
    expect((await find(w.secA)).seatsRemaining).toBe(0);
    await cancelMyRegistration(w.s1, first.id, ctx);
    expect((await find(w.secA)).seatsRemaining).toBe(1);
  });

  it("flags the student's own registration and a registration in another section of the same course", async () => {
    const mine = await registerForSection(w.s1, { sectionId: w.secB }, ctx);
    const sections = await listBrowsableSections(w.s1, {}, ctx);
    const byId = Object.fromEntries(sections.map((s) => [s.id, s]));
    expect(byId[w.secB]).toMatchObject({ myRegistrationId: mine.id, sameCourseRegisteredElsewhere: false });
    expect(byId[w.secA]).toMatchObject({ myRegistrationId: null, sameCourseRegisteredElsewhere: true });
    expect(byId[w.secC]).toMatchObject({ myRegistrationId: null, sameCourseRegisteredElsewhere: false });
    // Another student sees none of it.
    const other = Object.fromEntries((await listBrowsableSections(w.s2, {}, ctx)).map((s) => [s.id, s]));
    expect(other[w.secB]).toMatchObject({ myRegistrationId: null, sameCourseRegisteredElsewhere: false });
  });

  it("does not expose internal columns", async () => {
    const [section] = await listBrowsableSections(w.s1, { termId: w.t1 }, ctx);
    expect(Object.keys(section!).sort()).toEqual(
      [
        "capacity", "course", "id", "instructorName", "meetings", "myRegistrationId", "registrationClosesAt", "registrationOpensAt",
        "sameCourseRegisteredElsewhere", "sectionCode", "seatsRemaining", "term", "windowState",
      ].sort(),
    );
  });

  describe("course and term details", () => {
    it("carries the course credits and description, and the term dates, with exactly the expected fields", async () => {
      const sections = await listBrowsableSections(w.s1, { termId: w.t1 }, ctx);
      const section = sections.find((s) => s.id === w.secB)!;

      expect(Object.keys(section.course).sort()).toEqual(["code", "credits", "description", "imageKey", "posterUploadId", "titleEn", "titleKm"]);
      expect(Object.keys(section.term).sort()).toEqual(["code", "endDate", "id", "nameEn", "nameKm", "startDate"]);
      expect(section.course).toMatchObject({ code: "C-1", credits: 3, description: null });
      expect(section.term).toMatchObject({ code: "T-1", startDate: "2027-01-10", endDate: "2027-04-20" });
    });

    it("returns a course description stored in the database unchanged, in both the list and the single section", async () => {
      // Plain text must come back exactly as stored: line breaks, spaces, markup-looking text and Khmer included.
      const description = "Line one\n\n  Line two with <b>markup</b> & \"quotes\" and ខ្មែរ\n";
      await prisma.course.update({ where: { id: w.c1 }, data: { description } });

      const fromList = (await listBrowsableSections(w.s1, {}, ctx)).find((s) => s.id === w.secB)!;
      const single = (await findBrowsableSection(w.s1, w.secB, ctx))!;
      expect(fromList.course.description).toBe(description);
      expect(single.course.description).toBe(description);
      // A course without a description still reports null, and the other course is not affected.
      const other = (await listBrowsableSections(w.s1, {}, ctx)).find((s) => s.id === w.secC)!;
      expect(other.course.description).toBeNull();
    });

    it("returns the term dates as exact YYYY-MM-DD text for every term, in the list and in the single-section function", async () => {
      const list = await listBrowsableSections(w.s1, {}, ctx);
      const byId = Object.fromEntries(list.map((s) => [s.id, s]));

      // The fixtures give each term its start date and an end date 100 days later.
      expect(byId[w.secB]!.term).toMatchObject({ startDate: "2027-01-10", endDate: "2027-04-20" });
      expect(byId[w.secFuture]!.term).toMatchObject({ startDate: "2027-05-01", endDate: "2027-08-09" });
      expect(byId[w.secClosed]!.term).toMatchObject({ startDate: "2026-03-01", endDate: "2026-06-09" });

      for (const section of list) {
        expect(section.term.startDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(section.term.endDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        // The single-section function reports the same details as the list.
        const single = (await findBrowsableSection(w.s1, section.id, ctx))!;
        expect(single.term).toEqual(section.term);
        expect(single.course).toEqual(section.course);
      }
    });

    it("keeps the term dates and the registration window apart: the window stays a full instant, the dates stay a day", async () => {
      const [section] = await listBrowsableSections(w.s1, { termId: w.t1 }, ctx);
      expect(section!.registrationOpensAt).toBe(T1_OPENS.toISOString()); // an instant, with time and zone
      expect(section!.term.startDate).toBe("2027-01-10"); // a day only
      expect(section!.term.startDate).not.toContain("T");
    });
  });

  it("finds one published section, and nothing for a draft, a cancelled or an unknown one", async () => {
    expect((await findBrowsableSection(w.s1, w.secB, ctx))?.id).toBe(w.secB);
    expect(await findBrowsableSection(w.s1, w.secDraft, ctx)).toBeNull();
    expect(await findBrowsableSection(w.s1, w.secCancelled, ctx)).toBeNull();
    expect(await findBrowsableSection(w.s1, "no-such-section", ctx)).toBeNull();
  });
});

describe("listing my registrations", () => {
  it("lists only the student's own, active first and then history, newest first", async () => {
    const first = await registerForSection(w.s1, { sectionId: w.secB }, at(plusMs(NOW, 1_000)));
    await cancelMyRegistration(w.s1, first.id, at(plusMs(NOW, 2_000)));
    const second = await registerForSection(w.s1, { sectionId: w.secA }, at(plusMs(NOW, 3_000)));
    const third = await registerForSection(w.s1, { sectionId: w.secC }, at(plusMs(NOW, 4_000)));
    await registerForSection(w.s2, { sectionId: w.secB }, ctx); // someone else's: must not appear

    const list = await listMyRegistrations(w.s1, ctx);
    expect(list.map((r) => r.id)).toEqual([third.id, second.id, first.id]);
    expect(list.map((r) => r.status)).toEqual(["ACTIVE", "ACTIVE", "CANCELLED"]);
  });

  it("returns an empty list for a student with no registrations", async () => {
    expect(await listMyRegistrations(w.s3, ctx)).toEqual([]);
  });

  it("hints whether a registration can still be cancelled, at the given moment", async () => {
    await registerForSection(w.s1, { sectionId: w.secB }, ctx);
    expect((await listMyRegistrations(w.s1, at(plusMs(T1_CLOSES, -1))))[0]!.canCancel).toBe(true);
    expect((await listMyRegistrations(w.s1, at(T1_CLOSES)))[0]!.canCancel).toBe(false);
  });

  it("marks a registration cancelled because its section was cancelled", async () => {
    await prisma.registration.create({
      data: {
        studentId: w.s1,
        sectionId: w.secC,
        courseId: w.c2,
        termId: w.t1,
        status: "CANCELLED",
        source: "STUDENT",
        registeredById: w.s1,
        registeredAt: NOW,
        cancelledAt: plusMs(NOW, 1_000),
        cancelledById: w.admin,
        cancelReason: "SECTION_CANCELLED",
      },
    });
    const [only] = await listMyRegistrations(w.s1, ctx);
    expect(only).toMatchObject({ status: "CANCELLED", cancelReason: "SECTION_CANCELLED", sectionCancelled: true, canCancel: false });
  });
});

// --- the database backstop: the real shape of a unique violation --------------------------------------------------

describe("the shape of real unique violations (pins what the error mapping reads)", () => {
  const base = (sectionId: string) => ({
    studentId: "s1",
    sectionId,
    courseId: "",
    termId: "",
    source: "STUDENT" as const,
    registeredById: "s1",
  });

  async function insertDirect(sectionId: string) {
    const section = await prisma.section.findUniqueOrThrow({ where: { id: sectionId }, select: { courseId: true, termId: true } });
    return prisma.registration.create({ data: { ...base(sectionId), courseId: section.courseId, termId: section.termId } });
  }

  it("a second section of the same course and term, inserted without the lock, is refused by the course-and-term index", async () => {
    await insertDirect(w.secB);
    const error = await insertDirect(w.secA).then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(Prisma.PrismaClientKnownRequestError);
    expect((error as Prisma.PrismaClientKnownRequestError).code).toBe("P2002");
    expect(classifyPersistenceError(error)).toBe("UNIQUE_COURSE_TERM");
  });

  it("the same section twice is refused by one of the two indexes, and either way it reads as a duplicate", async () => {
    await insertDirect(w.secB);
    const error = await insertDirect(w.secB).then(
      () => null,
      (e: unknown) => e,
    );
    // The same student, section, course and term break BOTH indexes; PostgreSQL reports whichever it checks first.
    expect(["UNIQUE_SECTION", "UNIQUE_COURSE_TERM"]).toContain(classifyPersistenceError(error));
  });

  it("a raw INSERT reports the index name in the message, and it is classified the same way", async () => {
    await insertDirect(w.secB);
    const error = await prisma
      .$executeRawUnsafe(
        `INSERT INTO "registration" (id, student_id, section_id, course_id, term_id, source, registered_by_id)
         VALUES ('raw-1', 's1', '${w.secA}', '${w.c1}', '${w.t1}', 'STUDENT', 's1')`,
      )
      .then(
        () => null,
        (e: unknown) => e,
      );
    expect((error as Prisma.PrismaClientKnownRequestError).code).toBe("P2010");
    expect(classifyPersistenceError(error)).toBe("UNIQUE_COURSE_TERM");
  });

  it("a section a student already left (cancelled) is not a duplicate", async () => {
    const section = await createSection({ courseId: w.c2, termId: w.t1, sectionCode: "Z" });
    await insertDirect(section.id);
    await prisma.registration.updateMany({
      where: { studentId: "s1", sectionId: section.id },
      data: { status: "CANCELLED", cancelledAt: NOW, cancelledById: "s1", cancelReason: "STUDENT" },
    });
    await insertDirect(section.id); // allowed
    expect(await rowsFor({ sectionId: section.id })).toHaveLength(2);
  });
});

// --- Course poster on the student screens -----------------------------------------------------------------------
// The browse and registration data carry the course's poster key. Only one of the 12 known keys is ever returned:
// anything else stored in the table reads as null, so the screen shows the neutral fallback.

describe("course poster key in student data", () => {
  const setKey = async (key: string | null) => {
    const section = await prisma.section.findUniqueOrThrow({ where: { id: w.secB }, select: { courseId: true } });
    await prisma.$executeRawUnsafe(`UPDATE course SET image_key = $1 WHERE id = $2`, key, section.courseId);
  };

  it("browse and the detail page carry the chosen poster, and null when there is none", async () => {
    expect((await findBrowsableSection(w.s1, w.secB, ctx))?.course.imageKey).toBeNull();
    await setKey("networking");
    const listed = (await listBrowsableSections(w.s1, { termId: w.t1 }, ctx)).find((s) => s.id === w.secB);
    expect(listed?.course.imageKey).toBe("networking");
    expect((await findBrowsableSection(w.s1, w.secB, ctx))?.course.imageKey).toBe("networking");
  });

  it("a stored key that is not one of the 12 reads as null", async () => {
    await setKey("chemistry");
    expect((await findBrowsableSection(w.s1, w.secB, ctx))?.course.imageKey).toBeNull();
    const listed = (await listBrowsableSections(w.s1, { termId: w.t1 }, ctx)).find((s) => s.id === w.secB);
    expect(listed?.course.imageKey).toBeNull();
  });

  it("registering, listing and cancelling carry the poster key too, with the same known-key rule", async () => {
    await setKey("accounting");
    const registered = await registerForSection(w.s1, { sectionId: w.secB }, ctx);
    expect(registered.section.course.imageKey).toBe("accounting");

    const mine = await listMyRegistrations(w.s1, ctx);
    expect(mine[0]?.section.course.imageKey).toBe("accounting");

    await setKey("chemistry");
    expect((await listMyRegistrations(w.s1, ctx))[0]?.section.course.imageKey).toBeNull();

    const cancelled = await cancelMyRegistration(w.s1, registered.id, ctx);
    expect(cancelled.section.course.imageKey).toBeNull();
  });
});

// --- Uploaded course poster on the student screens ---------------------------------------------------------------
// The data carries only the upload's id (never its bytes or any other detail); the picture is fetched from the
// signed-in image route. A course shows either an upload or a built-in key (the table forbids both at once).

describe("uploaded course poster in student data", () => {
  const fakePoster = (): ProcessedPoster => ({
    large: { bytes: Buffer.alloc(64, 1), width: 1280, height: 720 },
    small: { bytes: Buffer.alloc(32, 1), width: 640, height: 360 },
    source: { format: "png", width: 1600, height: 900 },
  });

  /** Creates an upload and attaches it to the course of section B (raw SQL: the course form is not part of this phase). */
  const attachUpload = async () => {
    const { id } = await createPosterUpload(w.admin, fakePoster(), { clock: fixedClock(NOW) });
    const section = await prisma.section.findUniqueOrThrow({ where: { id: w.secB }, select: { courseId: true } });
    await prisma.$executeRawUnsafe(`UPDATE course SET poster_upload_id = $1::uuid WHERE id = $2`, id, section.courseId);
    return id;
  };

  beforeEach(async () => {
    // The courses were just reset (so nothing points at an upload); this removes uploads left by an earlier test.
    await prisma.$executeRawUnsafe('DELETE FROM "course_poster_upload"');
  });

  it("is null when the course has no uploaded poster", async () => {
    expect((await findBrowsableSection(w.s1, w.secB, ctx))?.course.posterUploadId).toBeNull();
    const listed = (await listBrowsableSections(w.s1, { termId: w.t1 }, ctx)).find((s) => s.id === w.secB);
    expect(listed?.course.posterUploadId).toBeNull();
  });

  it("browse and the detail page carry the upload id, and nothing else about the upload", async () => {
    const id = await attachUpload();
    const listed = (await listBrowsableSections(w.s1, { termId: w.t1 }, ctx)).find((s) => s.id === w.secB);
    expect(listed?.course.posterUploadId).toBe(id);
    const detail = await findBrowsableSection(w.s1, w.secB, ctx);
    expect(detail?.course.posterUploadId).toBe(id);
    // Only the id: no bytes, sizes, owner or time leak into the student's data.
    expect(JSON.stringify(detail?.course)).not.toMatch(/bytes|width|height|uploadedBy|createdAt/i);
  });

  it("registering, listing and cancelling carry the upload id too", async () => {
    const id = await attachUpload();
    const registered = await registerForSection(w.s1, { sectionId: w.secB }, ctx);
    expect(registered.section.course.posterUploadId).toBe(id);
    expect((await listMyRegistrations(w.s1, ctx))[0]?.section.course.posterUploadId).toBe(id);
    expect((await cancelMyRegistration(w.s1, registered.id, ctx)).section.course.posterUploadId).toBe(id);
  });

  it("a course with a built-in poster has a null upload id, and its key is still returned", async () => {
    const section = await prisma.section.findUniqueOrThrow({ where: { id: w.secB }, select: { courseId: true } });
    await prisma.$executeRawUnsafe(`UPDATE course SET image_key = 'networking' WHERE id = $1`, section.courseId);
    const course = (await findBrowsableSection(w.s1, w.secB, ctx))?.course;
    expect(course?.imageKey).toBe("networking");
    expect(course?.posterUploadId).toBeNull();
  });
});
