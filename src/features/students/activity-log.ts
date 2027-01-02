import "server-only";
import type { Prisma, Role } from "@/generated/prisma/client";
import { escapeLike } from "@/lib/like";
import { prisma } from "@/server/db";
import { safeErrorCodeOrNull } from "@/server/email/errors";
import {
  ACTION_TEXT,
  CSV_BOM,
  CSV_HEADER,
  activityDetailItems,
  csvRow,
  dayRange,
  describeItems,
  formatCsvTime,
  withoutSecrets,
  type ActivityQuery,
  type ActivityTypeName,
  type DetailItem,
} from "./activity-query";
import { requireAdmin } from "./authorization";
import type { EmailStatusName } from "./email-schedule";

// Reading the append-only activity log: one student's history, the global log with search and filters, and the CSV
// export of exactly what the filters show. ADMIN only; each function re-checks the actor in the database first.

export interface ActivityRowDto {
  id: string;
  /** ISO text. */
  at: string;
  type: ActivityTypeName;
  reason: string | null;
  /** The record's details with any secret-looking key removed (none are ever written). */
  details: Record<string, unknown> | null;
  /** The details as readable lines (no database IDs): what changed, and from what to what. */
  items: DetailItem[];
  /** Who did it: an administrator, or the student for their own registrations. */
  actor: { id: string; name: string; role: Role };
  student: { id: string; name: string; systemStudentId: string | null; legacyStudentId: string | null };
  /** For a suspension: how its email is doing. */
  email: { id: string; status: EmailStatusName; attempts: number; lastError: string | null } | null;
}

export interface ActivityListResult {
  rows: ActivityRowDto[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
}

const rowSelect = {
  id: true,
  createdAt: true,
  type: true,
  reason: true,
  details: true,
  actor: { select: { id: true, name: true, role: true } },
  student: { select: { id: true, name: true, systemStudentId: true, studentCode: true } },
  email: { select: { id: true, status: true, attempts: true, lastError: true } },
} as const;

type Row = Prisma.StudentActivityGetPayload<{ select: typeof rowSelect }>;

function toDto(row: Row): ActivityRowDto {
  const details = withoutSecrets(row.details);
  return {
    id: row.id,
    at: row.createdAt.toISOString(),
    type: row.type,
    reason: row.reason,
    details: details !== null && typeof details === "object" && !Array.isArray(details) ? (details as Record<string, unknown>) : null,
    items: activityDetailItems(row.type, details),
    actor: row.actor,
    student: { id: row.student.id, name: row.student.name, systemStudentId: row.student.systemStudentId, legacyStudentId: row.student.studentCode },
    // Only an allowed error code reaches a screen or a file, whatever is stored.
    email: row.email ? { ...row.email, lastError: safeErrorCodeOrNull(row.email.lastError) } : null,
  };
}

type Named = { id?: unknown; name?: unknown } | null | undefined;
const needsName = (v: Named) => v && typeof v.id === "string" && !(typeof v.name === "string" && v.name.trim() !== "");

/**
 * Department changes and student creations written before names were kept hold only the department's ID. Their names are
 * looked up once, in one query, so the screen can show a name. (For those older records it is the department's current
 * name; every newer record keeps the name as it was at the time.)
 */
async function withDepartmentNames(rows: Row[]): Promise<Row[]> {
  const ids = new Set<string>();
  for (const row of rows) {
    const d = (row.details ?? {}) as { from?: Named; to?: Named; departmentId?: unknown; departmentName?: unknown };
    if (row.type === "DEPARTMENT_CHANGED") {
      if (needsName(d.from)) ids.add(d.from!.id as string);
      if (needsName(d.to)) ids.add(d.to!.id as string);
    } else if (row.type === "STUDENT_CREATED" && typeof d.departmentId === "string" && typeof d.departmentName !== "string") {
      ids.add(d.departmentId);
    }
  }
  if (ids.size === 0) return rows;
  const names = new Map((await prisma.department.findMany({ where: { id: { in: [...ids] } }, select: { id: true, name: true } })).map((d) => [d.id, d.name]));
  return rows.map((row) => {
    if (row.type !== "DEPARTMENT_CHANGED" && row.type !== "STUDENT_CREATED") return row;
    const d = { ...((row.details ?? {}) as Record<string, unknown>) } as { from?: Named; to?: Named; departmentId?: unknown; departmentName?: unknown };
    if (row.type === "DEPARTMENT_CHANGED") {
      if (needsName(d.from)) d.from = { ...d.from, name: names.get(d.from!.id as string) ?? null };
      if (needsName(d.to)) d.to = { ...d.to, name: names.get(d.to!.id as string) ?? null };
    } else if (typeof d.departmentId === "string" && typeof d.departmentName !== "string") {
      d.departmentName = names.get(d.departmentId) ?? null;
    }
    return { ...row, details: d as Row["details"] };
  });
}

/** The database filter for a query. Every filter is applied in the database, never in memory. */
export function activityWhere(query: ActivityQuery): Prisma.StudentActivityWhereInput {
  const range = dayRange(query.from, query.to);
  const q = escapeLike(query.q.trim());
  return {
    ...(query.type ? { type: query.type } : {}),
    ...(query.admin ? { actorId: query.admin } : {}),
    ...(query.student ? { studentId: query.student } : {}),
    ...(range.gte || range.lt ? { createdAt: range } : {}),
    ...(q
      ? {
          OR: [
            { student: { name: { contains: q, mode: "insensitive" } } },
            { student: { systemStudentId: { contains: q, mode: "insensitive" } } },
            { student: { universityStudentId: { contains: q, mode: "insensitive" } } },
            { student: { studentCode: { contains: q, mode: "insensitive" } } },
            { student: { email: { contains: q, mode: "insensitive" } } },
            { actor: { name: { contains: q, mode: "insensitive" } } },
            { reason: { contains: q, mode: "insensitive" } },
          ],
        }
      : {}),
  };
}

const ORDER = [{ createdAt: "desc" }, { id: "desc" }] as const satisfies Prisma.StudentActivityOrderByWithRelationInput[];

/** The log, newest first, one page at a time. A page beyond the end shows the last page. */
export async function listActivities(actorId: string, query: ActivityQuery): Promise<ActivityListResult> {
  await requireAdmin(actorId);
  const where = activityWhere(query);
  const total = await prisma.studentActivity.count({ where });
  const pageCount = Math.max(1, Math.ceil(total / query.pageSize));
  const page = Math.min(query.page, pageCount);
  const rows = await prisma.studentActivity.findMany({
    where,
    orderBy: [...ORDER],
    skip: (page - 1) * query.pageSize,
    take: query.pageSize,
    select: rowSelect,
  });
  return { rows: (await withDepartmentNames(rows)).map(toDto), total, page, pageSize: query.pageSize, pageCount };
}

/** One student's history: the same list, limited to that student. */
export function listStudentActivities(actorId: string, studentId: string, query: ActivityQuery): Promise<ActivityListResult> {
  return listActivities(actorId, { ...query, student: studentId });
}

export interface ActivityFilterOptions {
  actors: { id: string; name: string; role: Role }[];
}

/** Everyone who did something in the log (administrators and students), for the "performed by" filter. */
export async function listActivityFilterOptions(actorId: string): Promise<ActivityFilterOptions> {
  await requireAdmin(actorId);
  const actors = await prisma.user.findMany({
    where: { activityAsActor: { some: {} } },
    select: { id: true, name: true, role: true },
    orderBy: [{ name: "asc" }, { id: "asc" }],
  });
  return { actors };
}

// --- CSV export -----------------------------------------------------------------------------------------------

const EXPORT_BATCH = 500;

/** One record as a CSV line. Never includes a secret (see withoutSecrets and the write-time check). */
export function activityCsvLine(row: ActivityRowDto): string {
  return csvRow([
    formatCsvTime(new Date(row.at)),
    row.actor.name,
    row.actor.role,
    row.student.name,
    row.student.systemStudentId ?? "",
    row.type,
    ACTION_TEXT[row.type],
    row.reason ?? "",
    describeItems(row.items),
    // The ID the student had before system IDs existed (empty for everyone created since).
    row.student.legacyStudentId ?? "",
  ]);
}

/**
 * The CSV of exactly the records the filters show (all of them, not just one page), as UTF-8 with a byte order mark so
 * Khmer text opens correctly. The administrator is checked BEFORE this returns, so a refusal is a normal error and
 * not a download that breaks half way. Records are read in batches by a stable cursor, so memory stays small.
 */
export async function openActivityCsv(actorId: string, query: ActivityQuery): Promise<AsyncGenerator<string, void, void>> {
  await requireAdmin(actorId);
  const where = activityWhere(query);

  async function* lines(): AsyncGenerator<string, void, void> {
    yield CSV_BOM + csvRow(CSV_HEADER);
    let cursor: string | undefined;
    for (;;) {
      const rows = await prisma.studentActivity.findMany({
        where,
        orderBy: [...ORDER],
        take: EXPORT_BATCH,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        select: rowSelect,
      });
      if (rows.length === 0) return;
      yield (await withDepartmentNames(rows)).map((row) => activityCsvLine(toDto(row))).join("");
      if (rows.length < EXPORT_BATCH) return;
      cursor = rows[rows.length - 1]!.id;
    }
  }
  return lines();
}

/** The whole CSV as one string (for tests and small exports). */
export async function exportActivityCsv(actorId: string, query: ActivityQuery): Promise<string> {
  let text = "";
  for await (const chunk of await openActivityCsv(actorId, query)) text += chunk;
  return text;
}
