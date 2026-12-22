import "server-only";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/server/db";
import { recordActivity } from "./activity";
import { requireAdmin } from "./authorization";
import { StudentError } from "./errors";
import { PHOTO_MAX_BYTES } from "./schemas";

/**
 * Profile photos are stored in the database, one row per account in "user_photo", so they work on a host without a disk of its own
 * and are part of every database backup. "user"."photo_file" holds the photo's name: a new one for every new picture, which is what
 * tells a browser to fetch it again. The bytes are only reachable through the signed-in photo route.
 */

const ALLOWED = new Set(["jpeg", "png", "webp"]);

/**
 * Checks the picture from its real bytes (never from the name or the claimed type) and converts it to a 512 x 512
 * WebP: JPEG, PNG or WebP only, not animated, up to the size limit, no more than 25 megapixels. A tall picture is cut
 * from its top, so a portrait keeps the whole head (the upload preview crops the same way). The conversion drops
 * all metadata (including location data) and the original is never kept.
 */
export async function processPhoto(bytes: Uint8Array): Promise<Buffer> {
  if (bytes.byteLength === 0) throw new StudentError("VALIDATION", { fieldErrors: { photo: "photoUnreadable" } });
  if (bytes.byteLength > PHOTO_MAX_BYTES) throw new StudentError("VALIDATION", { fieldErrors: { photo: "photoTooLarge" } });
  try {
    const image = sharp(bytes, { failOn: "error", limitInputPixels: 25_000_000 });
    const meta = await image.metadata();
    if (!meta.format || !ALLOWED.has(meta.format)) throw new StudentError("VALIDATION", { fieldErrors: { photo: "photoUnsupported" } });
    if ((meta.pages ?? 1) > 1) throw new StudentError("VALIDATION", { fieldErrors: { photo: "photoUnsupported" } });
    return await image.rotate().resize(512, 512, { fit: "cover", position: "top" }).webp({ quality: 85 }).toBuffer();
  } catch (error) {
    if (error instanceof StudentError) throw error;
    throw new StudentError("VALIDATION", { fieldErrors: { photo: "photoUnreadable" } });
  }
}

type Tx = Prisma.TransactionClient;

/** Locks the account's row, so changes to one photo happen one after the other, and returns the current photo's name. */
async function lockPhoto(tx: Tx, userId: string): Promise<string | null> {
  await tx.$queryRaw`SELECT "id" FROM "user" WHERE "id" = ${userId} FOR UPDATE`;
  const row = await tx.user.findUnique({ where: { id: userId }, select: { photoFile: true } });
  if (!row) throw new StudentError("NOT_FOUND");
  return row.photoFile;
}

/**
 * Stores a new picture for one account and makes it the account's photo. The picture is converted and validated first; the picture,
 * its name and `log` (an activity record, when one is wanted) are then saved in one transaction, so a failure leaves the old photo
 * exactly as it was.
 */
async function replacePhoto(userId: string, bytes: Uint8Array, log: (tx: Tx, previous: string | null) => Promise<void>): Promise<{ photoFile: string }> {
  const converted = new Uint8Array(await processPhoto(bytes));
  const photoFile = `${randomUUID()}.webp`;
  await prisma.$transaction(async (tx) => {
    const previous = await lockPhoto(tx, userId);
    await tx.userPhoto.upsert({ where: { userId }, create: { userId, bytes: converted }, update: { bytes: converted } });
    await tx.user.update({ where: { id: userId }, data: { photoFile } });
    await log(tx, previous);
  });
  return { photoFile };
}

/** Deletes an account's photo. Nothing to do when there is none. */
async function clearPhoto(userId: string, log: (tx: Tx) => Promise<void>): Promise<void> {
  await prisma.$transaction(async (tx) => {
    if (!(await lockPhoto(tx, userId))) return;
    await tx.userPhoto.deleteMany({ where: { userId } });
    await tx.user.update({ where: { id: userId }, data: { photoFile: null } });
    await log(tx);
  });
}

/**
 * Sets (or replaces) a student's photo, for an administrator. The change is recorded in the student's activity history.
 */
export async function setStudentPhoto(actorId: string, studentId: string, bytes: Uint8Array): Promise<{ photoFile: string }> {
  await requireAdmin(actorId);
  const student = await prisma.user.findFirst({ where: { id: studentId, role: "STUDENT" }, select: { id: true } });
  if (!student) throw new StudentError("NOT_FOUND");
  return replacePhoto(studentId, bytes, (tx, previous) =>
    recordActivity(tx, { studentId, actorId, type: "PROFILE_UPDATED", details: { changes: { photo: { from: previous ? "set" : null, to: "set" } } } }).then(() => undefined),
  );
}

/** Removes a student's photo, for an administrator (the initials avatar shows again). */
export async function removeStudentPhoto(actorId: string, studentId: string): Promise<void> {
  await requireAdmin(actorId);
  const student = await prisma.user.findFirst({ where: { id: studentId, role: "STUDENT" }, select: { id: true } });
  if (!student) throw new StudentError("NOT_FOUND");
  await clearPhoto(studentId, (tx) =>
    recordActivity(tx, { studentId, actorId, type: "PROFILE_UPDATED", details: { changes: { photo: { from: "set", to: null } } } }).then(() => undefined),
  );
}

/**
 * Who may change their own photo: a student, an instructor or an administrator whose account is active and who has replaced any temporary
 * password (the same bar as every other page). The account is read from the database, never taken from the request.
 */
async function requireSelf(userId: string): Promise<void> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true, accountStatus: true, mustChangePassword: true } });
  if (!user) throw new StudentError("NOT_FOUND");
  if (user.accountStatus !== "ACTIVE" || user.mustChangePassword) throw new StudentError("FORBIDDEN");
  if (user.role !== "STUDENT" && user.role !== "INSTRUCTOR" && user.role !== "ADMIN") throw new StudentError("FORBIDDEN");
}

/**
 * A signed-in user sets (or replaces) their own photo. No administrator approval is needed. There is no "whose photo" input:
 * the only account this can change is `userId`, which callers take from the session. The activity history records
 * administrators' actions, so a person's own photo change is not added to it.
 */
export async function setOwnPhoto(userId: string, bytes: Uint8Array): Promise<{ photoFile: string }> {
  await requireSelf(userId);
  return replacePhoto(userId, bytes, async () => undefined);
}

/** A signed-in user removes their own photo (the initials avatar shows again). */
export async function removeOwnPhoto(userId: string): Promise<void> {
  await requireSelf(userId);
  await clearPhoto(userId, async () => undefined);
}

/**
 * The picture for a viewer. Everyone may see their own photo; an administrator may also see
 * any student's. Returns null when there is nothing this viewer may see (no photo, someone else's).
 */
export async function readUserPhoto(viewerId: string, ownerId: string): Promise<Uint8Array | null> {
  const viewer = await prisma.user.findUnique({ where: { id: viewerId }, select: { role: true, mustChangePassword: true, accountStatus: true } });
  if (!viewer || viewer.mustChangePassword || viewer.accountStatus !== "ACTIVE") return null;
  const own = viewerId === ownerId;
  if (!own && viewer.role !== "ADMIN") return null;
  const owner = await prisma.user.findFirst({ where: own ? { id: ownerId } : { id: ownerId, role: "STUDENT" }, select: { photo: { select: { bytes: true } } } });
  return owner?.photo?.bytes ?? null;
}
