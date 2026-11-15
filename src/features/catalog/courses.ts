import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { systemClock, type Clock } from "@/domain/registration";
import { fieldErrorsOf } from "@/lib/action-errors";
import { prisma } from "@/server/db";
import { assertAdmin } from "./authorization";
import { CatalogError } from "./errors";
import { toPosterKey, type CoursePosterKey } from "./course-poster-keys";
import { lockUploadForClaim, purgeStaleUploadsQuietly, withPosterTransaction } from "./poster-upload/posters";
import { courseInputSchema, type CourseInput } from "./schemas";

/** The only course fields that ever leave the server: no timestamps, no internal columns. */
export interface CourseDto {
  id: string;
  code: string;
  titleEn: string;
  titleKm: string | null;
  description: string | null;
  credits: number;
  /** The chosen poster, or null for "automatic". A stored value that is not one of the 12 keys reads as null. */
  imageKey: CoursePosterKey | null;
  /** The id of the uploaded poster, or null. A course has an uploaded poster or a built-in key, never both. */
  posterUploadId: string | null;
}

const courseSelect = {
  id: true,
  code: true,
  titleEn: true,
  titleKm: true,
  description: true,
  credits: true,
  imageKey: true,
  posterUploadId: true,
} as const;

type CourseRow = Prisma.CourseGetPayload<{ select: typeof courseSelect }>;

/**
 * Row to DTO. The stored poster key is checked against the fixed list here, so an unknown value (for example one
 * left by an older version) never leaves the server: it reads as "automatic". Reading does not change the row, and
 * an update that does not mention the poster leaves the stored value as it is.
 */
function toDto(row: CourseRow): CourseDto {
  return { ...row, imageKey: toPosterKey(row.imageKey) };
}

/** Validates untrusted input. Authorization has already passed, so field errors are safe to return. */
function parseCourseInput(raw: unknown): CourseInput {
  const parsed = courseInputSchema.safeParse(raw);
  if (!parsed.success) {
    throw new CatalogError("VALIDATION", { fieldErrors: fieldErrorsOf(parsed.error.issues) });
  }
  return parsed.data;
}

function translateWriteError(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    // Unique constraint: the only unique column a caller can influence is the course code. (The uploaded poster is
    // single-use too, but the claim checks that under a lock first, so it cannot reach this point.)
    if (error.code === "P2002") throw new CatalogError("COURSE_CODE_TAKEN");
    // The record to update does not exist (for example, it was removed in the meantime).
    if (error.code === "P2025") throw new CatalogError("NOT_FOUND");
  }
  throw error;
}

// --- The poster part of a course save ---------------------------------------------------------------------------

/** What a course save says about the poster. */
type PosterChange =
  /** Neither imageKey nor posterUploadId was given: the poster stays exactly as it is. */
  | { kind: "unchanged" }
  /** A built-in poster, or Automatic (imageKey null). Any uploaded poster is let go. */
  | { kind: "builtin"; imageKey: CoursePosterKey | null }
  /** An uploaded poster. It is claimed, the built-in key is cleared, and any previous upload is let go. */
  | { kind: "upload"; uploadId: string }
  /** posterUploadId was null and no imageKey was given: both poster choices are cleared. */
  | { kind: "clear" };

function posterChangeOf(input: CourseInput): PosterChange {
  if (typeof input.posterUploadId === "string") return { kind: "upload", uploadId: input.posterUploadId };
  if (input.imageKey !== undefined) return { kind: "builtin", imageKey: input.imageKey };
  if (input.posterUploadId === null) return { kind: "clear" };
  return { kind: "unchanged" };
}

/** The course columns for a poster change. Both are always set together, so the database's either-or rule holds. */
function posterColumns(change: PosterChange): { imageKey?: CoursePosterKey | null; posterUploadId?: string | null } {
  switch (change.kind) {
    case "unchanged":
      return {};
    case "builtin":
      return { imageKey: change.imageKey, posterUploadId: null };
    case "upload":
      return { imageKey: null, posterUploadId: change.uploadId };
    case "clear":
      return { imageKey: null, posterUploadId: null };
  }
}

/** The text fields of a course, named one by one so nothing else from the input can reach the database. */
function courseFields(input: CourseInput) {
  return {
    code: input.code,
    titleEn: input.titleEn,
    titleKm: input.titleKm,
    description: input.description,
    credits: input.credits,
  };
}

export interface CourseWriteOptions {
  /** The time source for the 24-hour rule on uploads. Tests pass a fixed clock; the default is the real one. */
  clock?: Clock;
}

// --- Reading ----------------------------------------------------------------------------------------------------

/** All courses, ordered by code. ADMIN only. */
export async function listCourses(actorId: string): Promise<CourseDto[]> {
  await assertAdmin(actorId);
  return (await prisma.course.findMany({ select: courseSelect, orderBy: { code: "asc" } })).map(toDto);
}

/** One course, or null when no course has this id. ADMIN only. */
export async function findCourse(actorId: string, id: string): Promise<CourseDto | null> {
  await assertAdmin(actorId);
  const row = await prisma.course.findUnique({ where: { id }, select: courseSelect });
  return row ? toDto(row) : null;
}

// --- Writing ----------------------------------------------------------------------------------------------------

/**
 * Create a course. ADMIN only. The id and timestamps are always generated here, never taken from input.
 *
 * With an uploaded poster the upload is claimed in the same transaction that creates the course: it either all
 * happens or none of it does, and a failed create leaves the upload free to be used again.
 */
export async function createCourse(actorId: string, rawInput: unknown, options: CourseWriteOptions = {}): Promise<CourseDto> {
  await assertAdmin(actorId);
  const input = parseCourseInput(rawInput);
  const clock = options.clock ?? systemClock;
  const change = posterChangeOf(input);
  const data = { ...courseFields(input), ...posterColumns(change) };
  try {
    if (change.kind !== "upload") return toDto(await prisma.course.create({ data, select: courseSelect }));

    const row = await withPosterTransaction(async (tx) => {
      await lockUploadForClaim(tx, change.uploadId, actorId, null, clock);
      return tx.course.create({ data, select: courseSelect });
    });
    await purgeStaleUploadsQuietly(clock);
    return toDto(row);
  } catch (error) {
    return translateWriteError(error);
  }
}

/**
 * Update a course. ADMIN only. Updating a course that does not exist fails; it never creates one.
 *
 * A save that does not mention the poster is a single statement and leaves the poster alone. A save that does
 * (a built-in key, Automatic, or an upload) runs in one transaction: the course row is locked, a new upload is
 * claimed, the course is changed, and the previous uploaded poster, if the course had one and it is no longer used,
 * is deleted. If anything fails the whole transaction is undone, so the current poster is still there and a new
 * upload has not been used up.
 */
export async function updateCourse(
  actorId: string,
  id: string,
  rawInput: unknown,
  options: CourseWriteOptions = {},
): Promise<CourseDto> {
  await assertAdmin(actorId);
  const input = parseCourseInput(rawInput);
  const clock = options.clock ?? systemClock;
  const change = posterChangeOf(input);
  const data = { ...courseFields(input), ...posterColumns(change) };
  try {
    if (change.kind === "unchanged") return toDto(await prisma.course.update({ where: { id }, data, select: courseSelect }));

    const row = await withPosterTransaction(async (tx) => {
      // Lock order, here and in the claim: the course row first, then the upload row.
      const current = await tx.$queryRaw<{ poster_upload_id: string | null }[]>`
        SELECT "poster_upload_id" FROM "course" WHERE "id" = ${id} FOR UPDATE`;
      if (current.length === 0) throw new CatalogError("NOT_FOUND");
      const previousUpload = current[0]?.poster_upload_id ?? null;

      if (change.kind === "upload") await lockUploadForClaim(tx, change.uploadId, actorId, id, clock);
      const updated = await tx.course.update({ where: { id }, data, select: courseSelect });

      // The old upload is unused now (the course points elsewhere), so it goes. Deleting a used one would be refused.
      if (previousUpload && previousUpload !== updated.posterUploadId) {
        await tx.coursePosterUpload.deleteMany({ where: { id: previousUpload } });
      }
      return updated;
    });
    await purgeStaleUploadsQuietly(clock);
    return toDto(row);
  } catch (error) {
    return translateWriteError(error);
  }
}
