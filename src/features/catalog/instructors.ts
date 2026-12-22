import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { fieldErrorsOf } from "@/lib/action-errors";
import { prisma } from "@/server/db";
import { assertAdmin } from "./authorization";
import { CatalogError } from "./errors";
import { instructorInputSchema, type InstructorInput } from "./schemas";

/** The only instructor fields that ever leave the server. Students see the name alone (see instructor-name.ts). */
export interface InstructorDto {
  id: string;
  name: string;
  /** For administrators: it tells two people with the same name apart. */
  email: string | null;
  /** An inactive instructor keeps the classes they have and is offered to no new one. */
  isActive: boolean;
}

const instructorSelect = { id: true, name: true, email: true, isActive: true } as const;

/** Validates untrusted input. Authorization has already passed, so field errors are safe to return. */
function parseInstructorInput(raw: unknown): InstructorInput {
  const parsed = instructorInputSchema.safeParse(raw);
  if (!parsed.success) throw new CatalogError("VALIDATION", { fieldErrors: fieldErrorsOf(parsed.error.issues) });
  return parsed.data;
}

function translateWriteError(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    // Both unique rules mean the same to an administrator: one email address per person, and one row per name and email address.
    if (error.code === "P2002") throw new CatalogError("INSTRUCTOR_TAKEN");
    if (error.code === "P2025") throw new CatalogError("NOT_FOUND");
  }
  throw error;
}

const byText = new Intl.Collator("en", { sensitivity: "base" }).compare;

/** All instructors, by name. ADMIN only. */
export async function listInstructors(actorId: string): Promise<InstructorDto[]> {
  await assertAdmin(actorId);
  const rows = await prisma.instructor.findMany({ select: instructorSelect });
  return rows.sort((a, b) => byText(a.name, b.name) || byText(a.email ?? "", b.email ?? ""));
}

/** One instructor, or null when no instructor has this id. ADMIN only. */
export async function findInstructor(actorId: string, id: string): Promise<InstructorDto | null> {
  await assertAdmin(actorId);
  return prisma.instructor.findUnique({ where: { id }, select: instructorSelect });
}

/** Add an instructor to the list. ADMIN only. This creates no account: an instructor does not sign in. */
export async function createInstructor(actorId: string, rawInput: unknown): Promise<InstructorDto> {
  await assertAdmin(actorId);
  const data = parseInstructorInput(rawInput);
  try {
    return await prisma.instructor.create({ data, select: instructorSelect });
  } catch (error) {
    return translateWriteError(error);
  }
}

/**
 * Update an instructor. ADMIN only. A new name shows at once on every section they teach, because sections point at the instructor and
 * hold no copy of the name. Making them inactive changes no section: see reserveInstructor for what an inactive instructor means.
 */
export async function updateInstructor(actorId: string, id: string, rawInput: unknown): Promise<InstructorDto> {
  await assertAdmin(actorId);
  const data = parseInstructorInput(rawInput);
  try {
    return await prisma.instructor.update({ where: { id }, data, select: instructorSelect });
  } catch (error) {
    return translateWriteError(error);
  }
}
