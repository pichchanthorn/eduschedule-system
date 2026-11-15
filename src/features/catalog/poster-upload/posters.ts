import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { systemClock, type Clock } from "@/domain/registration";
import { classifyPersistenceError } from "@/features/registration/errors";
import { prisma } from "@/server/db";
import { assertAdmin } from "../authorization";
import { CatalogError } from "../errors";
import { isUuid } from "./http";
import type { ProcessedPoster } from "./process-image";

// The data layer for custom course posters: it stores, reads, claims and cleans up the uploaded pictures.
// There is no HTTP in here. The upload route (a later phase) converts the picture with the Step 1 module and then
// calls createPosterUpload; courses.ts calls the claim helpers below when a course is saved.
//
// The life of an upload:
//   1. createPosterUpload: an admin's converted picture is stored, unclaimed, stamped with the clock's UTC time.
//   2. A course save that names it "claims" it: the upload row is locked, checked, and attached to the course, in ONE
//      transaction with the course change. If the save fails, nothing changes and the upload stays free to retry.
//   3. An upload that no course claims within 24 hours is deleted by an opportunistic cleanup (no scheduler).
//
// Time: every age check uses the injected Clock and an explicit UTC cutoff passed to the database. The created_at
// column has no time zone, so the database's own now() is never used.

/** An unclaimed upload lives this long. Exactly this old is still valid; older is expired. */
export const POSTER_UPLOAD_TTL_MS = 24 * 60 * 60 * 1000;
/** How long a claim may wait for a lock before it gives up as BUSY. */
export const POSTER_LOCK_TIMEOUT_MS = 5_000;

export type PosterVariantName = "large" | "small";

export interface PosterOptions {
  clock?: Clock;
}

/** Uploads created before this moment have expired. */
function expiryCutoff(clock: Clock): Date {
  return new Date(clock().getTime() - POSTER_UPLOAD_TTL_MS);
}

// --- Creating --------------------------------------------------------------------------------------------------

/**
 * Stores a converted poster. ADMIN only, re-checked in the database. The owner is ALWAYS the acting admin that the
 * caller passes (taken from the verified session): there is no way to name anyone else.
 */
export async function createPosterUpload(
  actorId: string,
  poster: ProcessedPoster,
  options: PosterOptions = {},
): Promise<{ id: string }> {
  await assertAdmin(actorId);
  const clock = options.clock ?? systemClock;
  const created = await prisma.coursePosterUpload.create({
    data: {
      uploadedById: actorId,
      // A copy backed by a plain ArrayBuffer, which is the type Prisma's Bytes fields take.
      largeBytes: new Uint8Array(poster.large.bytes),
      largeWidth: poster.large.width,
      largeHeight: poster.large.height,
      smallBytes: new Uint8Array(poster.small.bytes),
      smallWidth: poster.small.width,
      smallHeight: poster.small.height,
      sourceFormat: poster.source.format,
      sourceWidth: poster.source.width,
      sourceHeight: poster.source.height,
      createdAt: clock(),
    },
    select: { id: true },
  });
  await purgeStaleUploadsQuietly(clock);
  return created;
}

// --- Reading ---------------------------------------------------------------------------------------------------

export interface ViewerPoster {
  bytes: Uint8Array;
  width: number;
  height: number;
}

/**
 * One variant of an uploaded poster, for a signed-in viewer. The viewer's role is read from the database, never taken
 * from the caller. An administrator may read any upload (including one not yet saved, for the preview); a student may
 * read only an upload that a course has claimed. Returns null when there is nothing this viewer may see.
 */
export async function readPosterForViewer(
  viewerId: string,
  uploadId: string,
  variant: PosterVariantName,
): Promise<ViewerPoster | null> {
  const viewer = await prisma.user.findUnique({ where: { id: viewerId }, select: { role: true, mustChangePassword: true } });
  // A missing user, or one who still has to replace a temporary password, sees nothing.
  if (!viewer || viewer.mustChangePassword) throw new CatalogError("FORBIDDEN");
  if (typeof uploadId !== "string" || uploadId === "") return null;

  // Only the variant that was asked for is read from the database.
  if (variant === "large") {
    const row = await prisma.coursePosterUpload.findUnique({
      where: { id: uploadId },
      select: { largeBytes: true, largeWidth: true, largeHeight: true, course: { select: { id: true } } },
    });
    if (!row || (viewer.role !== "ADMIN" && !row.course)) return null;
    return { bytes: row.largeBytes, width: row.largeWidth, height: row.largeHeight };
  }
  const row = await prisma.coursePosterUpload.findUnique({
    where: { id: uploadId },
    select: { smallBytes: true, smallWidth: true, smallHeight: true, course: { select: { id: true } } },
  });
  if (!row || (viewer.role !== "ADMIN" && !row.course)) return null;
  return { bytes: row.smallBytes, width: row.smallWidth, height: row.smallHeight };
}

// --- Cleanup ---------------------------------------------------------------------------------------------------

/**
 * Deletes unclaimed uploads older than 24 hours (by the clock, as an explicit UTC cutoff). Returns how many.
 *
 * Safe next to a claim: a row that a claim has locked is skipped (SKIP LOCKED), a row that a course uses is never a
 * candidate (NOT EXISTS), and the foreign key (ON DELETE RESTRICT) would refuse to delete a used upload anyway.
 */
export async function purgeStalePosterUploads(options: PosterOptions = {}): Promise<number> {
  const cutoff = expiryCutoff(options.clock ?? systemClock).toISOString();
  const deleted = await prisma.$queryRaw<{ id: string }[]>`
    DELETE FROM "course_poster_upload"
    WHERE "id" IN (
      SELECT u."id" FROM "course_poster_upload" u
      WHERE u."created_at" < ${cutoff}::timestamp
        AND NOT EXISTS (SELECT 1 FROM "course" c WHERE c."poster_upload_id" = u."id")
      FOR UPDATE SKIP LOCKED
    )
    RETURNING "id"`;
  return deleted.length;
}

/** Cleanup is a courtesy, never a reason for a save or an upload to fail: a failure is logged (type only) and ignored. */
export async function purgeStaleUploadsQuietly(clock: Clock): Promise<void> {
  try {
    await purgeStalePosterUploads({ clock });
  } catch (error) {
    console.error("poster cleanup failed", error instanceof Error ? error.name : "unknown");
  }
}

// --- Claiming (used by courses.ts) -----------------------------------------------------------------------------

/**
 * Runs `work` in one transaction with a bounded lock wait. A lock timeout or a transaction timeout becomes BUSY
 * (retryable, nothing was written); any other failure passes through unchanged for the caller to translate.
 * `work` must use only the `tx` it is given.
 */
export async function withPosterTransaction<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  try {
    return await prisma.$transaction(
      async (tx) => {
        // Reverts when the transaction ends, so a pooled connection is never left with a changed timeout.
        await tx.$queryRaw`SELECT set_config('lock_timeout', ${`${POSTER_LOCK_TIMEOUT_MS}ms`}, true)`;
        return await work(tx);
      },
      { maxWait: 10_000, timeout: 10_000 },
    );
  } catch (error) {
    if (error instanceof CatalogError) throw error;
    const failure = classifyPersistenceError(error);
    if (failure === "LOCK_TIMEOUT" || failure === "TX_ACQUISITION_TIMEOUT" || failure === "TX_EXPIRED") throw new CatalogError("BUSY");
    throw error;
  }
}

/**
 * Locks an upload and checks that `actorId` may attach it to the course (`courseId`, or null for a course that is
 * about to be created). Throws POSTER_UPLOAD_NOT_FOUND, the same code for every reason, so nothing is revealed about
 * which upload exists or whose it is:
 *  - there is no such upload, or it belongs to another admin;
 *  - another course already uses it (each upload is single-use);
 *  - it is unclaimed and older than 24 hours.
 * An upload that this very course already uses is simply left as it is (re-saving the current poster is not a new
 * claim, so it needs no owner and no age check).
 *
 * The row stays locked until the transaction ends, so a second claim, or the cleanup, cannot slip in between this
 * check and the course change. Lock order everywhere: the course row first, then the upload row.
 */
export async function lockUploadForClaim(
  tx: Prisma.TransactionClient,
  uploadId: string,
  actorId: string,
  courseId: string | null,
  clock: Clock,
): Promise<void> {
  // Statement 1: take the lock. If another claim holds it, this waits until that claim has committed or rolled back.
  const rows = await tx.$queryRaw<{ uploaded_by_id: string; created_at: Date }[]>`
    SELECT "uploaded_by_id", "created_at" FROM "course_poster_upload" WHERE "id" = ${uploadId} FOR UPDATE`;
  const row = rows[0];
  if (!row) throw new CatalogError("POSTER_UPLOAD_NOT_FOUND");

  // Statement 2: who uses it NOW. This must be a separate statement. A statement's view of the data is fixed when it
  // starts, so a "who uses it" check in statement 1 would not see a claim that committed while statement 1 was waiting.
  const users = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "course" WHERE "poster_upload_id" = ${uploadId}`;
  if (courseId !== null && users.some((u) => u.id === courseId)) return;
  if (users.length > 0) throw new CatalogError("POSTER_UPLOAD_NOT_FOUND");

  if (row.uploaded_by_id !== actorId) throw new CatalogError("POSTER_UPLOAD_NOT_FOUND");
  if (row.created_at.getTime() < expiryCutoff(clock).getTime()) throw new CatalogError("POSTER_UPLOAD_NOT_FOUND");
}

// --- Discarding an upload that was never saved ---------------------------------------------------------------------

/**
 * Deletes an upload that the acting admin made and that no course uses: "Cancel new image" in the course form.
 * ADMIN only, re-checked in the database. Returns { deleted: true } only when a row was really deleted. For everything
 * else it returns { deleted: false } and changes nothing: an id that is not a uuid, an upload that does not exist or is
 * already gone (so a repeated call is harmless), another admin's upload, or an upload that a course uses. The same
 * answer for all of those means it reveals nothing about which uploads exist or whose they are.
 *
 * It follows the claim's locking, so a claim that has won can never be undone by this:
 *  1. the admin's own upload row is locked (SELECT ... FOR UPDATE). If a claim holds that lock, this waits until the
 *     claim has committed or rolled back;
 *  2. in a separate, fresh statement it checks whether a course uses the upload NOW. A claim that committed while step 1
 *     waited is seen here (a statement's view of the data is fixed when it starts, so this must not be merged with step 1);
 *  3. only an unused upload is deleted.
 * As a last line of defence the foreign key (ON DELETE RESTRICT) makes the database itself refuse to delete a used upload.
 * The 24-hour cleanup stays as the fallback for uploads that are never cancelled.
 */
export async function deletePosterUpload(actorId: string, uploadId: string): Promise<{ deleted: boolean }> {
  await assertAdmin(actorId);
  if (!isUuid(uploadId)) return { deleted: false };

  return withPosterTransaction(async (tx) => {
    // Only the acting admin's own row is looked at (and locked); someone else's upload is simply "not found".
    const own = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "course_poster_upload" WHERE "id" = ${uploadId} AND "uploaded_by_id" = ${actorId} FOR UPDATE`;
    if (own.length === 0) return { deleted: false };

    const users = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "course" WHERE "poster_upload_id" = ${uploadId}`;
    if (users.length > 0) return { deleted: false };

    await tx.$executeRaw`DELETE FROM "course_poster_upload" WHERE "id" = ${uploadId}`;
    return { deleted: true };
  });
}
