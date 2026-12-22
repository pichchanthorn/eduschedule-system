import "server-only";
import { randomUUID } from "node:crypto";
import { matchesStudentIdPattern } from "@/domain/student-id";
import { parseDateOnly } from "@/domain/timezone";
import { systemClock, type Clock } from "@/domain/registration";
import { generateTemporaryPassword } from "@/features/auth/password";
import { Prisma, type AccountStatus, type Gender, type StudentType } from "@/generated/prisma/client";
import { getEnv } from "@/lib/env";
import { escapeLike } from "@/lib/like";
import { auth } from "@/server/auth";
import { prisma } from "@/server/db";
import { recordActivity } from "./activity";
import { requireAdmin } from "./authorization";
import { StudentError } from "./errors";
import {
  createStudentSchema,
  ownContactSchema,
  updateStudentSchema,
  type StudentListQuery,
} from "./schemas";

// Everything here is ADMIN only; each function re-checks the actor in the database first. A "student" is a user with
// role STUDENT. An administrator is never reachable through these functions: they look students up by role, so an
// administrator's id is simply "not found". Nothing is ever deleted.

export interface StudentRowDto {
  id: string;
  name: string;
  email: string;
  /** The EduSchedule student ID (EDU-BBU-YYYY-NNNNNN / EDU-EXT-YYYY-NNNNNN): the ID shown everywhere. */
  systemStudentId: string | null;
  /** The official university ID of a BBU student, when they have one. */
  universityStudentId: string | null;
  studentType: StudentType | null;
  departmentName: string | null;
  accountStatus: AccountStatus;
  /** The photo's file name when there is one (also a cache key for the picture), otherwise null. */
  photoFile: string | null;
  createdAt: string;
}

export interface StudentListResult {
  rows: StudentRowDto[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
}

export interface StudentProfileDto {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  phone: string | null;
  gender: Gender | null;
  /** "YYYY-MM-DD" or null. */
  dateOfBirth: string | null;
  address: string | null;
  photoFile: string | null;
  /** The EduSchedule student ID: assigned by the database, never changes. */
  systemStudentId: string | null;
  /** The ID a student had before system IDs existed (their BBU ID or EXT-YYYY-NNNN), kept as it was. Null for newer students. */
  legacyStudentId: string | null;
  studentType: StudentType | null;
  /** The official university ID of a BBU student: optional, and editable. */
  universityStudentId: string | null;
  bbuVerifiedAt: string | null;
  bbuVerifiedBy: { id: string; name: string } | null;
  department: { id: string; name: string; active: boolean } | null;
  accountStatus: AccountStatus;
  mustChangePassword: boolean;
  suspendedAt: string | null;
  suspendedBy: { id: string; name: string } | null;
  suspensionReason: string | null;
  suspensionNote: string | null;
  reactivatedAt: string | null;
  reactivatedBy: { id: string; name: string } | null;
  createdAt: string;
  updatedAt: string;
}

const rowSelect = {
  id: true,
  name: true,
  email: true,
  systemStudentId: true,
  universityStudentId: true,
  studentType: true,
  accountStatus: true,
  photoFile: true,
  createdAt: true,
  department: { select: { name: true } },
} as const;

const profileSelect = {
  id: true,
  name: true,
  email: true,
  emailVerified: true,
  phone: true,
  gender: true,
  dateOfBirth: true,
  address: true,
  photoFile: true,
  systemStudentId: true,
  studentCode: true,
  studentType: true,
  universityStudentId: true,
  bbuVerifiedAt: true,
  bbuVerifiedBy: { select: { id: true, name: true } },
  department: { select: { id: true, name: true, active: true } },
  accountStatus: true,
  mustChangePassword: true,
  suspendedAt: true,
  suspendedBy: { select: { id: true, name: true } },
  suspensionReason: true,
  suspensionNote: true,
  reactivatedAt: true,
  reactivatedBy: { select: { id: true, name: true } },
  createdAt: true,
  updatedAt: true,
} as const;

type ProfileRow = Prisma.UserGetPayload<{ select: typeof profileSelect }>;

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const iso = (d: Date | null) => (d ? d.toISOString() : null);

export function toProfileDto(row: ProfileRow): StudentProfileDto {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    emailVerified: row.emailVerified,
    phone: row.phone,
    gender: row.gender,
    dateOfBirth: day(row.dateOfBirth),
    address: row.address,
    photoFile: row.photoFile,
    systemStudentId: row.systemStudentId,
    legacyStudentId: row.studentCode,
    studentType: row.studentType,
    universityStudentId: row.universityStudentId,
    bbuVerifiedAt: iso(row.bbuVerifiedAt),
    bbuVerifiedBy: row.bbuVerifiedBy,
    department: row.department,
    accountStatus: row.accountStatus,
    mustChangePassword: row.mustChangePassword,
    suspendedAt: iso(row.suspendedAt),
    suspendedBy: row.suspendedBy,
    suspensionReason: row.suspensionReason,
    suspensionNote: row.suspensionNote,
    reactivatedAt: iso(row.reactivatedAt),
    reactivatedBy: row.reactivatedBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

// --- Reading --------------------------------------------------------------------------------------------------

/**
 * The directory: search, filters, sorting and paging all happen in the database. Returns one page and the total number
 * of matching students.
 */
export async function listStudents(actorId: string, query: StudentListQuery): Promise<StudentListResult> {
  await requireAdmin(actorId);

  const where: Prisma.UserWhereInput = {
    role: "STUDENT",
    ...(query.type ? { studentType: query.type } : {}),
    ...(query.status ? { accountStatus: query.status } : {}),
    ...(query.department === "none" ? { departmentId: null } : query.department ? { departmentId: query.department } : {}),
    ...(query.q
      ? {
          OR: [
            { name: { contains: escapeLike(query.q), mode: "insensitive" } },
            { email: { contains: escapeLike(query.q), mode: "insensitive" } },
            // The system ID, the University ID and the legacy ID are all found by the same search box.
            { systemStudentId: { contains: escapeLike(query.q), mode: "insensitive" } },
            { universityStudentId: { contains: escapeLike(query.q), mode: "insensitive" } },
            { studentCode: { contains: escapeLike(query.q), mode: "insensitive" } },
          ],
        }
      : {}),
  };
  const direction = query.dir;
  const orderBy: Prisma.UserOrderByWithRelationInput[] =
    query.sort === "studentId"
      ? [{ systemStudentId: direction }, { id: "asc" }]
      : query.sort === "created"
        ? [{ createdAt: direction }, { id: "asc" }]
        : [{ name: direction }, { id: "asc" }];

  const total = await prisma.user.count({ where });
  const pageCount = Math.max(1, Math.ceil(total / query.pageSize));
  // A page past the end shows the last page, so a stale link never shows an empty list for a non-empty result.
  const page = Math.min(query.page, pageCount);
  const rows = await prisma.user.findMany({
    where,
    select: rowSelect,
    orderBy,
    skip: (page - 1) * query.pageSize,
    take: query.pageSize,
  });

  return {
    rows: rows.map((r) => ({
      id: r.id,
      name: r.name,
      email: r.email,
      systemStudentId: r.systemStudentId,
      universityStudentId: r.universityStudentId,
      studentType: r.studentType,
      departmentName: r.department?.name ?? null,
      accountStatus: r.accountStatus,
      photoFile: r.photoFile,
      createdAt: r.createdAt.toISOString(),
    })),
    total,
    page,
    pageSize: query.pageSize,
    pageCount,
  };
}

/** One student's profile, or null when there is no student with this id (an administrator's id is "no student"). */
export async function getStudentProfile(actorId: string, studentId: string): Promise<StudentProfileDto | null> {
  await requireAdmin(actorId);
  const row = await prisma.user.findFirst({ where: { id: studentId, role: "STUDENT" }, select: profileSelect });
  return row ? toProfileDto(row) : null;
}

/** A student's own profile, read-only. Only the signed-in student's own row can be read. */
/**
 * A signed-in student changes their own phone number and address, and nothing else: there is no "whose" input and no other field is
 * read from `input`. Like a change of one's own photo, it is not an administrator's action, so it is not in the activity history.
 */
export async function updateOwnContact(studentId: string, input: unknown): Promise<{ phone: string | null; address: string | null }> {
  const parsed = ownContactSchema.safeParse(input);
  if (!parsed.success) throw new StudentError("VALIDATION", { fieldErrors: fieldErrorsOf(parsed.error.issues) });
  const data = parsed.data;
  const { count } = await prisma.user.updateMany({
    where: { id: studentId, role: "STUDENT", accountStatus: "ACTIVE", mustChangePassword: false },
    data,
  });
  if (count !== 1) throw new StudentError("FORBIDDEN");
  return data;
}

export async function getMyProfile(studentId: string): Promise<StudentProfileDto | null> {
  const row = await prisma.user.findFirst({ where: { id: studentId, role: "STUDENT" }, select: profileSelect });
  return row ? toProfileDto(row) : null;
}

// --- Creating -------------------------------------------------------------------------------------------------

export interface CreatedStudent {
  id: string;
  name: string;
  email: string;
  /** The EduSchedule student ID the database assigned. */
  systemStudentId: string;
  studentType: StudentType;
  /** Shown to the administrator exactly once. Never stored in plaintext, never logged, never put in an activity record. */
  temporaryPassword: string;
}

function mapUniqueViolation(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    const where = JSON.stringify(error.meta ?? {});
    if (/email/i.test(where)) throw new StudentError("EMAIL_TAKEN", { fieldErrors: { email: "emailTaken" } });
    if (/university_student_id|universityStudentId/i.test(where)) {
      throw new StudentError("STUDENT_ID_TAKEN", { fieldErrors: { universityStudentId: "studentIdTaken" } });
    }
    throw new StudentError("EMAIL_TAKEN");
  }
  throw error;
}

/** Checks a department may be given to a student now: it exists and is active. */
async function assertSelectableDepartment(tx: Prisma.TransactionClient, departmentId: string, currentDepartmentId?: string | null): Promise<{ name: string }> {
  const dept = await tx.department.findUnique({ where: { id: departmentId }, select: { active: true, name: true } });
  if (!dept) throw new StudentError("VALIDATION", { fieldErrors: { departmentId: "invalidChoice" } });
  // Keeping the department a student already has is always fine, even once it is inactive.
  if (!dept.active && departmentId !== currentDepartmentId) throw new StudentError("DEPARTMENT_INACTIVE", { fieldErrors: { departmentId: "departmentInactive" } });
  return { name: dept.name };
}

/**
 * Creates a student account. Every student gets an EduSchedule system ID from the database (EDU-BBU-YYYY-NNNNNN or
 * EDU-EXT-YYYY-NNNNNN); nothing in the request can set it. BBU: the administrator may enter the official university ID (optional),
 * and verifies the student (the existing BBU verification fields). A secure
 * temporary password is generated, hashed (Better Auth's hasher) and the student must replace it at first sign-in. The
 * email is not marked verified. The account and its records are saved in one transaction.
 */
export async function createStudent(actorId: string, rawInput: unknown, options: { clock?: Clock } = {}): Promise<CreatedStudent> {
  await requireAdmin(actorId);
  const parsed = createStudentSchema.safeParse(rawInput);
  if (!parsed.success) throw new StudentError("VALIDATION", { fieldErrors: fieldErrorsOf(parsed.error.issues) });
  const input = parsed.data;
  const now = (options.clock ?? systemClock)();

  // The University ID is optional; when one is given it must match the configured format.
  if (input.type === "BBU" && input.universityStudentId) {
    if (!matchesStudentIdPattern(input.universityStudentId, getEnv().BBU_STUDENT_ID_PATTERN)) {
      throw new StudentError("INVALID_STUDENT_ID", { fieldErrors: { universityStudentId: "invalidStudentId" } });
    }
  }

  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await (await auth.$context).password.hash(temporaryPassword);
  const userId = randomUUID();

  try {
    const created = await prisma.$transaction(async (tx) => {
      const department = input.departmentId ? await assertSelectableDepartment(tx, input.departmentId) : null;
      const user = await tx.user.create({
        data: {
          id: userId,
          name: input.name,
          email: input.email,
          emailVerified: false,
          role: "STUDENT",
          studentType: input.type,
          phone: input.phone,
          gender: input.gender,
          dateOfBirth: input.dateOfBirth ? parseDateOnly(input.dateOfBirth) : null,
          address: input.address,
          departmentId: input.departmentId,
          mustChangePassword: true,
          createdAt: now,
          ...(input.type === "BBU"
            ? { universityStudentId: input.universityStudentId, bbuVerifiedAt: now, bbuVerifiedById: actorId }
            : {}),
        },
        select: { id: true, name: true, email: true, studentType: true },
      });
      await tx.account.create({
        data: { id: randomUUID(), accountId: userId, providerId: "credential", userId, password: passwordHash },
      });
      // The system ID is read back after the insert (the database assigns it, whichever way the row is created).
      const row = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { systemStudentId: true } });
      if (input.departmentId) {
        await tx.studentDepartmentChange.create({
          data: { studentId: userId, fromDepartmentId: null, toDepartmentId: input.departmentId, changedById: actorId, reason: "INITIAL", createdAt: now },
        });
      }
      await recordActivity(tx, {
        studentId: userId,
        actorId,
        type: "STUDENT_CREATED",
        // The department's NAME as it was at this moment is kept too, so the record still reads correctly after a rename.
        details: { studentType: input.type, systemStudentId: row.systemStudentId, universityStudentId: input.type === "BBU" ? input.universityStudentId : null, departmentId: input.departmentId, departmentName: department?.name ?? null },
        createdAt: now,
      });
      return { ...user, systemStudentId: row.systemStudentId! };
    });
    return { id: created.id, name: created.name, email: created.email, systemStudentId: created.systemStudentId, studentType: input.type, temporaryPassword };
  } catch (error) {
    return mapUniqueViolation(error);
  }
}

// --- Editing --------------------------------------------------------------------------------------------------

type Json = Prisma.InputJsonObject;

/**
 * Edits a student's profile. The student type never changes. Only the fields that really changed are written, and the
 * change is recorded with the before and after values. A department change keeps its history (with the reason).
 * BBU students must keep a department; an external student may have none. An email change marks the email unverified.
 */
export async function updateStudent(actorId: string, studentId: string, rawInput: unknown, options: { clock?: Clock } = {}): Promise<StudentProfileDto> {
  await requireAdmin(actorId);
  const parsed = updateStudentSchema.safeParse(rawInput);
  if (!parsed.success) throw new StudentError("VALIDATION", { fieldErrors: fieldErrorsOf(parsed.error.issues) });
  const input = parsed.data;
  const now = (options.clock ?? systemClock)();

  try {
    return await prisma.$transaction(async (tx) => {
      // Lock the student row so two edits at once cannot overwrite each other unnoticed.
      const locked = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "user" WHERE "id" = ${studentId} AND "role" = 'STUDENT' FOR UPDATE`;
      if (locked.length === 0) throw new StudentError("NOT_FOUND");
      const current = await tx.user.findUniqueOrThrow({ where: { id: studentId }, select: profileSelect });

      const isBbu = current.studentType === "BBU";
      if (isBbu && !input.departmentId) throw new StudentError("DEPARTMENT_REQUIRED", { fieldErrors: { departmentId: "required" } });
      // The University ID is optional (it may be added, changed or cleared); a new value must match the configured format.
      if (isBbu && input.universityStudentId && input.universityStudentId !== current.universityStudentId) {
        if (!matchesStudentIdPattern(input.universityStudentId, getEnv().BBU_STUDENT_ID_PATTERN)) {
          throw new StudentError("INVALID_STUDENT_ID", { fieldErrors: { universityStudentId: "invalidStudentId" } });
        }
      }
      const departmentChanged = (input.departmentId ?? null) !== (current.department?.id ?? null);
      const newDepartment = departmentChanged && input.departmentId ? await assertSelectableDepartment(tx, input.departmentId, current.department?.id) : null;

      const next = {
        name: input.name,
        email: input.email,
        phone: input.phone,
        gender: input.gender,
        dateOfBirth: input.dateOfBirth,
        address: input.address,
        ...(isBbu ? { universityStudentId: input.universityStudentId } : {}),
      };
      const before: Record<string, string | null> = {
        name: current.name,
        email: current.email,
        phone: current.phone,
        gender: current.gender,
        dateOfBirth: day(current.dateOfBirth),
        address: current.address,
        ...(isBbu ? { universityStudentId: current.universityStudentId } : {}),
      };
      const changes: Record<string, { from: string | null; to: string | null }> = {};
      for (const [key, to] of Object.entries(next)) {
        const from = before[key] ?? null;
        if ((to ?? null) !== from) changes[key] = { from, to: (to ?? null) as string | null };
      }

      if (Object.keys(changes).length === 0 && !departmentChanged) return toProfileDto(current);

      await tx.user.update({
        where: { id: studentId },
        data: {
          ...("name" in changes ? { name: input.name } : {}),
          ...("email" in changes ? { email: input.email, emailVerified: false } : {}),
          ...("phone" in changes ? { phone: input.phone } : {}),
          ...("gender" in changes ? { gender: input.gender } : {}),
          ...("dateOfBirth" in changes ? { dateOfBirth: input.dateOfBirth ? parseDateOnly(input.dateOfBirth) : null } : {}),
          ...("address" in changes ? { address: input.address } : {}),
          ...("universityStudentId" in changes ? { universityStudentId: input.universityStudentId } : {}),
          ...(departmentChanged ? { departmentId: input.departmentId } : {}),
          updatedAt: now,
        },
      });

      if (Object.keys(changes).length > 0) {
        await recordActivity(tx, { studentId, actorId, type: "PROFILE_UPDATED", details: { changes } as Json, createdAt: now });
      }
      if (departmentChanged) {
        const reason = input.departmentReason ?? null;
        await tx.studentDepartmentChange.create({
          data: { studentId, fromDepartmentId: current.department?.id ?? null, toDepartmentId: input.departmentId, changedById: actorId, reason, createdAt: now },
        });
        await recordActivity(tx, {
          studentId,
          actorId,
          type: "DEPARTMENT_CHANGED",
          reason,
          details: {
            from: current.department ? { id: current.department.id, name: current.department.name } : null,
            to: input.departmentId ? { id: input.departmentId, name: newDepartment?.name ?? null } : null,
          },
          createdAt: now,
        });
      }
      return toProfileDto(await tx.user.findUniqueOrThrow({ where: { id: studentId }, select: profileSelect }));
    });
  } catch (error) {
    if (error instanceof StudentError) throw error;
    return mapUniqueViolation(error);
  }
}

/** One student's department history, newest first. */
export interface DepartmentChangeDto {
  id: string;
  from: string | null;
  to: string | null;
  changedBy: string;
  reason: string | null;
  createdAt: string;
}

export async function listDepartmentHistory(actorId: string, studentId: string): Promise<DepartmentChangeDto[]> {
  await requireAdmin(actorId);
  const rows = await prisma.studentDepartmentChange.findMany({
    where: { studentId },
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    select: { id: true, reason: true, createdAt: true, fromDepartment: { select: { name: true } }, toDepartment: { select: { name: true } }, changedBy: { select: { name: true } } },
  });
  // The activity record written in the same transaction (same moment) keeps the department names as they were then, so a
  // later rename does not rewrite the history. Older records without those names fall back to the current names.
  const activities = await prisma.studentActivity.findMany({
    where: { studentId, type: { in: ["STUDENT_CREATED", "DEPARTMENT_CHANGED"] } },
    select: { type: true, details: true, createdAt: true },
  });
  const nameOf = (value: unknown): string | null => {
    const name = (value as { name?: unknown } | null)?.name;
    return typeof name === "string" && name.trim() !== "" ? name : null;
  };
  const snapshots = new Map<number, { from?: string | null; to?: string | null }>();
  for (const a of activities) {
    const details = (a.details ?? {}) as { from?: unknown; to?: unknown; departmentName?: unknown };
    const at = a.createdAt.getTime();
    if (a.type === "DEPARTMENT_CHANGED") snapshots.set(at, { from: nameOf(details.from), to: nameOf(details.to) });
    else if (typeof details.departmentName === "string") snapshots.set(at, { to: details.departmentName });
  }
  return rows.map((r) => {
    const snap = snapshots.get(r.createdAt.getTime());
    return {
      id: r.id,
      from: snap?.from ?? r.fromDepartment?.name ?? null,
      to: snap?.to ?? r.toDepartment?.name ?? null,
      changedBy: r.changedBy.name,
      reason: r.reason,
      createdAt: r.createdAt.toISOString(),
    };
  });
}

/** zod issues to { field: messageKey } (the first message per field). */
function fieldErrorsOf(issues: readonly { path: PropertyKey[]; message: string }[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of issues) {
    const key = String(issue.path[0] ?? "form");
    if (!(key in out)) out[key] = issue.message;
  }
  return out;
}
