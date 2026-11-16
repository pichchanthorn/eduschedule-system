import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { escapeLike } from "@/lib/like";
import { prisma } from "@/server/db";
import { requireAdmin } from "./authorization";
import { StudentError } from "./errors";
import { departmentSchema } from "./schemas";

// Departments are never deleted: they are deactivated. An inactive department cannot be given to a student, and the
// students who already have it keep it. Names are unique ignoring letter case (a database index).

export interface DepartmentDto {
  id: string;
  name: string;
  active: boolean;
  studentCount: number;
  createdAt: string;
}

function isNameClash(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return true;
  return error instanceof Error && /department_name_lower_key|duplicate key/i.test(error.message);
}

const select = { id: true, name: true, active: true, createdAt: true, _count: { select: { students: true } } } as const;
type Row = Prisma.DepartmentGetPayload<{ select: typeof select }>;
const toDto = (r: Row): DepartmentDto => ({ id: r.id, name: r.name, active: r.active, studentCount: r._count.students, createdAt: r.createdAt.toISOString() });

/** All departments (active or not) with their student counts, optionally filtered by a name search. */
export async function listDepartments(actorId: string, filter: { q?: string; status?: "active" | "inactive" | null } = {}): Promise<DepartmentDto[]> {
  await requireAdmin(actorId);
  const q = filter.q?.trim();
  const rows = await prisma.department.findMany({
    where: {
      ...(q ? { name: { contains: escapeLike(q), mode: "insensitive" as const } } : {}),
      ...(filter.status ? { active: filter.status === "active" } : {}),
    },
    select,
    orderBy: [{ name: "asc" }, { id: "asc" }],
  });
  return rows.map(toDto);
}

/** Departments an administrator may pick for a student: the active ones, plus the one the student already has. */
export async function listSelectableDepartments(actorId: string, alsoInclude?: string | null): Promise<{ id: string; name: string; active: boolean }[]> {
  await requireAdmin(actorId);
  return prisma.department.findMany({
    where: { OR: [{ active: true }, ...(alsoInclude ? [{ id: alsoInclude }] : [])] },
    select: { id: true, name: true, active: true },
    orderBy: [{ name: "asc" }, { id: "asc" }],
  });
}

export async function createDepartment(actorId: string, raw: unknown): Promise<DepartmentDto> {
  await requireAdmin(actorId);
  const parsed = departmentSchema.safeParse(raw);
  if (!parsed.success) throw new StudentError("VALIDATION", { fieldErrors: { name: parsed.error.issues[0]?.message ?? "required" } });
  try {
    return toDto(await prisma.department.create({ data: { name: parsed.data.name }, select }));
  } catch (error) {
    if (isNameClash(error)) throw new StudentError("DEPARTMENT_NAME_TAKEN", { fieldErrors: { name: "departmentNameTaken" } });
    throw error;
  }
}

export async function renameDepartment(actorId: string, id: string, raw: unknown): Promise<DepartmentDto> {
  await requireAdmin(actorId);
  const parsed = departmentSchema.safeParse(raw);
  if (!parsed.success) throw new StudentError("VALIDATION", { fieldErrors: { name: parsed.error.issues[0]?.message ?? "required" } });
  try {
    return toDto(await prisma.department.update({ where: { id }, data: { name: parsed.data.name }, select }));
  } catch (error) {
    if (isNameClash(error)) throw new StudentError("DEPARTMENT_NAME_TAKEN", { fieldErrors: { name: "departmentNameTaken" } });
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") throw new StudentError("NOT_FOUND");
    throw error;
  }
}

export async function setDepartmentActive(actorId: string, id: string, active: boolean): Promise<DepartmentDto> {
  await requireAdmin(actorId);
  try {
    return toDto(await prisma.department.update({ where: { id }, data: { active }, select }));
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") throw new StudentError("NOT_FOUND");
    throw error;
  }
}
