import { createHash, randomBytes } from "node:crypto";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  POSTER_LARGE_HEIGHT,
  POSTER_LARGE_WIDTH,
  POSTER_MIN_HEIGHT,
  POSTER_MIN_WIDTH,
  POSTER_SMALL_HEIGHT,
  POSTER_SMALL_WIDTH,
} from "@/features/catalog/poster-upload/limits";
import { prisma } from "@/server/db";
import { assertConnectedToTestDatabase } from "../support/db-name";

// Raw SQL on purpose: these prove the DATABASE itself enforces the rules of the course_poster_upload migration, whatever
// the application does. Every rejection test asserts the exact constraint NAME, so a row cannot "pass" because it happened
// to violate some other rule, and every rejected row is otherwise valid.
//
// created_at is always written explicitly. The column is a timestamp without time zone, so its default (and a bare now())
// follow the session time zone; the application sets it from its own clock in UTC, and so do these tests.

const MIB = 1024 * 1024;
const T0 = "2026-11-14 10:00:00"; // a fixed "now", as UTC wall-clock digits

beforeAll(async () => {
  await assertConnectedToTestDatabase(prisma);
});

beforeEach(async () => {
  // Truncating the upload table cascades to "course" (which refers to it), and from there to section and registration.
  await prisma.$executeRawUnsafe('TRUNCATE TABLE "course_poster_upload", "section", "term", "course" RESTART IDENTITY CASCADE');
});

// --- helpers (parameterised; values are test constants) ----------------------------------------------------------

interface UploadOverrides {
  uploadedBy?: string;
  large?: Buffer;
  small?: Buffer;
  largeWidth?: number;
  largeHeight?: number;
  smallWidth?: number;
  smallHeight?: number;
  format?: string;
  sourceWidth?: number;
  sourceHeight?: number;
  createdAt?: string;
}

async function insertUpload(id: string, over: UploadOverrides = {}) {
  await prisma.$executeRawUnsafe(
    `INSERT INTO "course_poster_upload"
       ("id", "uploaded_by_id", "large_bytes", "large_width", "large_height", "small_bytes", "small_width", "small_height",
        "source_format", "source_width", "source_height", "created_at")
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::timestamp)`,
    id,
    over.uploadedBy ?? "admin-1",
    over.large ?? Buffer.alloc(100, 7),
    over.largeWidth ?? POSTER_LARGE_WIDTH,
    over.largeHeight ?? POSTER_LARGE_HEIGHT,
    over.small ?? Buffer.alloc(50, 9),
    over.smallWidth ?? POSTER_SMALL_WIDTH,
    over.smallHeight ?? POSTER_SMALL_HEIGHT,
    over.format ?? "png",
    over.sourceWidth ?? 1600,
    over.sourceHeight ?? 900,
    over.createdAt ?? T0,
  );
}

async function insertCourse(id: string, over: { code?: string; imageKey?: string | null; uploadId?: string | null } = {}) {
  await prisma.$executeRawUnsafe(
    `INSERT INTO "course" ("id", "code", "title_en", "credits", "image_key", "poster_upload_id") VALUES ($1, $2, $3, $4, $5, $6)`,
    id,
    over.code ?? `C-${id}`,
    "Test course",
    3,
    over.imageKey ?? null,
    over.uploadId ?? null,
  );
}

const exec = (sql: string, ...params: unknown[]) => prisma.$executeRawUnsafe(sql, ...params);
const rows = <T>(sql: string, ...params: unknown[]) => prisma.$queryRawUnsafe<T[]>(sql, ...params);
const rejectedBy = (name: string) => new RegExp(name);
const uploadIds = async () => (await rows<{ id: string }>('SELECT "id" FROM "course_poster_upload" ORDER BY "id"')).map((r) => r.id);

// --- the migration is in place ---------------------------------------------------------------------------------------

describe("the migration", () => {
  it("is recorded as applied and finished", async () => {
    const found = await rows<{ migration_name: string; finished: boolean; rolled_back: boolean }>(
      `SELECT migration_name, finished_at IS NOT NULL AS finished, rolled_back_at IS NOT NULL AS rolled_back
       FROM _prisma_migrations WHERE migration_name LIKE '%\\_course\\_poster\\_upload'`,
    );
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ finished: true, rolled_back: false });
  });

  it("creates the table with the agreed columns, types and nullability", async () => {
    const cols = await rows<{ column_name: string; data_type: string; is_nullable: string; datetime_precision: number | null }>(
      `SELECT column_name, data_type, is_nullable, datetime_precision FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'course_poster_upload' ORDER BY ordinal_position`,
    );
    expect(cols.map((c) => `${c.column_name}:${c.data_type}:${c.is_nullable}`)).toEqual([
      "id:text:NO",
      "uploaded_by_id:text:NO",
      "large_bytes:bytea:NO",
      "large_width:integer:NO",
      "large_height:integer:NO",
      "small_bytes:bytea:NO",
      "small_width:integer:NO",
      "small_height:integer:NO",
      "source_format:text:NO",
      "source_width:integer:NO",
      "source_height:integer:NO",
      "created_at:timestamp without time zone:NO",
    ]);
    expect(cols.find((c) => c.column_name === "created_at")?.datetime_precision).toBe(3);
  });

  it("adds a nullable text poster_upload_id to course, and leaves image_key as it was", async () => {
    const cols = await rows<{ column_name: string; data_type: string; is_nullable: string }>(
      `SELECT column_name, data_type, is_nullable FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'course' AND column_name IN ('poster_upload_id', 'image_key') ORDER BY column_name`,
    );
    expect(cols.map((c) => `${c.column_name}:${c.data_type}:${c.is_nullable}`)).toEqual(["image_key:text:YES", "poster_upload_id:text:YES"]);
  });

  it("has the created_at index and the unique poster_upload_id index", async () => {
    const idx = await rows<{ indexname: string; indexdef: string }>(
      `SELECT indexname, indexdef FROM pg_indexes
       WHERE schemaname = 'public' AND indexname IN ('course_poster_upload_created_at_idx', 'course_poster_upload_id_key')`,
    );
    const byName = Object.fromEntries(idx.map((i) => [i.indexname, i.indexdef]));
    expect(byName["course_poster_upload_created_at_idx"]).toMatch(/ON public\.course_poster_upload USING btree \(created_at\)/);
    expect(byName["course_poster_upload_created_at_idx"]).not.toMatch(/UNIQUE/);
    expect(byName["course_poster_upload_id_key"]).toMatch(/CREATE UNIQUE INDEX .* ON public\.course USING btree \(poster_upload_id\)/);
  });

  it("links course to the upload with a RESTRICT foreign key", async () => {
    const fk = await rows<{ conname: string; target: string; on_delete: string; on_update: string }>(
      `SELECT conname, confrelid::regclass::text AS target, confdeltype::text AS on_delete, confupdtype::text AS on_update
       FROM pg_constraint WHERE conrelid = 'course'::regclass AND conname = 'course_poster_upload_id_fkey'`,
    );
    expect(fk).toEqual([{ conname: "course_poster_upload_id_fkey", target: "course_poster_upload", on_delete: "r", on_update: "c" }]);
  });

  it("has NO foreign key from the upload table to user (ownership is checked by the application, by design)", async () => {
    const fks = await rows<{ conname: string }>(`SELECT conname FROM pg_constraint WHERE conrelid = 'course_poster_upload'::regclass AND contype = 'f'`);
    expect(fks).toEqual([]);
  });

  it("has exactly the agreed CHECK constraints", async () => {
    const found = await rows<{ tbl: string; conname: string }>(
      `SELECT conrelid::regclass::text AS tbl, conname FROM pg_constraint
       WHERE contype = 'c' AND (conrelid = 'course_poster_upload'::regclass OR conname = 'course_poster_exclusive_chk')`,
    );
    expect(found.map((r) => `${r.tbl}.${r.conname}`).sort()).toEqual(
      [
        "course.course_poster_exclusive_chk",
        "course_poster_upload.course_poster_upload_bytes_chk",
        "course_poster_upload.course_poster_upload_large_size_chk",
        "course_poster_upload.course_poster_upload_small_size_chk",
        "course_poster_upload.course_poster_upload_source_chk",
      ].sort(),
    );
  });
});

// --- the stored bytes --------------------------------------------------------------------------------------------------

describe("the picture bytes round-trip exactly", () => {
  const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
  const allByteValues = Buffer.from(Array.from({ length: 256 }, (_, i) => i));

  it.each([
    ["every byte value 0 to 255", allByteValues],
    ["zeros", Buffer.alloc(1000, 0)],
    ["0xFF", Buffer.alloc(1000, 255)],
    ["600 KiB of random data", randomBytes(600 * 1024)],
  ])("%s", async (_label, content) => {
    const created = await prisma.coursePosterUpload.create({
      data: {
        uploadedById: "admin-1",
        largeBytes: content,
        largeWidth: POSTER_LARGE_WIDTH,
        largeHeight: POSTER_LARGE_HEIGHT,
        smallBytes: content,
        smallWidth: POSTER_SMALL_WIDTH,
        smallHeight: POSTER_SMALL_HEIGHT,
        sourceFormat: "png",
        sourceWidth: 1600,
        sourceHeight: 900,
        createdAt: new Date("2026-11-14T10:00:00.000Z"),
      },
    });
    const read = await prisma.coursePosterUpload.findUniqueOrThrow({ where: { id: created.id } });
    expect(Buffer.from(read.largeBytes).equals(content)).toBe(true);
    expect(Buffer.from(read.smallBytes).equals(content)).toBe(true);

    // And the database agrees about what it holds.
    const [check] = await rows<{ len: number; hash: string }>(
      `SELECT octet_length("large_bytes")::int AS len, encode(sha256("large_bytes"), 'hex') AS hash FROM "course_poster_upload" WHERE "id" = $1`,
      created.id,
    );
    expect(check).toEqual({ len: content.length, hash: sha(content) });
  });

  it("stores createdAt exactly as the UTC instant the application gives (no time zone shift)", async () => {
    const created = await prisma.coursePosterUpload.create({
      data: {
        uploadedById: "admin-1",
        largeBytes: Buffer.alloc(10, 1),
        largeWidth: 1280,
        largeHeight: 720,
        smallBytes: Buffer.alloc(10, 1),
        smallWidth: 640,
        smallHeight: 360,
        sourceFormat: "jpeg",
        sourceWidth: 1280,
        sourceHeight: 720,
        createdAt: new Date("2026-11-14T10:00:00.000Z"),
      },
    });
    const [stored] = await rows<{ text: string }>(`SELECT "created_at"::text AS text FROM "course_poster_upload" WHERE "id" = $1`, created.id);
    expect(stored?.text).toBe("2026-11-14 10:00:00");
  });
});

// --- course_poster_upload_bytes_chk ------------------------------------------------------------------------------------

describe("course_poster_upload_bytes_chk", () => {
  it("accepts the smallest and the largest allowed files", async () => {
    await insertUpload("u1", { large: Buffer.alloc(1), small: Buffer.alloc(1) });
    await insertUpload("u2", { large: Buffer.alloc(2 * MIB), small: Buffer.alloc(1 * MIB) });
  });

  it.each([
    ["an empty large file", { large: Buffer.alloc(0) }],
    ["an empty small file", { small: Buffer.alloc(0) }],
    ["a large file one byte over 2 MiB", { large: Buffer.alloc(2 * MIB + 1) }],
    ["a small file one byte over 1 MiB", { small: Buffer.alloc(1 * MIB + 1) }],
  ])("rejects %s", async (_label, over) => {
    await expect(insertUpload("u1", over)).rejects.toThrow(rejectedBy("course_poster_upload_bytes_chk"));
  });

  it("rejects an UPDATE that empties a file", async () => {
    await insertUpload("u1");
    await expect(exec(`UPDATE "course_poster_upload" SET "small_bytes" = ''::bytea WHERE "id" = 'u1'`)).rejects.toThrow(
      rejectedBy("course_poster_upload_bytes_chk"),
    );
  });
});

// --- course_poster_upload_large_size_chk -------------------------------------------------------------------------------

describe("course_poster_upload_large_size_chk", () => {
  it.each([
    [POSTER_MIN_WIDTH, POSTER_MIN_HEIGHT, "the smallest allowed (640 x 360)"],
    [POSTER_LARGE_WIDTH, POSTER_LARGE_HEIGHT, "the largest allowed (1280 x 720)"],
    [1000, 563, "a picture that was 1000 wide (563 tall after rounding)"],
    [1067, 600, "an ultra-wide original"],
    [900, 506, "a portrait original"],
    [700, 394, "a small original"],
    [1264, 712, "exactly one pixel too tall for 16:9 (the tolerance)"],
    [1264, 710, "exactly one pixel too short for 16:9 (the tolerance)"],
  ])("accepts %i x %i (%s)", async (w, h) => {
    await insertUpload("u1", { largeWidth: w, largeHeight: h });
  });

  it.each([
    [POSTER_MIN_WIDTH - 1, POSTER_MIN_HEIGHT, "one pixel narrower than the minimum"],
    [POSTER_MIN_WIDTH, POSTER_MIN_HEIGHT - 1, "one pixel shorter than the minimum"],
    [POSTER_LARGE_WIDTH + 1, POSTER_LARGE_HEIGHT, "one pixel wider than the maximum"],
    [POSTER_LARGE_WIDTH, POSTER_LARGE_HEIGHT + 1, "one pixel taller than the maximum"],
    [1280, 500, "not 16:9 at all"],
    [1000, 565, "more than a pixel off 16:9"],
    [1264, 713, "just over the 16:9 tolerance (too tall)"],
    [1264, 709, "just over the 16:9 tolerance (too short)"],
    [0, 0, "zero"],
  ])("rejects %i x %i (%s)", async (w, h) => {
    await expect(insertUpload("u1", { largeWidth: w, largeHeight: h })).rejects.toThrow(rejectedBy("course_poster_upload_large_size_chk"));
  });
});

// --- course_poster_upload_small_size_chk -------------------------------------------------------------------------------

describe("course_poster_upload_small_size_chk", () => {
  it("accepts exactly 640 x 360", async () => {
    await insertUpload("u1", { smallWidth: 640, smallHeight: 360 });
  });

  it.each([
    [641, 360],
    [639, 360],
    [640, 361],
    [640, 359],
    [1280, 720],
    [320, 180],
  ])("rejects %i x %i", async (w, h) => {
    await expect(insertUpload("u1", { smallWidth: w, smallHeight: h })).rejects.toThrow(rejectedBy("course_poster_upload_small_size_chk"));
  });
});

// --- course_poster_upload_source_chk -----------------------------------------------------------------------------------

describe("course_poster_upload_source_chk", () => {
  it.each(["jpeg", "png", "webp"])("accepts the source format %s", async (format) => {
    await insertUpload("u1", { format });
  });

  it.each([["gif"], ["svg"], ["avif"], ["tiff"], ["jpg"], ["JPEG"], ["Png"], [""], [" png"]])("rejects the source format %j", async (format) => {
    await expect(insertUpload("u1", { format })).rejects.toThrow(rejectedBy("course_poster_upload_source_chk"));
  });

  it.each([
    [0, 900],
    [1600, 0],
    [-1, 900],
    [1600, -1],
  ])("rejects a source of %i x %i", async (w, h) => {
    await expect(insertUpload("u1", { sourceWidth: w, sourceHeight: h })).rejects.toThrow(rejectedBy("course_poster_upload_source_chk"));
  });

  it("does NOT limit the source size: the upload limits (8000 px, 25 MP, 640 x 360) belong to the application", async () => {
    await insertUpload("u1", { sourceWidth: 9000, sourceHeight: 9000 });
    await insertUpload("u2", { sourceWidth: 100, sourceHeight: 100 });
  });
});

// --- course_poster_exclusive_chk ---------------------------------------------------------------------------------------

describe("course_poster_exclusive_chk: a built-in key or an upload, never both", () => {
  it("accepts a built-in key only, an upload only, and neither (automatic)", async () => {
    await insertUpload("u1");
    await insertCourse("c1", { imageKey: "networking" });
    await insertCourse("c2", { uploadId: "u1" });
    await insertCourse("c3");
  });

  it("rejects a course created with both", async () => {
    await insertUpload("u1");
    await expect(insertCourse("c1", { imageKey: "networking", uploadId: "u1" })).rejects.toThrow(rejectedBy("course_poster_exclusive_chk"));
  });

  it("rejects pointing a course that has a built-in key at an upload, unless the key is cleared in the same UPDATE", async () => {
    await insertUpload("u1");
    await insertCourse("c1", { imageKey: "networking" });
    await expect(exec(`UPDATE "course" SET "poster_upload_id" = 'u1' WHERE "id" = 'c1'`)).rejects.toThrow(rejectedBy("course_poster_exclusive_chk"));
    // The whole change in one statement is fine, and the built-in key is gone.
    await exec(`UPDATE "course" SET "image_key" = NULL, "poster_upload_id" = 'u1' WHERE "id" = 'c1'`);
    const [row] = await rows<{ image_key: string | null; poster_upload_id: string | null }>(`SELECT image_key, poster_upload_id FROM course WHERE id = 'c1'`);
    expect(row).toEqual({ image_key: null, poster_upload_id: "u1" });
  });

  it("rejects giving a course that has an upload a built-in key, unless the upload is cleared in the same UPDATE", async () => {
    await insertUpload("u1");
    await insertCourse("c1", { uploadId: "u1" });
    await expect(exec(`UPDATE "course" SET "image_key" = 'networking' WHERE "id" = 'c1'`)).rejects.toThrow(rejectedBy("course_poster_exclusive_chk"));
    await exec(`UPDATE "course" SET "poster_upload_id" = NULL, "image_key" = 'networking' WHERE "id" = 'c1'`);
    const [row] = await rows<{ image_key: string | null; poster_upload_id: string | null }>(`SELECT image_key, poster_upload_id FROM course WHERE id = 'c1'`);
    expect(row).toEqual({ image_key: "networking", poster_upload_id: null });
  });

  it("allows clearing both (back to automatic)", async () => {
    await insertUpload("u1");
    await insertCourse("c1", { uploadId: "u1" });
    await exec(`UPDATE "course" SET "image_key" = NULL, "poster_upload_id" = NULL WHERE "id" = 'c1'`);
  });
});

// --- existing built-in poster behaviour is unchanged -------------------------------------------------------------------

describe("the built-in poster rules from before still hold", () => {
  it("a course with a built-in key and no upload is stored and read back as before", async () => {
    await insertCourse("c1", { imageKey: "networking" });
    const [row] = await rows<{ image_key: string | null; poster_upload_id: string | null }>(`SELECT image_key, poster_upload_id FROM course WHERE id = 'c1'`);
    expect(row).toEqual({ image_key: "networking", poster_upload_id: null });
  });

  it("a malformed built-in key is still refused by the A2 constraint", async () => {
    await expect(insertCourse("c1", { imageKey: "Bad Key" })).rejects.toThrow(rejectedBy("course_image_key_format_chk"));
  });

  it("an existing course row that never mentions a poster gets no upload", async () => {
    await exec(`INSERT INTO "course" ("id", "code", "title_en", "credits") VALUES ('c1', 'OLD-1', 'Old style insert', 3)`);
    const [row] = await rows<{ image_key: string | null; poster_upload_id: string | null }>(`SELECT image_key, poster_upload_id FROM course WHERE id = 'c1'`);
    expect(row).toEqual({ image_key: null, poster_upload_id: null });
  });
});

// --- single use --------------------------------------------------------------------------------------------------------

describe("course_poster_upload_id_key: an upload is used by at most one course", () => {
  it("rejects a second course using the same upload", async () => {
    await insertUpload("u1");
    await insertCourse("c1", { uploadId: "u1" });
    await expect(insertCourse("c2", { uploadId: "u1" })).rejects.toThrow(rejectedBy("course_poster_upload_id_key"));
  });

  it("rejects moving an upload that is in use onto another course", async () => {
    await insertUpload("u1");
    await insertCourse("c1", { uploadId: "u1" });
    await insertCourse("c2");
    await expect(exec(`UPDATE "course" SET "poster_upload_id" = 'u1' WHERE "id" = 'c2'`)).rejects.toThrow(rejectedBy("course_poster_upload_id_key"));
  });

  it("allows many courses with no upload", async () => {
    await insertCourse("c1");
    await insertCourse("c2");
    await insertCourse("c3");
  });

  it("allows another course to use the upload once the first has let go of it", async () => {
    await insertUpload("u1");
    await insertCourse("c1", { uploadId: "u1" });
    await insertCourse("c2");
    await exec(`UPDATE "course" SET "poster_upload_id" = NULL WHERE "id" = 'c1'`);
    await exec(`UPDATE "course" SET "poster_upload_id" = 'u1' WHERE "id" = 'c2'`);
  });
});

// --- references and replacement ----------------------------------------------------------------------------------------

describe("course_poster_upload_id_fkey: an upload in use cannot be deleted", () => {
  it("rejects a course that points at an upload that does not exist", async () => {
    await expect(insertCourse("c1", { uploadId: "no-such-upload" })).rejects.toThrow(rejectedBy("course_poster_upload_id_fkey"));
  });

  it("rejects deleting an upload that a course uses, and keeps both rows", async () => {
    await insertUpload("u1");
    await insertCourse("c1", { uploadId: "u1" });
    await expect(exec(`DELETE FROM "course_poster_upload" WHERE "id" = 'u1'`)).rejects.toThrow(rejectedBy("course_poster_upload_id_fkey"));
    expect(await uploadIds()).toEqual(["u1"]);
    const [row] = await rows<{ poster_upload_id: string | null }>(`SELECT poster_upload_id FROM course WHERE id = 'c1'`);
    expect(row?.poster_upload_id).toBe("u1");
  });

  it("allows deleting an upload that no course uses, or one the course has let go of", async () => {
    await insertUpload("u1");
    await insertUpload("u2");
    await insertCourse("c1", { uploadId: "u2" });
    await exec(`DELETE FROM "course_poster_upload" WHERE "id" = 'u1'`);
    await exec(`UPDATE "course" SET "poster_upload_id" = NULL WHERE "id" = 'c1'`);
    await exec(`DELETE FROM "course_poster_upload" WHERE "id" = 'u2'`);
    expect(await uploadIds()).toEqual([]);
  });

  it("replacement in one transaction works: the course takes the new upload and the old one is deleted", async () => {
    await insertUpload("old");
    await insertUpload("new");
    await insertCourse("c1", { uploadId: "old" });
    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`UPDATE "course" SET "poster_upload_id" = 'new' WHERE "id" = 'c1'`);
      await tx.$executeRawUnsafe(`DELETE FROM "course_poster_upload" WHERE "id" = 'old'`);
    });
    expect(await uploadIds()).toEqual(["new"]);
    const [row] = await rows<{ poster_upload_id: string | null }>(`SELECT poster_upload_id FROM course WHERE id = 'c1'`);
    expect(row?.poster_upload_id).toBe("new");
  });

  it("a transaction that fails midway changes nothing: the course keeps its old upload", async () => {
    await insertUpload("old");
    await insertUpload("new");
    await insertCourse("c1", { uploadId: "old" });
    await expect(
      prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`UPDATE "course" SET "poster_upload_id" = 'new' WHERE "id" = 'c1'`);
        // 'new' is now in use, so deleting it must fail, and everything above it must be undone.
        await tx.$executeRawUnsafe(`DELETE FROM "course_poster_upload" WHERE "id" = 'new'`);
      }),
    ).rejects.toThrow(rejectedBy("course_poster_upload_id_fkey"));
    expect(await uploadIds()).toEqual(["new", "old"]);
    const [row] = await rows<{ poster_upload_id: string | null }>(`SELECT poster_upload_id FROM course WHERE id = 'c1'`);
    expect(row?.poster_upload_id).toBe("old");
  });
});

// --- the cleanup rule (the rows it may delete) -------------------------------------------------------------------------

describe("the 24-hour cleanup rule, as the database sees it", () => {
  // "Now" is T0 = 2026-11-14 10:00:00 UTC, so the cutoff is exactly 24 hours earlier. The cutoff is passed in as an
  // explicit UTC value, as the application will do; it is never the database's own now().
  const CUTOFF = "2026-11-13T10:00:00.000Z";

  async function seed() {
    await insertUpload("old", { createdAt: "2026-11-13 09:00:00" }); // 25 hours old, unclaimed: removable
    await insertUpload("fresh", { createdAt: "2026-11-13 11:00:00" }); // 23 hours old, unclaimed: kept
    await insertUpload("edge", { createdAt: "2026-11-13 10:00:00" }); // exactly 24 hours old: kept (strictly older only)
    await insertUpload("claimed", { createdAt: "2026-11-12 10:00:00" }); // 48 hours old, but a course uses it: kept
    await insertCourse("c1", { uploadId: "claimed" });
  }

  const candidates = `SELECT u."id" FROM "course_poster_upload" u
    WHERE u."created_at" < $1::timestamp
      AND NOT EXISTS (SELECT 1 FROM "course" c WHERE c."poster_upload_id" = u."id")
    ORDER BY u."id"`;

  it("selects only unclaimed uploads strictly older than the cutoff", async () => {
    await seed();
    expect((await rows<{ id: string }>(candidates, CUTOFF)).map((r) => r.id)).toEqual(["old"]);
  });

  it("gives the same answer whatever the session time zone is", async () => {
    await seed();
    for (const zone of ["UTC", "Asia/Phnom_Penh", "America/Los_Angeles"]) {
      const ids = await prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`SET LOCAL TIME ZONE '${zone}'`);
        return (await tx.$queryRawUnsafe<{ id: string }[]>(candidates, CUTOFF)).map((r) => r.id);
      });
      expect(ids, `in ${zone}`).toEqual(["old"]);
    }
  });

  it("deletes exactly those rows, and the claimed and fresh ones survive", async () => {
    await seed();
    const deleted = await rows<{ id: string }>(
      `DELETE FROM "course_poster_upload" u
       WHERE u."created_at" < $1::timestamp
         AND NOT EXISTS (SELECT 1 FROM "course" c WHERE c."poster_upload_id" = u."id")
       RETURNING u."id"`,
      CUTOFF,
    );
    expect(deleted.map((r) => r.id)).toEqual(["old"]);
    expect(await uploadIds()).toEqual(["claimed", "edge", "fresh"]);
  });

  it("without the NOT EXISTS guard the database itself refuses to delete the claimed upload", async () => {
    await seed();
    await expect(exec(`DELETE FROM "course_poster_upload" WHERE "created_at" < $1::timestamp`, CUTOFF)).rejects.toThrow(
      rejectedBy("course_poster_upload_id_fkey"),
    );
    // The refused statement deleted nothing at all.
    expect(await uploadIds()).toEqual(["claimed", "edge", "fresh", "old"]);
  });
});

// --- what the shared test setup does to users must not reach the catalog ------------------------------------------------

describe("truncating the user tables (as the shared test setup does before every test)", () => {
  it("leaves courses and uploads alone, because uploaded_by_id is deliberately not a foreign key", async () => {
    await insertUpload("u1", { uploadedBy: "someone-who-will-be-removed" });
    await insertCourse("c1", { uploadId: "u1" });
    await exec('TRUNCATE TABLE "session", "account", "verification", "user" RESTART IDENTITY CASCADE');
    expect(await uploadIds()).toEqual(["u1"]);
    const [count] = await rows<{ n: number }>('SELECT count(*)::int AS n FROM "course"');
    expect(count?.n).toBe(1);
  });
});
