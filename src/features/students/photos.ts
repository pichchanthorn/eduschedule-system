import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/server/db";
import { recordActivity } from "./activity";
import { requireAdmin } from "./authorization";
import { StudentError } from "./errors";
import { PHOTO_MAX_BYTES } from "./schemas";

/**
 * Profile photos are stored on the local disk of the server, in PHOTO_DIR (default: ./storage/student-photos, outside
 * the public folder, so a file is only reachable through the signed-in photo route). The database keeps only the file
 * name. For production the folder must be on persistent storage: see README "Student photos".
 */
export function photoDir(): string {
  return path.resolve(process.env.STUDENT_PHOTO_DIR?.trim() || path.join(process.cwd(), "storage", "student-photos"));
}

/** A stored photo's name: a UUID and .webp. Anything else is never used as a file name. */
const SAFE_NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$/;
export const isSafePhotoName = (name: unknown): name is string => typeof name === "string" && SAFE_NAME.test(name);

/** The full path of a stored photo, only if the name is safe and the path stays inside the photo folder. */
export function photoPath(name: string): string | null {
  if (!isSafePhotoName(name)) return null;
  const dir = photoDir();
  const full = path.resolve(dir, name);
  return full.startsWith(dir + path.sep) ? full : null;
}

const ALLOWED = new Set(["jpeg", "png", "webp"]);

/**
 * Checks the picture from its real bytes (never from the name or the claimed type) and converts it to a 512 x 512
 * WebP: JPEG, PNG or WebP only, not animated, up to the size limit, no more than 25 megapixels. The conversion drops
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
    return await image.rotate().resize(512, 512, { fit: "cover", position: "centre" }).webp({ quality: 85 }).toBuffer();
  } catch (error) {
    if (error instanceof StudentError) throw error;
    throw new StudentError("VALIDATION", { fieldErrors: { photo: "photoUnreadable" } });
  }
}

async function removeFile(name: string | null | undefined) {
  const full = name ? photoPath(name) : null;
  if (!full) return;
  await unlink(full).catch(() => undefined); // a missing file is fine; nothing else can go wrong worth failing for
}

type Tx = Prisma.TransactionClient;

/**
 * Stores a new picture for one account and makes it the account's photo. Order: convert and validate the new picture, write
 * the new file, update the database in one transaction (with the account's row locked, so two uploads at once cannot leave a
 * file behind), and only then delete the old file. If the database update fails the new file is deleted and the old photo stays
 * exactly as it was. `log` runs inside the transaction (an activity record, when one is wanted).
 */
async function replacePhoto(userId: string, bytes: Uint8Array, log: (tx: Tx, previous: string | null) => Promise<void>): Promise<{ photoFile: string }> {
  const converted = await processPhoto(bytes);
  const name = `${randomUUID()}.webp`;
  const full = photoPath(name)!;
  await mkdir(photoDir(), { recursive: true });
  await writeFile(full, converted, { flag: "wx" });

  let previous: string | null = null;
  try {
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "user" WHERE "id" = ${userId} FOR UPDATE`;
      const row = await tx.user.findUnique({ where: { id: userId }, select: { photoFile: true } });
      if (!row) throw new StudentError("NOT_FOUND");
      previous = row.photoFile;
      await tx.user.update({ where: { id: userId }, data: { photoFile: name } });
      await log(tx, previous);
    });
  } catch (error) {
    await removeFile(name);
    throw error;
  }
  await removeFile(previous);
  return { photoFile: name };
}

/** Clears an account's photo and then deletes the file. Nothing to do when there is none. */
async function clearPhoto(userId: string, log: (tx: Tx) => Promise<void>): Promise<void> {
  let previous: string | null = null;
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "user" WHERE "id" = ${userId} FOR UPDATE`;
    const row = await tx.user.findUnique({ where: { id: userId }, select: { photoFile: true } });
    if (!row) throw new StudentError("NOT_FOUND");
    previous = row.photoFile;
    if (!previous) return;
    await tx.user.update({ where: { id: userId }, data: { photoFile: null } });
    await log(tx);
  });
  await removeFile(previous);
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

/** Removes a student's photo, for an administrator (the initials avatar shows again). The file is deleted after the database is updated. */
export async function removeStudentPhoto(actorId: string, studentId: string): Promise<void> {
  await requireAdmin(actorId);
  const student = await prisma.user.findFirst({ where: { id: studentId, role: "STUDENT" }, select: { id: true } });
  if (!student) throw new StudentError("NOT_FOUND");
  await clearPhoto(studentId, (tx) =>
    recordActivity(tx, { studentId, actorId, type: "PROFILE_UPDATED", details: { changes: { photo: { from: "set", to: null } } } }).then(() => undefined),
  );
}

/**
 * Who may change their own photo: a student or an administrator whose account is active and who has replaced any temporary
 * password (the same bar as every other page). The account is read from the database, never taken from the request.
 */
async function requireSelf(userId: string): Promise<void> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true, accountStatus: true, mustChangePassword: true } });
  if (!user) throw new StudentError("NOT_FOUND");
  if (user.accountStatus !== "ACTIVE" || user.mustChangePassword) throw new StudentError("FORBIDDEN");
  if (user.role !== "STUDENT" && user.role !== "ADMIN") throw new StudentError("FORBIDDEN");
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
 * The picture for a viewer. Everyone may see their own photo (a student's or an administrator's); an administrator may also see
 * any student's. Returns null when there is nothing this viewer may see (no photo, someone else's, a missing file).
 */
export async function readUserPhoto(viewerId: string, ownerId: string): Promise<Buffer | null> {
  const viewer = await prisma.user.findUnique({ where: { id: viewerId }, select: { role: true, mustChangePassword: true, accountStatus: true } });
  if (!viewer || viewer.mustChangePassword || viewer.accountStatus !== "ACTIVE") return null;
  const own = viewerId === ownerId;
  if (!own && viewer.role !== "ADMIN") return null;
  const owner = await prisma.user.findFirst({ where: own ? { id: ownerId } : { id: ownerId, role: "STUDENT" }, select: { photoFile: true } });
  const full = owner?.photoFile ? photoPath(owner.photoFile) : null;
  if (!full) return null;
  return readFile(full).catch(() => null);
}
