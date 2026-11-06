import "server-only";
import { editableSectionFields, sourcesFor, type SectionField, type SectionStatus } from "@/domain/catalog";
import { Prisma } from "@/generated/prisma/client";
import { fieldErrorsOf } from "@/lib/action-errors";
import { prisma } from "@/server/db";
import { assertAdmin } from "./authorization";
import { CatalogError } from "./errors";
import { sectionInputSchema, type SectionInput } from "./schemas";

/**
 * The only section fields that ever leave the server: the section itself plus a short summary of its
 * course and term (enough to display it). No timestamps other than the publish time, no internal columns.
 */
export interface SectionDto {
  id: string;
  courseId: string;
  termId: string;
  sectionCode: string;
  capacity: number;
  status: SectionStatus;
  /** ISO text of when it was published. Kept after cancellation; null if it was never published. */
  publishedAt: string | null;
  course: { code: string; titleEn: string; titleKm: string | null };
  term: { code: string; nameEn: string; nameKm: string | null };
}

const sectionSelect = {
  id: true,
  courseId: true,
  termId: true,
  sectionCode: true,
  capacity: true,
  status: true,
  publishedAt: true,
  course: { select: { code: true, titleEn: true, titleKm: true } },
  term: { select: { code: true, nameEn: true, nameKm: true } },
} as const;

type SectionRow = Prisma.SectionGetPayload<{ select: typeof sectionSelect }>;

function toDto(row: SectionRow): SectionDto {
  return {
    id: row.id,
    courseId: row.courseId,
    termId: row.termId,
    sectionCode: row.sectionCode,
    capacity: row.capacity,
    status: row.status,
    publishedAt: row.publishedAt ? row.publishedAt.toISOString() : null,
    course: row.course,
    term: row.term,
  };
}

/** Validates untrusted input. Authorization has already passed, so field errors are safe to return. */
function parseSectionInput(raw: unknown): SectionInput {
  const parsed = sectionInputSchema.safeParse(raw);
  if (!parsed.success) {
    throw new CatalogError("VALIDATION", { fieldErrors: fieldErrorsOf(parsed.error.issues) });
  }
  return parsed.data;
}

/** The chosen course or term does not exist. Say which, so the form can point at the right field. */
async function missingReferenceError(input: SectionInput): Promise<CatalogError> {
  const [course, term] = await Promise.all([
    prisma.course.findUnique({ where: { id: input.courseId }, select: { id: true } }),
    prisma.term.findUnique({ where: { id: input.termId }, select: { id: true } }),
  ]);
  const fieldErrors: Record<string, string> = {};
  if (!course) fieldErrors.courseId = "invalidChoice";
  if (!term) fieldErrors.termId = "invalidChoice";
  return new CatalogError("VALIDATION", { fieldErrors });
}

async function translateWriteError(error: unknown, input: SectionInput): Promise<never> {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    // Unique (course, term, section code): the same code twice for one course in one term.
    if (error.code === "P2002") throw new CatalogError("SECTION_CODE_TAKEN");
    // Foreign key: the course or the term does not exist.
    if (error.code === "P2003") throw await missingReferenceError(input);
  }
  throw error;
}

function isNoMatchingRecord(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

/** All sections, optionally for one term. Newest term first, then course code, then section code. ADMIN only. */
export async function listSections(actorId: string, filter: { termId?: string | undefined } = {}): Promise<SectionDto[]> {
  await assertAdmin(actorId);
  const rows = await prisma.section.findMany({
    where: filter.termId ? { termId: filter.termId } : {},
    select: sectionSelect,
    orderBy: [{ term: { startDate: "desc" } }, { course: { code: "asc" } }, { sectionCode: "asc" }],
  });
  return rows.map(toDto);
}

/** One section, or null when no section has this id. ADMIN only. */
export async function findSection(actorId: string, id: string): Promise<SectionDto | null> {
  await assertAdmin(actorId);
  const row = await prisma.section.findUnique({ where: { id }, select: sectionSelect });
  return row ? toDto(row) : null;
}

/**
 * Create a section. ADMIN only. It always starts as a DRAFT with no publish time: status and
 * publish time are not part of the input, so a client cannot choose them.
 */
export async function createSection(actorId: string, rawInput: unknown): Promise<SectionDto> {
  await assertAdmin(actorId);
  const data = parseSectionInput(rawInput);
  try {
    return toDto(await prisma.section.create({ data, select: sectionSelect }));
  } catch (error) {
    return translateWriteError(error, data);
  }
}

const SECTION_FIELDS: readonly SectionField[] = ["courseId", "termId", "sectionCode", "capacity"];

/**
 * Update a section. ADMIN only.
 *  - DRAFT: every field may change.
 *  - PUBLISHED: capacity only. Any change to course, term or section code fails with PUBLISHED_LOCKED
 *    and nothing is written. Sending the unchanged values is fine (that is what the form does).
 *  - CANCELLED: read-only.
 * The write is guarded by the status that was checked ("... WHERE id = ? AND status = ?"), so if another
 * admin publishes or cancels in between, nothing is written and the right error is reported instead.
 */
export async function updateSection(actorId: string, id: string, rawInput: unknown): Promise<SectionDto> {
  await assertAdmin(actorId);
  const data = parseSectionInput(rawInput);

  const current = await prisma.section.findUnique({
    where: { id },
    select: { status: true, courseId: true, termId: true, sectionCode: true, capacity: true },
  });
  if (!current) throw new CatalogError("NOT_FOUND");
  if (current.status === "CANCELLED") throw new CatalogError("SECTION_CANCELLED");

  const editable = editableSectionFields(current.status);
  const lockedChanged = SECTION_FIELDS.some((field) => !editable.includes(field) && data[field] !== current[field]);
  if (lockedChanged) throw new CatalogError("PUBLISHED_LOCKED");

  const changes = Object.fromEntries(editable.map((field) => [field, data[field]])) as Partial<SectionInput>;

  try {
    return toDto(await prisma.section.update({ where: { id, status: current.status }, data: changes, select: sectionSelect }));
  } catch (error) {
    if (isNoMatchingRecord(error)) {
      // The row changed (or vanished) between the check and the write. Report what it is now.
      const now = await prisma.section.findUnique({ where: { id }, select: { status: true } });
      if (!now) throw new CatalogError("NOT_FOUND");
      if (now.status === "CANCELLED") throw new CatalogError("SECTION_CANCELLED");
      if (now.status === "PUBLISHED" && current.status === "DRAFT") throw new CatalogError("PUBLISHED_LOCKED");
      throw new CatalogError("INVALID_TRANSITION");
    }
    return translateWriteError(error, data);
  }
}

/** Moves a section to `to`, only if the transition table allows it from its current status. One atomic statement. */
async function transitionSection(actorId: string, id: string, to: "PUBLISHED" | "CANCELLED"): Promise<SectionDto> {
  await assertAdmin(actorId);
  try {
    return toDto(
      await prisma.section.update({
        where: { id, status: { in: sourcesFor(to) } },
        // Cancelling changes the status only. The publish time of a section that was published is kept.
        data: to === "PUBLISHED" ? { status: "PUBLISHED", publishedAt: new Date() } : { status: "CANCELLED" },
        select: sectionSelect,
      }),
    );
  } catch (error) {
    if (isNoMatchingRecord(error)) {
      const exists = await prisma.section.findUnique({ where: { id }, select: { id: true } });
      throw new CatalogError(exists ? "INVALID_TRANSITION" : "NOT_FOUND");
    }
    throw error;
  }
}

/** DRAFT -> PUBLISHED. Sets the publish time, once. ADMIN only. */
export function publishSection(actorId: string, id: string): Promise<SectionDto> {
  return transitionSection(actorId, id, "PUBLISHED");
}

/** DRAFT or PUBLISHED -> CANCELLED. Final. ADMIN only. */
export function cancelSection(actorId: string, id: string): Promise<SectionDto> {
  return transitionSection(actorId, id, "CANCELLED");
}
