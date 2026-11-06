import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { fieldErrorsOf } from "@/lib/action-errors";
import { prisma } from "@/server/db";
import { assertAdmin } from "./authorization";
import { CatalogError } from "./errors";
import { courseInputSchema, type CourseInput } from "./schemas";

/** The only course fields that ever leave the server: no timestamps, no internal columns. */
export interface CourseDto {
  id: string;
  code: string;
  titleEn: string;
  titleKm: string | null;
  description: string | null;
  credits: number;
}

const courseSelect = {
  id: true,
  code: true,
  titleEn: true,
  titleKm: true,
  description: true,
  credits: true,
} as const;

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
    // Unique constraint: the only unique column a caller can influence is the course code.
    if (error.code === "P2002") throw new CatalogError("COURSE_CODE_TAKEN");
    // The record to update does not exist (for example, it was removed in the meantime).
    if (error.code === "P2025") throw new CatalogError("NOT_FOUND");
  }
  throw error;
}

/** All courses, ordered by code. ADMIN only. */
export async function listCourses(actorId: string): Promise<CourseDto[]> {
  await assertAdmin(actorId);
  return prisma.course.findMany({ select: courseSelect, orderBy: { code: "asc" } });
}

/** One course, or null when no course has this id. ADMIN only. */
export async function findCourse(actorId: string, id: string): Promise<CourseDto | null> {
  await assertAdmin(actorId);
  return prisma.course.findUnique({ where: { id }, select: courseSelect });
}

/** Create a course. ADMIN only. The id and timestamps are always generated here, never taken from input. */
export async function createCourse(actorId: string, rawInput: unknown): Promise<CourseDto> {
  await assertAdmin(actorId);
  const data = parseCourseInput(rawInput);
  try {
    return await prisma.course.create({ data, select: courseSelect });
  } catch (error) {
    return translateWriteError(error);
  }
}

/** Update a course. ADMIN only. Updating a course that does not exist fails; it never creates one. */
export async function updateCourse(actorId: string, id: string, rawInput: unknown): Promise<CourseDto> {
  await assertAdmin(actorId);
  const data = parseCourseInput(rawInput);
  try {
    return await prisma.course.update({ where: { id }, data, select: courseSelect });
  } catch (error) {
    return translateWriteError(error);
  }
}
