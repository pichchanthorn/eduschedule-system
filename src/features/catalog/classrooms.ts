import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { fieldErrorsOf } from "@/lib/action-errors";
import { prisma } from "@/server/db";
import { assertAdmin } from "./authorization";
import { CatalogError } from "./errors";
import { classroomInputSchema, type ClassroomInput } from "./schemas";

/** The only classroom fields that ever leave the server. */
export interface ClassroomDto {
  id: string;
  name: string;
  building: string | null;
  /** How many people it holds, or null when nobody has said. */
  capacity: number | null;
  /** An inactive classroom keeps the classes it has and is offered to no new one. */
  isActive: boolean;
}

const classroomSelect = { id: true, name: true, building: true, capacity: true, isActive: true } as const;

/** Validates untrusted input. Authorization has already passed, so field errors are safe to return. */
function parseClassroomInput(raw: unknown): ClassroomInput {
  const parsed = classroomInputSchema.safeParse(raw);
  if (!parsed.success) throw new CatalogError("VALIDATION", { fieldErrors: fieldErrorsOf(parsed.error.issues) });
  return parsed.data;
}

function translateWriteError(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    // The only unique rule a caller can break: one name per building, ignoring capitals.
    if (error.code === "P2002") throw new CatalogError("CLASSROOM_TAKEN");
    if (error.code === "P2025") throw new CatalogError("NOT_FOUND");
  }
  throw error;
}

/** "Room 2" before "Room 10", and capitals do not matter. */
const byText = new Intl.Collator("en", { numeric: true, sensitivity: "base" }).compare;

/** All classrooms, by building and then by name; those with no building come last. ADMIN only. */
export async function listClassrooms(actorId: string): Promise<ClassroomDto[]> {
  await assertAdmin(actorId);
  const rows = await prisma.classroom.findMany({ select: classroomSelect });
  return rows.sort((a, b) => Number(a.building === null) - Number(b.building === null) || byText(a.building ?? "", b.building ?? "") || byText(a.name, b.name));
}

/** One classroom, or null when no classroom has this id. ADMIN only. */
export async function findClassroom(actorId: string, id: string): Promise<ClassroomDto | null> {
  await assertAdmin(actorId);
  return prisma.classroom.findUnique({ where: { id }, select: classroomSelect });
}

/** Add a classroom. ADMIN only. */
export async function createClassroom(actorId: string, rawInput: unknown): Promise<ClassroomDto> {
  await assertAdmin(actorId);
  const data = parseClassroomInput(rawInput);
  try {
    return await prisma.classroom.create({ data, select: classroomSelect });
  } catch (error) {
    return translateWriteError(error);
  }
}

/**
 * Update a classroom. ADMIN only. A new name shows at once on every class that uses it, because meetings point at the classroom and
 * hold no copy of its name. Making it inactive changes no class: see reserveClassrooms for what an inactive classroom means.
 */
export async function updateClassroom(actorId: string, id: string, rawInput: unknown): Promise<ClassroomDto> {
  await assertAdmin(actorId);
  const data = parseClassroomInput(rawInput);
  try {
    return await prisma.classroom.update({ where: { id }, data, select: classroomSelect });
  } catch (error) {
    return translateWriteError(error);
  }
}
