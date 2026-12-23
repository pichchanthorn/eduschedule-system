import "server-only";
import { MATERIALS_PER_SECTION, type MaterialKind } from "@/domain/materials";
import { assertStudent } from "@/features/registration/authorization";
import { RegistrationError } from "@/features/registration/errors";
import { withSectionLock } from "@/features/registration/locking";
import { Prisma } from "@/generated/prisma/client";
import { fieldErrorsOf } from "@/lib/action-errors";
import { prisma } from "@/server/db";
import { MaterialError } from "./errors";
import { materialInputSchema, type MaterialInput } from "./schemas";

// Class materials: links shared with the students of one section. Who may do what is decided here, against the database, on every call:
//  - a student sees them only while they have an ACTIVE registration in the PUBLISHED section;
//  - an instructor sees and changes those of the PUBLISHED sections they teach, and nobody else's;
//  - an administrator sees and changes those of every section, except that a cancelled section cannot be changed.
//
// The table came with its own migration. A site that has not run it yet has no such table: reading then answers null ("nothing to
// show"), so every page keeps working, and a change is refused with MATERIALS_NOT_READY.

export interface MaterialDto {
  id: string;
  title: string;
  url: string;
  note: string | null;
  kind: MaterialKind;
}

const materialSelect = { id: true, title: true, url: true, note: true, kind: true } as const;

/** Oldest first: the order in which a course is taught. */
const materialsOf = (sectionId: string) =>
  ({ where: { sectionId }, select: materialSelect, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }) satisfies Prisma.SectionMaterialFindManyArgs;

const tableIsMissing = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2021";

async function readMaterials(sectionId: string): Promise<MaterialDto[] | null> {
  try {
    return await prisma.sectionMaterial.findMany(materialsOf(sectionId));
  } catch (error) {
    if (tableIsMissing(error)) return null;
    throw error;
  }
}

/** For a student: the materials of a section they are registered in now. Null when there is nothing for them to see, whatever the reason. */
export async function listMyMaterials(studentId: string, sectionId: string): Promise<MaterialDto[] | null> {
  await assertStudent(studentId);
  const registration = await prisma.registration.findFirst({
    where: { studentId, sectionId, status: "ACTIVE", section: { status: "PUBLISHED" } },
    select: { id: true },
  });
  return registration ? readMaterials(sectionId) : null;
}

/** Refuses anyone who does not look after this section's materials. Somebody else's section is NOT_FOUND, like one that does not exist. */
async function assertLooksAfter(client: Prisma.TransactionClient, actorId: string, sectionId: string, changing: boolean): Promise<void> {
  const actor = await client.user.findUnique({ where: { id: actorId }, select: { role: true, mustChangePassword: true, accountStatus: true } });
  if (!actor || actor.role === "STUDENT" || actor.mustChangePassword || actor.accountStatus !== "ACTIVE") throw new MaterialError("FORBIDDEN");
  const section = await client.section.findUnique({ where: { id: sectionId }, select: { status: true, instructor: { select: { userId: true } } } });
  if (!section) throw new MaterialError("NOT_FOUND");
  if (actor.role === "INSTRUCTOR") {
    if (section.status !== "PUBLISHED" || section.instructor?.userId !== actorId) throw new MaterialError("NOT_FOUND");
  } else if (changing && section.status === "CANCELLED") throw new MaterialError("SECTION_CANCELLED");
}

/** For the section's instructor and for administrators. Null when this site has no table for materials yet. */
export async function listSectionMaterials(actorId: string, sectionId: string): Promise<MaterialDto[] | null> {
  await assertLooksAfter(prisma, actorId, sectionId, false);
  return readMaterials(sectionId);
}

function parseMaterial(raw: unknown): MaterialInput {
  const parsed = materialInputSchema.safeParse(raw);
  if (!parsed.success) throw new MaterialError("VALIDATION", fieldErrorsOf(parsed.error.issues));
  return parsed.data;
}

/** One change, with the section locked: its status, its instructor and the number of its materials cannot change in the middle. */
async function change<T>(actorId: string, sectionId: string, work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  // First without the lock, so that somebody with no business here cannot hold up a section's registrations.
  await assertLooksAfter(prisma, actorId, sectionId, true);
  try {
    return await withSectionLock(sectionId, {}, async (tx) => {
      await assertLooksAfter(tx, actorId, sectionId, true);
      return work(tx);
    });
  } catch (error) {
    if (tableIsMissing(error)) throw new MaterialError("MATERIALS_NOT_READY");
    if (error instanceof RegistrationError) throw new MaterialError(error.code === "NOT_FOUND" || error.code === "BUSY" ? error.code : "UNKNOWN");
    throw error;
  }
}

export async function addMaterial(actorId: string, sectionId: string, rawInput: unknown): Promise<MaterialDto> {
  return change(actorId, sectionId, async (tx) => {
    const data = parseMaterial(rawInput);
    if ((await tx.sectionMaterial.count({ where: { sectionId } })) >= MATERIALS_PER_SECTION) throw new MaterialError("MATERIALS_FULL");
    return tx.sectionMaterial.create({ data: { ...data, sectionId }, select: materialSelect });
  });
}

// A material is always named together with its section, and the section is the one that was checked: the id of another section's material
// matches nothing.

export async function updateMaterial(actorId: string, sectionId: string, id: string, rawInput: unknown): Promise<void> {
  await change(actorId, sectionId, async (tx) => {
    const { count } = await tx.sectionMaterial.updateMany({ where: { id, sectionId }, data: parseMaterial(rawInput) });
    if (count === 0) throw new MaterialError("NOT_FOUND");
  });
}

export async function removeMaterial(actorId: string, sectionId: string, id: string): Promise<void> {
  await change(actorId, sectionId, async (tx) => {
    const { count } = await tx.sectionMaterial.deleteMany({ where: { id, sectionId } });
    if (count === 0) throw new MaterialError("NOT_FOUND");
  });
}
