import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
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

/**
 * Sets (or replaces) a student's photo. Order: convert and validate the new picture, write the new file, update the
 * database in one transaction, and only then delete the old file. If the database update fails the new file is deleted
 * and the old photo stays exactly as it was.
 */
export async function setStudentPhoto(actorId: string, studentId: string, bytes: Uint8Array): Promise<{ photoFile: string }> {
  await requireAdmin(actorId);
  const student = await prisma.user.findFirst({ where: { id: studentId, role: "STUDENT" }, select: { photoFile: true } });
  if (!student) throw new StudentError("NOT_FOUND");

  const converted = await processPhoto(bytes);
  const name = `${randomUUID()}.webp`;
  const full = photoPath(name)!;
  await mkdir(photoDir(), { recursive: true });
  await writeFile(full, converted, { flag: "wx" });

  try {
    await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: studentId }, data: { photoFile: name } });
      await recordActivity(tx, { studentId, actorId, type: "PROFILE_UPDATED", details: { changes: { photo: { from: student.photoFile ? "set" : null, to: "set" } } } });
    });
  } catch (error) {
    await removeFile(name);
    throw error;
  }
  await removeFile(student.photoFile);
  return { photoFile: name };
}

/** Removes a student's photo (the initials avatar shows again). The file is deleted after the database is updated. */
export async function removeStudentPhoto(actorId: string, studentId: string): Promise<void> {
  await requireAdmin(actorId);
  const student = await prisma.user.findFirst({ where: { id: studentId, role: "STUDENT" }, select: { photoFile: true } });
  if (!student) throw new StudentError("NOT_FOUND");
  if (!student.photoFile) return;
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: studentId }, data: { photoFile: null } });
    await recordActivity(tx, { studentId, actorId, type: "PROFILE_UPDATED", details: { changes: { photo: { from: "set", to: null } } } });
  });
  await removeFile(student.photoFile);
}

/**
 * The picture for a viewer: an administrator may see any student's; a student only their own. Returns null when there is
 * nothing this viewer may see (no photo, someone else's, a missing file).
 */
export async function readStudentPhoto(viewerId: string, studentId: string): Promise<Buffer | null> {
  const viewer = await prisma.user.findUnique({ where: { id: viewerId }, select: { role: true, mustChangePassword: true, accountStatus: true } });
  if (!viewer || viewer.mustChangePassword || viewer.accountStatus !== "ACTIVE") return null;
  if (viewer.role !== "ADMIN" && viewerId !== studentId) return null;
  const student = await prisma.user.findFirst({ where: { id: studentId, role: "STUDENT" }, select: { photoFile: true } });
  const full = student?.photoFile ? photoPath(student.photoFile) : null;
  if (!full) return null;
  return readFile(full).catch(() => null);
}
