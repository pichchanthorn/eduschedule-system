import { randomUUID } from "node:crypto";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createCourse, findCourse, updateCourse } from "@/features/catalog/courses";
import { CatalogError } from "@/features/catalog/errors";
import {
  POSTER_UPLOAD_TTL_MS,
  createPosterUpload,
  deletePosterUpload,
  purgeStalePosterUploads,
  readPosterForViewer,
} from "@/features/catalog/poster-upload/posters";
import { processPosterImage, type ProcessedPoster } from "@/features/catalog/poster-upload/process-image";
import { prisma } from "@/server/db";
import { createAdminUser, createExternalStudent, resetCatalogTables, validCourse } from "../support/catalog-fixtures";
import { waitUntilBlocked, withOpenTransaction } from "../support/concurrency";
import { assertConnectedToTestDatabase } from "../support/db-name";
import { makePng, metadataOf } from "../support/poster-fixtures";

// The data layer for custom course posters, against the real eduschedule_test database: storing an upload, reading it
// back, claiming it when a course is saved, replacing and removing it, and the 24-hour cleanup. Every time-dependent
// rule uses a fixed clock, so nothing here depends on the real time and nothing sleeps.
//
// Uploads are made with createPosterUpload at the fixed "now". To get an old one, the tests insert a row directly with
// an old created_at (not through createPosterUpload, which also runs the cleanup).

const NOW = new Date("2026-11-14T10:00:00.000Z");
const HOUR = 60 * 60 * 1000;
const at = (moment: Date) => () => moment;
const clock = at(NOW);
const opts = { clock };

/** A converted poster with tiny bytes that satisfy the table's CHECK constraints (the real converter has its own tests). */
function fakePoster(tag = 1): ProcessedPoster {
  return {
    large: { bytes: Buffer.alloc(64, tag), width: 1280, height: 720 },
    small: { bytes: Buffer.alloc(32, tag), width: 640, height: 360 },
    source: { format: "png", width: 1600, height: 900 },
  };
}

beforeAll(async () => {
  await assertConnectedToTestDatabase(prisma);
});

beforeEach(async () => {
  await resetCatalogTables(); // also empties the uploads table
  await createAdminUser("admin-1");
  await createAdminUser("admin-2");
  await createExternalStudent("student-1");
});

// --- helpers -----------------------------------------------------------------------------------------------------

const newUpload = async (admin = "admin-1", tag = 1) => (await createPosterUpload(admin, fakePoster(tag), opts)).id;

/** Inserts an upload that is already `ageMs` old at NOW. Raw SQL, so it does not trigger the cleanup. */
async function insertAgedUpload(admin: string, ageMs: number): Promise<string> {
  const id = randomUUID();
  await prisma.$executeRawUnsafe(
    `INSERT INTO "course_poster_upload"
       ("id", "uploaded_by_id", "large_bytes", "large_width", "large_height", "small_bytes", "small_width", "small_height",
        "source_format", "source_width", "source_height", "created_at")
     VALUES ($1, $2, $3, 1280, 720, $4, 640, 360, 'png', 1600, 900, $5::timestamp)`,
    id,
    admin,
    Buffer.alloc(16, 5),
    Buffer.alloc(8, 5),
    new Date(NOW.getTime() - ageMs).toISOString(),
  );
  return id;
}

const ageTo = (id: string, ageMs: number) =>
  prisma.$executeRawUnsafe(`UPDATE "course_poster_upload" SET "created_at" = $1::timestamp WHERE "id" = $2`, new Date(NOW.getTime() - ageMs).toISOString(), id);

const uploadIds = async () => (await prisma.coursePosterUpload.findMany({ select: { id: true } })).map((r) => r.id).sort();
const posterOf = (courseId: string) =>
  prisma.course.findUniqueOrThrow({ where: { id: courseId }, select: { imageKey: true, posterUploadId: true, code: true, titleEn: true } });

/** "OK", or the catalog error code, or THROWN:... for anything unexpected. */
async function outcome(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    return "OK";
  } catch (error) {
    return error instanceof CatalogError ? error.code : `THROWN:${error instanceof Error ? `${error.name}: ${error.message}` : String(error)}`;
  }
}

async function failureOf(promise: Promise<unknown>): Promise<CatalogError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof CatalogError) return error;
    throw error;
  }
  throw new Error("expected the call to fail");
}

const course = (code: string, extra: Record<string, unknown> = {}) => ({ ...validCourse, code, ...extra });

// --- creating an upload ------------------------------------------------------------------------------------------

describe("creating an upload", () => {
  it("stores the picture, owned by the acting admin, stamped with the clock's UTC time", async () => {
    const poster = fakePoster(3);
    const { id } = await createPosterUpload("admin-1", poster, opts);

    const row = await prisma.coursePosterUpload.findUniqueOrThrow({ where: { id } });
    expect(row.uploadedById).toBe("admin-1");
    expect(Buffer.from(row.largeBytes).equals(poster.large.bytes)).toBe(true);
    expect(Buffer.from(row.smallBytes).equals(poster.small.bytes)).toBe(true);
    expect([row.largeWidth, row.largeHeight, row.smallWidth, row.smallHeight]).toEqual([1280, 720, 640, 360]);
    expect([row.sourceFormat, row.sourceWidth, row.sourceHeight]).toEqual(["png", 1600, 900]);
    const [stored] = await prisma.$queryRawUnsafe<{ text: string }[]>(`SELECT "created_at"::text AS text FROM "course_poster_upload" WHERE "id" = $1`, id);
    expect(stored?.text).toBe("2026-11-14 10:00:00");
  });

  it("stores a real converted picture: both variants are WebP files of the right size", async () => {
    const processed = await processPosterImage(await makePng(1600, 900));
    const { id } = await createPosterUpload("admin-1", processed, opts);
    const row = await prisma.coursePosterUpload.findUniqueOrThrow({ where: { id } });
    const large = await metadataOf(row.largeBytes);
    const small = await metadataOf(row.smallBytes);
    expect([large.format, large.width, large.height]).toEqual(["webp", 1280, 720]);
    expect([small.format, small.width, small.height]).toEqual(["webp", 640, 360]);
  });

  it("the owner is always the acting admin: a different owner smuggled into the data is ignored", async () => {
    const sneaky = { ...fakePoster(), uploadedById: "admin-2" } as ProcessedPoster;
    const { id } = await createPosterUpload("admin-1", sneaky, opts);
    expect((await prisma.coursePosterUpload.findUniqueOrThrow({ where: { id } })).uploadedById).toBe("admin-1");
  });

  it("refuses a student, an admin with a temporary password, and an unknown user, and stores nothing", async () => {
    await createAdminUser("admin-pending", { mustChangePassword: true });
    for (const actor of ["student-1", "admin-pending", "ghost"]) {
      expect(await outcome(createPosterUpload(actor, fakePoster(), opts))).toBe("FORBIDDEN");
    }
    expect(await uploadIds()).toEqual([]);
  });
});

// --- reading an upload -------------------------------------------------------------------------------------------

describe("reading an upload", () => {
  it("an admin can read both variants of an upload that is not saved yet", async () => {
    const id = await newUpload("admin-1", 4);
    const large = await readPosterForViewer("admin-1", id, "large");
    const small = await readPosterForViewer("admin-1", id, "small");
    expect(large && [Buffer.from(large.bytes).equals(Buffer.alloc(64, 4)), large.width, large.height]).toEqual([true, 1280, 720]);
    expect(small && [Buffer.from(small.bytes).equals(Buffer.alloc(32, 4)), small.width, small.height]).toEqual([true, 640, 360]);
    // Any admin may see it (it is the preview), not only the one who uploaded it.
    expect(await readPosterForViewer("admin-2", id, "large")).not.toBeNull();
  });

  it("a student cannot read an unclaimed upload, but can once a course has claimed it", async () => {
    const id = await newUpload();
    expect(await readPosterForViewer("student-1", id, "large")).toBeNull();
    expect(await readPosterForViewer("student-1", id, "small")).toBeNull();

    await createCourse("admin-1", course("A-1", { posterUploadId: id }), opts);
    expect(await readPosterForViewer("student-1", id, "large")).not.toBeNull();
    expect(await readPosterForViewer("student-1", id, "small")).not.toBeNull();
  });

  it("returns nothing for an unknown id or one that is not a real id", async () => {
    expect(await readPosterForViewer("admin-1", randomUUID(), "large")).toBeNull();
    expect(await readPosterForViewer("admin-1", "not-a-uuid", "small")).toBeNull();
    expect(await readPosterForViewer("admin-1", "", "large")).toBeNull();
  });

  it("refuses an unknown viewer and a user with a temporary password", async () => {
    const id = await newUpload();
    await createExternalStudent("student-pending");
    await prisma.user.update({ where: { id: "student-pending" }, data: { mustChangePassword: true } });
    expect(await outcome(readPosterForViewer("ghost", id, "large"))).toBe("FORBIDDEN");
    expect(await outcome(readPosterForViewer("student-pending", id, "large"))).toBe("FORBIDDEN");
  });
});

// --- claiming --------------------------------------------------------------------------------------------------

describe("claiming an upload when a course is created", () => {
  it("attaches the upload to the new course and clears the built-in key", async () => {
    const id = await newUpload();
    const created = await createCourse("admin-1", course("A-1", { posterUploadId: id }), opts);
    expect(created.posterUploadId).toBe(id);
    expect(created.imageKey).toBeNull();
    expect(await posterOf(created.id)).toMatchObject({ imageKey: null, posterUploadId: id });
    expect(await uploadIds()).toEqual([id]);
  });

  it("an explicit imageKey of null next to an upload is fine (the upload is the choice)", async () => {
    const id = await newUpload();
    const created = await createCourse("admin-1", course("A-1", { imageKey: null, posterUploadId: id }), opts);
    expect(created.posterUploadId).toBe(id);
  });

  it("a course created without a poster has none", async () => {
    const created = await createCourse("admin-1", course("A-1"), opts);
    expect(created).toMatchObject({ imageKey: null, posterUploadId: null });
  });
});

describe("claiming an upload for an existing course", () => {
  it("attaches the upload, and the course reads back with it", async () => {
    const created = await createCourse("admin-1", course("A-1"), opts);
    const id = await newUpload();
    const updated = await updateCourse("admin-1", created.id, course("A-1", { posterUploadId: id }), opts);
    expect(updated.posterUploadId).toBe(id);
    expect((await findCourse("admin-1", created.id))?.posterUploadId).toBe(id);
  });

  it("an edit that does not mention the poster leaves the uploaded poster alone", async () => {
    const id = await newUpload();
    const created = await createCourse("admin-1", course("A-1", { posterUploadId: id }), opts);
    const updated = await updateCourse("admin-1", created.id, course("A-1", { titleEn: "Renamed", credits: 5 }), opts);
    expect(updated).toMatchObject({ titleEn: "Renamed", credits: 5, posterUploadId: id });
    expect(await uploadIds()).toEqual([id]);
  });

  it("saving the poster the course already has is accepted, even when that upload is far older than 24 hours", async () => {
    const id = await newUpload();
    const created = await createCourse("admin-1", course("A-1", { posterUploadId: id }), opts);
    await ageTo(id, 400 * HOUR);
    const again = await updateCourse("admin-1", created.id, course("A-1", { posterUploadId: id }), opts);
    expect(again.posterUploadId).toBe(id);
    expect(await uploadIds()).toEqual([id]);
  });

  it("another admin may re-save the course's current poster (nothing new is claimed)", async () => {
    const id = await newUpload("admin-1");
    const created = await createCourse("admin-1", course("A-1", { posterUploadId: id }), opts);
    const again = await updateCourse("admin-2", created.id, course("A-1", { posterUploadId: id }), opts);
    expect(again.posterUploadId).toBe(id);
  });
});

describe("replacing and removing an uploaded poster", () => {
  async function courseWithUpload() {
    const first = await newUpload();
    const created = await createCourse("admin-1", course("A-1", { posterUploadId: first }), opts);
    return { courseId: created.id, first };
  }

  it("replacing: the course takes the new upload and the old record is deleted", async () => {
    const { courseId } = await courseWithUpload();
    const second = await newUpload("admin-1", 2);
    const updated = await updateCourse("admin-1", courseId, course("A-1", { posterUploadId: second }), opts);
    expect(updated.posterUploadId).toBe(second);
    expect(await uploadIds()).toEqual([second]); // the first upload's record is gone
  });

  it("switching to a built-in poster sets the key, clears the upload, and deletes its record", async () => {
    const { courseId } = await courseWithUpload();
    const updated = await updateCourse("admin-1", courseId, course("A-1", { imageKey: "networking" }), opts);
    expect(updated).toMatchObject({ imageKey: "networking", posterUploadId: null });
    expect(await posterOf(courseId)).toMatchObject({ imageKey: "networking", posterUploadId: null });
    expect(await uploadIds()).toEqual([]);
  });

  it("switching to Automatic (imageKey null) clears both and deletes the record", async () => {
    const { courseId } = await courseWithUpload();
    const updated = await updateCourse("admin-1", courseId, course("A-1", { imageKey: null }), opts);
    expect(updated).toMatchObject({ imageKey: null, posterUploadId: null });
    expect(await uploadIds()).toEqual([]);
  });

  it("an empty imageKey from a form means Automatic too", async () => {
    const { courseId } = await courseWithUpload();
    await updateCourse("admin-1", courseId, course("A-1", { imageKey: "" }), opts);
    expect(await posterOf(courseId)).toMatchObject({ imageKey: null, posterUploadId: null });
    expect(await uploadIds()).toEqual([]);
  });

  it("posterUploadId null clears both choices and deletes the record", async () => {
    const { courseId } = await courseWithUpload();
    const updated = await updateCourse("admin-1", courseId, course("A-1", { posterUploadId: null }), opts);
    expect(updated).toMatchObject({ imageKey: null, posterUploadId: null });
    expect(await uploadIds()).toEqual([]);
  });

  it("posterUploadId null next to a built-in key chooses the built-in poster", async () => {
    const { courseId } = await courseWithUpload();
    await updateCourse("admin-1", courseId, course("A-1", { imageKey: "networking", posterUploadId: null }), opts);
    expect(await posterOf(courseId)).toMatchObject({ imageKey: "networking", posterUploadId: null });
    expect(await uploadIds()).toEqual([]);
  });

  it("replacing a built-in poster with an upload clears the key", async () => {
    const created = await createCourse("admin-1", course("A-1", { imageKey: "networking" }), opts);
    const id = await newUpload();
    await updateCourse("admin-1", created.id, course("A-1", { posterUploadId: id }), opts);
    expect(await posterOf(created.id)).toMatchObject({ imageKey: null, posterUploadId: id });
  });

  it("only the course's own previous upload is deleted: another course's upload is untouched", async () => {
    const { courseId } = await courseWithUpload();
    const otherUpload = await newUpload("admin-1", 3);
    const other = await createCourse("admin-1", course("B-1", { posterUploadId: otherUpload }), opts);
    await updateCourse("admin-1", courseId, course("A-1", { imageKey: "networking" }), opts);
    expect(await uploadIds()).toEqual([otherUpload]);
    expect((await posterOf(other.id)).posterUploadId).toBe(otherUpload);
  });
});

describe("conflicting or malformed poster input", () => {
  it("a built-in key and an upload together are refused with one message on posterUploadId, and nothing changes", async () => {
    const id = await newUpload();
    const created = await createCourse("admin-1", course("A-1"), opts);
    const error = await failureOf(updateCourse("admin-1", created.id, course("A-1", { imageKey: "networking", posterUploadId: id }), opts));
    expect(error.code).toBe("VALIDATION");
    expect(error.fieldErrors).toEqual({ posterUploadId: "invalidChoice" });
    expect(await posterOf(created.id)).toMatchObject({ imageKey: null, posterUploadId: null });
    expect(await uploadIds()).toEqual([id]); // the upload was not used up
    expect(await prisma.course.count()).toBe(1);
  });

  it("the same conflict is refused when creating, and creates nothing", async () => {
    const id = await newUpload();
    const error = await failureOf(createCourse("admin-1", course("A-1", { imageKey: "networking", posterUploadId: id }), opts));
    expect(error.fieldErrors).toEqual({ posterUploadId: "invalidChoice" });
    expect(await prisma.course.count()).toBe(0);
  });

  it("an id that is not a uuid is refused as invalid, not looked up", async () => {
    const error = await failureOf(createCourse("admin-1", course("A-1", { posterUploadId: "not-a-uuid" }), opts));
    expect(error).toMatchObject({ code: "VALIDATION", fieldErrors: { posterUploadId: "invalidChoice" } });
  });
});

// --- a save that fails ------------------------------------------------------------------------------------------

describe("a course save that fails", () => {
  it("keeps the current poster, does not use up the new upload, and the retry works", async () => {
    const first = await newUpload("admin-1", 1);
    const a = await createCourse("admin-1", course("A-1", { posterUploadId: first }), opts);
    await createCourse("admin-1", course("TAKEN"), opts);
    const second = await newUpload("admin-1", 2);

    // The code is already taken, so the save fails after the new upload was checked.
    expect(await outcome(updateCourse("admin-1", a.id, course("TAKEN", { posterUploadId: second }), opts))).toBe("COURSE_CODE_TAKEN");

    expect(await posterOf(a.id)).toMatchObject({ code: "A-1", posterUploadId: first, imageKey: null });
    expect(await uploadIds()).toEqual([first, second].sort()); // the old one is still there, the new one is untouched
    expect(await prisma.course.count({ where: { posterUploadId: second } })).toBe(0); // and still free

    // The retry with a free code succeeds, using the SAME upload: no second upload is needed.
    const retried = await updateCourse("admin-1", a.id, course("A-2", { posterUploadId: second }), opts);
    expect(retried.posterUploadId).toBe(second);
    expect(await uploadIds()).toEqual([second]); // the old one goes only now
  });

  it("a failed create leaves the upload free for the next attempt", async () => {
    await createCourse("admin-1", course("TAKEN"), opts);
    const id = await newUpload();
    expect(await outcome(createCourse("admin-1", course("TAKEN", { posterUploadId: id }), opts))).toBe("COURSE_CODE_TAKEN");
    expect(await prisma.course.count()).toBe(1);
    expect(await uploadIds()).toEqual([id]);

    const created = await createCourse("admin-1", course("FREE", { posterUploadId: id }), opts);
    expect(created.posterUploadId).toBe(id);
  });

  it("updating a course that does not exist is NOT_FOUND and leaves the upload alone", async () => {
    const id = await newUpload();
    expect(await outcome(updateCourse("admin-1", randomUUID(), course("A-1", { posterUploadId: id }), opts))).toBe("NOT_FOUND");
    expect(await uploadIds()).toEqual([id]);
  });

  it("a built-in change that fails (duplicate code) keeps the uploaded poster and its record", async () => {
    const id = await newUpload();
    const a = await createCourse("admin-1", course("A-1", { posterUploadId: id }), opts);
    await createCourse("admin-1", course("TAKEN"), opts);
    expect(await outcome(updateCourse("admin-1", a.id, course("TAKEN", { imageKey: "networking" }), opts))).toBe("COURSE_CODE_TAKEN");
    expect(await posterOf(a.id)).toMatchObject({ imageKey: null, posterUploadId: id });
    expect(await uploadIds()).toEqual([id]);
  });
});

// --- who may claim what ---------------------------------------------------------------------------------------------

describe("claim rules", () => {
  it("another admin's upload cannot be claimed (creating or updating), and nothing changes", async () => {
    const mine = await newUpload("admin-1");
    const a = await createCourse("admin-2", course("A-1"), opts);
    expect(await outcome(updateCourse("admin-2", a.id, course("A-1", { posterUploadId: mine }), opts))).toBe("POSTER_UPLOAD_NOT_FOUND");
    expect(await outcome(createCourse("admin-2", course("A-2", { posterUploadId: mine }), opts))).toBe("POSTER_UPLOAD_NOT_FOUND");
    expect(await posterOf(a.id)).toMatchObject({ posterUploadId: null });
    expect(await prisma.course.count()).toBe(1);
    expect(await uploadIds()).toEqual([mine]);
    expect(await prisma.course.count({ where: { posterUploadId: mine } })).toBe(0);
  });

  it("a refused claim leaves the course's current uploaded poster in place", async () => {
    const current = await newUpload("admin-2", 1);
    const a = await createCourse("admin-2", course("A-1", { posterUploadId: current }), opts);
    const theirs = await newUpload("admin-1", 2);
    expect(await outcome(updateCourse("admin-2", a.id, course("A-1", { posterUploadId: theirs }), opts))).toBe("POSTER_UPLOAD_NOT_FOUND");
    expect(await posterOf(a.id)).toMatchObject({ posterUploadId: current });
    expect(await uploadIds()).toEqual([current, theirs].sort());
  });

  it("an upload that does not exist cannot be claimed", async () => {
    expect(await outcome(createCourse("admin-1", course("A-1", { posterUploadId: randomUUID() }), opts))).toBe("POSTER_UPLOAD_NOT_FOUND");
    expect(await prisma.course.count()).toBe(0);
  });

  it("an upload used by another course cannot be claimed again (creating or updating)", async () => {
    const id = await newUpload();
    const first = await createCourse("admin-1", course("A-1", { posterUploadId: id }), opts);
    const second = await createCourse("admin-1", course("B-1"), opts);
    expect(await outcome(updateCourse("admin-1", second.id, course("B-1", { posterUploadId: id }), opts))).toBe("POSTER_UPLOAD_NOT_FOUND");
    expect(await outcome(createCourse("admin-1", course("C-1", { posterUploadId: id }), opts))).toBe("POSTER_UPLOAD_NOT_FOUND");
    expect((await posterOf(first.id)).posterUploadId).toBe(id);
    expect((await posterOf(second.id)).posterUploadId).toBeNull();
    expect(await prisma.course.count({ where: { posterUploadId: id } })).toBe(1);
  });

  describe("the 24-hour rule (by the injected clock)", () => {
    it("an upload that is 23 hours old, and one exactly 24 hours old, can still be claimed", async () => {
      const a = await insertAgedUpload("admin-1", 23 * HOUR);
      const b = await insertAgedUpload("admin-1", POSTER_UPLOAD_TTL_MS);
      expect(await outcome(createCourse("admin-1", course("A-1", { posterUploadId: a }), opts))).toBe("OK");
      expect(await outcome(createCourse("admin-1", course("B-1", { posterUploadId: b }), opts))).toBe("OK");
    });

    it("an upload one millisecond past 24 hours old is expired and cannot be claimed", async () => {
      const id = await insertAgedUpload("admin-1", POSTER_UPLOAD_TTL_MS + 1);
      expect(await outcome(createCourse("admin-1", course("A-1", { posterUploadId: id }), opts))).toBe("POSTER_UPLOAD_NOT_FOUND");
      expect(await prisma.course.count()).toBe(0);
    });

    it("an expired upload cannot be claimed for an existing course either, and its current poster stays", async () => {
      const current = await newUpload("admin-1", 1);
      const a = await createCourse("admin-1", course("A-1", { posterUploadId: current }), opts);
      const old = await insertAgedUpload("admin-1", 30 * HOUR);
      expect(await outcome(updateCourse("admin-1", a.id, course("A-1", { posterUploadId: old }), opts))).toBe("POSTER_UPLOAD_NOT_FOUND");
      expect((await posterOf(a.id)).posterUploadId).toBe(current);
    });

    it("whether it has expired depends on the clock the caller passes, not on the real time", async () => {
      const id = await newUpload(); // created at NOW
      const twoDaysLater = at(new Date(NOW.getTime() + 48 * HOUR));
      expect(await outcome(createCourse("admin-1", course("A-1", { posterUploadId: id }), { clock: twoDaysLater }))).toBe("POSTER_UPLOAD_NOT_FOUND");
      expect(await outcome(createCourse("admin-1", course("A-1", { posterUploadId: id }), opts))).toBe("OK");
    });
  });

  it("a student or an admin with a temporary password cannot save a course at all", async () => {
    await createAdminUser("admin-pending", { mustChangePassword: true });
    const id = await newUpload();
    for (const actor of ["student-1", "admin-pending"]) {
      expect(await outcome(createCourse(actor, course("A-1", { posterUploadId: id }), opts))).toBe("FORBIDDEN");
    }
    expect(await prisma.course.count()).toBe(0);
    expect(await uploadIds()).toEqual([id]);
  });
});

// --- cleanup ----------------------------------------------------------------------------------------------------

describe("cleaning up unused uploads", () => {
  it("deletes unclaimed uploads older than 24 hours, and keeps the rest", async () => {
    const claimed = await newUpload();
    await createCourse("admin-1", course("A-1", { posterUploadId: claimed }), opts);
    await ageTo(claimed, 48 * HOUR); // claimed and old: must stay
    const fresh = await newUpload("admin-1", 2); // 0 hours
    const young = await insertAgedUpload("admin-1", 23 * HOUR);
    const edge = await insertAgedUpload("admin-1", POSTER_UPLOAD_TTL_MS); // exactly 24 hours: not yet expired
    await insertAgedUpload("admin-1", POSTER_UPLOAD_TTL_MS + 1); // one millisecond over: expired
    await insertAgedUpload("admin-2", 500 * HOUR); // very old: expired

    expect(await purgeStalePosterUploads(opts)).toBe(2);
    expect(await uploadIds()).toEqual([claimed, fresh, young, edge].sort());

    expect(await purgeStalePosterUploads(opts)).toBe(0); // nothing more to do
  });

  it("uses the clock it is given for the cutoff", async () => {
    const id = await insertAgedUpload("admin-1", 25 * HOUR);
    expect(await purgeStalePosterUploads({ clock: at(new Date(NOW.getTime() - 2 * HOUR)) })).toBe(0); // "earlier", so not expired yet
    expect(await uploadIds()).toEqual([id]);
    expect(await purgeStalePosterUploads(opts)).toBe(1);
    expect(await uploadIds()).toEqual([]);
  });

  it("never deletes an upload that a course uses, whatever the clock says", async () => {
    const used = await newUpload();
    await createCourse("admin-1", course("A-1", { posterUploadId: used }), opts);
    await newUpload("admin-1", 2); // unclaimed: this one is removed
    const farFuture = at(new Date(NOW.getTime() + 10 * 365 * 24 * HOUR));
    expect(await purgeStalePosterUploads({ clock: farFuture })).toBe(1);
    expect(await uploadIds()).toEqual([used]);
  });

  it("happens by itself when an upload is created", async () => {
    await insertAgedUpload("admin-1", 30 * HOUR);
    const fresh = await newUpload(); // creating this one also removes the expired one
    expect(await uploadIds()).toEqual([fresh]);
  });

  it("happens by itself when a course's poster is saved", async () => {
    const created = await createCourse("admin-1", course("A-1"), opts);
    await insertAgedUpload("admin-2", 30 * HOUR);
    await updateCourse("admin-1", created.id, course("A-1", { imageKey: "networking" }), opts);
    expect(await uploadIds()).toEqual([]);
  });

  it("skips an upload that a claim has locked, and deletes it once the lock is gone", async () => {
    const id = await insertAgedUpload("admin-1", 30 * HOUR);
    await withOpenTransaction(
      async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "course_poster_upload" WHERE "id" = ${id} FOR UPDATE`;
      },
      async (controls) => {
        // The cleanup does not wait for the lock and does not touch the locked row.
        expect(await purgeStalePosterUploads(opts)).toBe(0);
        expect(await uploadIds()).toEqual([id]);
        controls.release();
      },
    );
    expect(await purgeStalePosterUploads(opts)).toBe(1);
    expect(await uploadIds()).toEqual([]);
  });
});

// --- concurrency ------------------------------------------------------------------------------------------------

describe("concurrent claims", () => {
  // The claim's first statement: SELECT ... FROM "course_poster_upload" ... FOR UPDATE.
  const WAITING_FOR_THE_UPLOAD_LOCK = { like1: '%FROM "course_poster_upload"%', like2: "%FOR UPDATE%" } as const;

  it("two claims of the same upload that really overlap: exactly one wins", async () => {
    const id = await newUpload();
    const results = await withOpenTransaction(
      async (tx) => {
        // Hold the upload's row lock, exactly as a claim in progress does.
        await tx.$queryRaw`SELECT "id" FROM "course_poster_upload" WHERE "id" = ${id} FOR UPDATE`;
      },
      async (controls) => {
        const a = outcome(createCourse("admin-1", course("RACE-A", { posterUploadId: id }), opts));
        const b = outcome(createCourse("admin-1", course("RACE-B", { posterUploadId: id }), opts));
        await waitUntilBlocked(2, WAITING_FOR_THE_UPLOAD_LOCK); // PostgreSQL itself reports both waiting
        controls.release();
        return Promise.all([a, b]);
      },
    );
    expect([...results].sort()).toEqual(["OK", "POSTER_UPLOAD_NOT_FOUND"]);
    expect(await prisma.course.count({ where: { posterUploadId: id } })).toBe(1);
    expect(await prisma.course.count()).toBe(1); // the loser created no course at all
    expect(await uploadIds()).toEqual([id]);
  });

  it("several claims of one upload for different courses at once: exactly one wins, the others change nothing", async () => {
    const id = await newUpload();
    const courses = await Promise.all(["C-1", "C-2", "C-3", "C-4"].map((code) => createCourse("admin-1", course(code), opts)));
    const results = await Promise.all(courses.map((c, i) => outcome(updateCourse("admin-1", c.id, course(`C-${i + 1}`, { posterUploadId: id }), opts))));
    expect(results.filter((r) => r === "OK")).toHaveLength(1);
    expect(results.filter((r) => r === "POSTER_UPLOAD_NOT_FOUND")).toHaveLength(3);
    expect(await prisma.course.count({ where: { posterUploadId: id } })).toBe(1);
    expect(await uploadIds()).toEqual([id]);
  });

  it("a claim racing the cleanup: the claim either wins or loses cleanly, and a claimed upload is never deleted", async () => {
    const later = at(new Date(NOW.getTime() + 25 * HOUR)); // by this clock the upload below looks expired to the cleanup
    for (let round = 1; round <= 8; round++) {
      await resetCatalogTables();
      const id = await newUpload();
      const [claim, purge] = await Promise.all([
        outcome(createCourse("admin-1", course(`R-${round}`, { posterUploadId: id }), opts)),
        outcome(purgeStalePosterUploads({ clock: later })),
      ]);
      expect(purge, `round ${round}: the cleanup never fails`).toBe("OK");
      expect(["OK", "POSTER_UPLOAD_NOT_FOUND"], `round ${round}: the claim ends cleanly`).toContain(claim);
      const linked = await prisma.course.count({ where: { posterUploadId: id } });
      if (claim === "OK") {
        expect(linked, `round ${round}: a won claim keeps its upload`).toBe(1);
        expect(await uploadIds()).toEqual([id]);
      } else {
        expect(linked, `round ${round}: a lost claim created nothing`).toBe(0);
        expect(await prisma.course.count()).toBe(0);
        expect(await uploadIds()).toEqual([]);
      }
    }
  });
});

// --- discarding an upload that was never saved ("Cancel new image") ------------------------------------------------

describe("discarding an unsaved upload", () => {
  it("the owner deletes their own unclaimed upload", async () => {
    const id = await newUpload("admin-1");
    expect(await deletePosterUpload("admin-1", id)).toEqual({ deleted: true });
    expect(await uploadIds()).toEqual([]);
  });

  it("deletes only the upload it is given: the admin's other uploads stay", async () => {
    const keep = await newUpload("admin-1", 1);
    const gone = await newUpload("admin-1", 2);
    expect(await deletePosterUpload("admin-1", gone)).toEqual({ deleted: true });
    expect(await uploadIds()).toEqual([keep]);
  });

  it("another admin cannot delete it: nothing is deleted, and the answer is the same as for an unknown id", async () => {
    const id = await newUpload("admin-1");
    expect(await deletePosterUpload("admin-2", id)).toEqual({ deleted: false });
    expect(await deletePosterUpload("admin-2", randomUUID())).toEqual({ deleted: false });
    expect(await uploadIds()).toEqual([id]);
    expect((await prisma.coursePosterUpload.findUniqueOrThrow({ where: { id } })).uploadedById).toBe("admin-1");
  });

  it("a student, an admin with a temporary password, and an unknown user are refused, and nothing is deleted", async () => {
    await createAdminUser("admin-pending", { mustChangePassword: true });
    const id = await newUpload("admin-1");
    for (const actor of ["student-1", "admin-pending", "ghost"]) {
      expect(await outcome(deletePosterUpload(actor, id)), actor).toBe("FORBIDDEN");
    }
    expect(await uploadIds()).toEqual([id]);
  });

  it("an upload that a course uses is not deleted, and the course keeps it", async () => {
    const id = await newUpload("admin-1");
    const saved = await createCourse("admin-1", course("USED-1", { posterUploadId: id }), opts);
    expect(await deletePosterUpload("admin-1", id)).toEqual({ deleted: false });
    expect(await uploadIds()).toEqual([id]);
    expect((await posterOf(saved.id)).posterUploadId).toBe(id);
    // The picture is still served to students.
    expect(await readPosterForViewer("student-1", id, "small")).not.toBeNull();
  });

  it("an unknown id and an id that is not a uuid are harmless", async () => {
    const id = await newUpload("admin-1");
    for (const bad of [randomUUID(), "not-a-uuid", "", "../etc/passwd", `${id}; DROP TABLE course_poster_upload`]) {
      expect(await deletePosterUpload("admin-1", bad), bad).toEqual({ deleted: false });
    }
    expect(await uploadIds()).toEqual([id]);
  });

  it("deleting twice is safe: the first deletes, the second finds nothing and changes nothing", async () => {
    const id = await newUpload("admin-1");
    expect(await deletePosterUpload("admin-1", id)).toEqual({ deleted: true });
    expect(await deletePosterUpload("admin-1", id)).toEqual({ deleted: false });
    expect(await uploadIds()).toEqual([]);
  });

  it("two deletes at the same moment: exactly one deletes, and neither fails", async () => {
    const id = await newUpload("admin-1");
    const results = await Promise.all([deletePosterUpload("admin-1", id), deletePosterUpload("admin-1", id), deletePosterUpload("admin-1", id)]);
    expect(results.filter((r) => r.deleted)).toHaveLength(1);
    expect(await uploadIds()).toEqual([]);
  });

  it("an expired but unclaimed upload of the admin's can still be discarded", async () => {
    const id = await insertAgedUpload("admin-1", 30 * HOUR);
    expect(await deletePosterUpload("admin-1", id)).toEqual({ deleted: true });
  });

  it("a discarded upload can no longer be claimed, and a failed claim creates nothing", async () => {
    const id = await newUpload("admin-1");
    await deletePosterUpload("admin-1", id);
    expect(await outcome(createCourse("admin-1", course("GONE-1", { posterUploadId: id }), opts))).toBe("POSTER_UPLOAD_NOT_FOUND");
    expect(await prisma.course.count()).toBe(0);
  });

  it("a saved poster stays intact while a new upload is made, fails to save, and is discarded; it changes only on a successful save", async () => {
    const saved = await newUpload("admin-1", 1);
    const other = await createCourse("admin-1", course("OTHER-1"), opts);
    const target = await createCourse("admin-1", course("TARGET-1", { posterUploadId: saved }), opts);

    // A new upload is made for the form but not saved.
    const fresh = await newUpload("admin-1", 2);
    expect((await posterOf(target.id)).posterUploadId).toBe(saved);

    // The save fails (duplicate code): the saved poster stays, and the new upload is still free to use.
    expect(await outcome(updateCourse("admin-1", target.id, course("OTHER-1", { posterUploadId: fresh }), opts))).toBe("COURSE_CODE_TAKEN");
    expect((await posterOf(target.id)).posterUploadId).toBe(saved);
    expect(await uploadIds()).toEqual([saved, fresh].sort());

    // "Cancel new image": only the new upload goes. The course and its saved poster are untouched.
    expect(await deletePosterUpload("admin-1", fresh)).toEqual({ deleted: true });
    expect(await uploadIds()).toEqual([saved]);
    expect(await posterOf(target.id)).toMatchObject({ posterUploadId: saved, code: "TARGET-1" });
    expect((await posterOf(other.id)).posterUploadId).toBeNull();

    // Only a successful save with a new upload replaces the saved one.
    const next = await newUpload("admin-1", 3);
    await updateCourse("admin-1", target.id, course("TARGET-1", { posterUploadId: next }), opts);
    expect((await posterOf(target.id)).posterUploadId).toBe(next);
    expect(await uploadIds()).toEqual([next]);
  });

  it("does not touch a course: no course row changes when an unsaved upload is discarded", async () => {
    const used = await newUpload("admin-1", 1);
    const c = await createCourse("admin-1", course("KEEP-1", { posterUploadId: used }), opts);
    const before = await prisma.course.findUniqueOrThrow({ where: { id: c.id } });
    const fresh = await newUpload("admin-1", 2);
    await deletePosterUpload("admin-1", fresh);
    expect(await prisma.course.findUniqueOrThrow({ where: { id: c.id } })).toEqual(before);
  });
});

describe("discarding an upload while a claim is in progress", () => {
  const WAITING_FOR_THE_UPLOAD_LOCK = { like1: '%FROM "course_poster_upload"%', like2: "%FOR UPDATE%" } as const;

  it("a claim that has won while the delete was waiting is not undone: the upload and the course link survive", async () => {
    const id = await newUpload("admin-1");
    const target = await createCourse("admin-1", course("RACE-1"), opts);
    const result = await withOpenTransaction(
      async (tx) => {
        // A claim in progress: it holds the upload's row lock and has pointed the course at the upload.
        await tx.$queryRaw`SELECT "id" FROM "course_poster_upload" WHERE "id" = ${id} FOR UPDATE`;
        await tx.$executeRaw`UPDATE "course" SET "poster_upload_id" = ${id} WHERE "id" = ${target.id}`;
      },
      async (controls) => {
        const discarding = deletePosterUpload("admin-1", id);
        await waitUntilBlocked(1, WAITING_FOR_THE_UPLOAD_LOCK); // PostgreSQL itself reports the delete waiting
        expect(await uploadIds()).toEqual([id]); // nothing has been deleted while it waits
        controls.release(); // the claim commits
        return discarding;
      },
    );
    expect(result).toEqual({ deleted: false });
    expect(await uploadIds()).toEqual([id]);
    expect((await posterOf(target.id)).posterUploadId).toBe(id);
  });

  it("a delete that has won first leaves nothing to claim: the claim fails cleanly and creates no course", async () => {
    const id = await newUpload("admin-1");
    expect(await deletePosterUpload("admin-1", id)).toEqual({ deleted: true });
    expect(await outcome(createCourse("admin-1", course("LATE-1", { posterUploadId: id }), opts))).toBe("POSTER_UPLOAD_NOT_FOUND");
    expect(await prisma.course.count()).toBe(0);
  });

  it("a claim and a delete really racing: either the claim wins and the upload survives, or the delete wins and the claim fails cleanly", async () => {
    for (let round = 1; round <= 8; round++) {
      await resetCatalogTables(); // users stay, so admin-1 is still there
      const id = await newUpload("admin-1");
      const [claim, discard] = await Promise.all([
        outcome(createCourse("admin-1", course(`RACE-${round}`, { posterUploadId: id }), opts)),
        deletePosterUpload("admin-1", id),
      ]);
      const linked = await prisma.course.count({ where: { posterUploadId: id } });
      if (claim === "OK") {
        expect(discard, `round ${round}: a won claim is never undone`).toEqual({ deleted: false });
        expect(linked, `round ${round}`).toBe(1);
        expect(await uploadIds(), `round ${round}`).toEqual([id]);
      } else {
        expect(claim, `round ${round}: a lost claim ends cleanly`).toBe("POSTER_UPLOAD_NOT_FOUND");
        expect(discard, `round ${round}`).toEqual({ deleted: true });
        expect(linked, `round ${round}`).toBe(0);
        expect(await prisma.course.count(), `round ${round}: a lost claim created nothing`).toBe(0);
        expect(await uploadIds(), `round ${round}`).toEqual([]);
      }
    }
  });
});
