import "server-only";
import { formatDateOnly } from "@/domain/timezone";
import { Prisma } from "@/generated/prisma/client";
import { RegistrationError } from "@/features/registration/errors";
import { withBoundedLocks, type LockOptions } from "@/features/registration/locking";
import { fieldErrorsOf } from "@/lib/action-errors";
import { prisma } from "@/server/db";
import { assertAdmin } from "./authorization";
import { assertTermClassroomsFree } from "./classroom-booking";
import { catalogCodeFor, CatalogError } from "./errors";
import { assertTermInstructorsFree } from "./instructor-booking";
import { termInputSchema, type TermInput } from "./schemas";

/**
 * The only term fields that ever leave the server. Dates are plain "YYYY-MM-DD" text (no time, no zone).
 * Registration times are UTC instants as ISO text; the UI shows them in Cambodia time.
 */
export interface TermDto {
  id: string;
  code: string;
  nameEn: string;
  nameKm: string | null;
  startDate: string;
  endDate: string;
  registrationOpensAt: string;
  registrationClosesAt: string;
}

const termSelect = {
  id: true,
  code: true,
  nameEn: true,
  nameKm: true,
  startDate: true,
  endDate: true,
  registrationOpensAt: true,
  registrationClosesAt: true,
} as const;

type TermRow = Prisma.TermGetPayload<{ select: typeof termSelect }>;

function toDto(row: TermRow): TermDto {
  return {
    id: row.id,
    code: row.code,
    nameEn: row.nameEn,
    nameKm: row.nameKm,
    startDate: formatDateOnly(row.startDate),
    endDate: formatDateOnly(row.endDate),
    registrationOpensAt: row.registrationOpensAt.toISOString(),
    registrationClosesAt: row.registrationClosesAt.toISOString(),
  };
}

/** Validates untrusted input. Authorization has already passed, so field errors are safe to return. */
function parseTermInput(raw: unknown): TermInput {
  const parsed = termInputSchema.safeParse(raw);
  if (!parsed.success) {
    throw new CatalogError("VALIDATION", { fieldErrors: fieldErrorsOf(parsed.error.issues) });
  }
  return parsed.data;
}

function translateWriteError(error: unknown): never {
  if (error instanceof RegistrationError) throw new CatalogError(catalogCodeFor(error.code)); // a lock timeout is BUSY
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    // Unique constraint: the only unique column a caller can influence is the term code.
    if (error.code === "P2002") throw new CatalogError("TERM_CODE_TAKEN");
    // The record to update does not exist (for example, it was removed in the meantime).
    if (error.code === "P2025") throw new CatalogError("NOT_FOUND");
  }
  throw error;
}

/** All terms, newest start date first (ties broken by code). ADMIN only. */
export async function listTerms(actorId: string): Promise<TermDto[]> {
  await assertAdmin(actorId);
  const rows = await prisma.term.findMany({
    select: termSelect,
    orderBy: [{ startDate: "desc" }, { code: "asc" }],
  });
  return rows.map(toDto);
}

/** One term, or null when no term has this id. ADMIN only. */
export async function findTerm(actorId: string, id: string): Promise<TermDto | null> {
  await assertAdmin(actorId);
  const row = await prisma.term.findUnique({ where: { id }, select: termSelect });
  return row ? toDto(row) : null;
}

/** Create a term. ADMIN only. The id and timestamps are always generated here, never taken from input. */
export async function createTerm(actorId: string, rawInput: unknown): Promise<TermDto> {
  await assertAdmin(actorId);
  const data = parseTermInput(rawInput);
  try {
    return toDto(await prisma.term.create({ data, select: termSelect }));
  } catch (error) {
    return translateWriteError(error);
  }
}

/**
 * Update a term. ADMIN only. Updating a term that does not exist fails; it never creates one. New dates may make the term run at the
 * same time as another one: if two classes would then share a classroom (CLASSROOM_CONFLICT) or an instructor (INSTRUCTOR_CONFLICT),
 * nothing is saved.
 */
export async function updateTerm(actorId: string, id: string, rawInput: unknown, options: LockOptions = {}): Promise<TermDto> {
  await assertAdmin(actorId);
  const data = parseTermInput(rawInput);
  try {
    return await withBoundedLocks(options, async (tx) => {
      const term = await tx.term.update({ where: { id }, data, select: termSelect });
      await assertTermClassroomsFree(tx, id);
      await assertTermInstructorsFree(tx, id);
      return toDto(term);
    });
  } catch (error) {
    return translateWriteError(error);
  }
}
