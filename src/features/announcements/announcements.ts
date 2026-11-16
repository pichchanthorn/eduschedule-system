import "server-only";
import { systemClock, type Clock } from "@/domain/registration";
import type { Prisma } from "@/generated/prisma/client";
import { createNotifications } from "@/features/notifications/create";
import { announcementNotice } from "@/features/notifications/templates";
import { requireAdmin } from "@/features/students/authorization";
import { StudentError } from "@/features/students/errors";
import { fieldErrorsOf } from "@/lib/action-errors";
import { escapeLike } from "@/lib/like";
import { prisma } from "@/server/db";
import {
  announcementSchema,
  audienceFilter,
  scheduleSchema,
  uniqueAudiences,
  type AnnouncementInput,
  type AudienceChoice,
} from "./schemas";

// Announcements: write, schedule, publish, edit after publishing, archive. ADMIN only; each function re-checks the actor
// in the database first. Every state change runs in one transaction under a lock on the announcement, so a double click,
// two administrators, or the scheduler and an administrator at the same moment can never publish or notify twice.
//
// Recipients are decided ONCE, when the announcement is published: every student who matches ANY of its audiences, each
// counted once. They are kept (announcement_recipient), and a later edit notifies exactly those students, whatever their
// department is by then. After publishing, the audience is fixed.

export interface AnnouncementOptions {
  clock?: Clock;
}

const LONG_TRANSACTION = { maxWait: 10_000, timeout: 60_000 } as const;

export type AnnouncementStatusName = "DRAFT" | "SCHEDULED" | "PUBLISHED" | "ARCHIVED";

export interface AnnouncementDto {
  id: string;
  title: string;
  content: string;
  priority: "HIGH" | "MEDIUM" | "LOW";
  status: AnnouncementStatusName;
  publishAt: string | null;
  publishedAt: string | null;
  expiresAt: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  revisionCount: number;
  createdBy: { id: string; name: string };
  publishedBy: { id: string; name: string } | null;
  audiences: { kind: AudienceChoice["kind"]; departmentId: string | null; departmentName: string | null }[];
  /** Students it was sent to (once published). */
  recipientCount: number;
}

export interface RevisionDto {
  revision: number;
  at: string;
  admin: { id: string; name: string };
  before: Record<string, unknown>;
  after: Record<string, unknown>;
}

export interface AnnouncementDetailDto extends AnnouncementDto {
  revisions: RevisionDto[];
}

const select = {
  id: true,
  title: true,
  content: true,
  priority: true,
  status: true,
  publishAt: true,
  publishedAt: true,
  expiresAt: true,
  archivedAt: true,
  createdAt: true,
  updatedAt: true,
  revisionCount: true,
  createdBy: { select: { id: true, name: true } },
  publishedBy: { select: { id: true, name: true } },
  audiences: { select: { kind: true, departmentId: true, department: { select: { name: true } } }, orderBy: [{ kind: "asc" }, { departmentId: "asc" }] },
  _count: { select: { recipients: true } },
} as const satisfies Prisma.AnnouncementSelect;

type Row = Prisma.AnnouncementGetPayload<{ select: typeof select }>;

const iso = (d: Date | null) => (d ? d.toISOString() : null);

function toDto(row: Row): AnnouncementDto {
  return {
    id: row.id,
    title: row.title,
    content: row.content,
    priority: row.priority,
    status: row.status,
    publishAt: iso(row.publishAt),
    publishedAt: iso(row.publishedAt),
    expiresAt: iso(row.expiresAt),
    archivedAt: iso(row.archivedAt),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    revisionCount: row.revisionCount,
    createdBy: row.createdBy,
    publishedBy: row.publishedBy,
    audiences: row.audiences.map((a) => ({ kind: a.kind, departmentId: a.departmentId, departmentName: a.department?.name ?? null })),
    recipientCount: row._count.recipients,
  };
}

function parseInput(raw: unknown): AnnouncementInput {
  const parsed = announcementSchema.safeParse(raw);
  if (!parsed.success) throw new StudentError("VALIDATION", { fieldErrors: fieldErrorsOf(parsed.error.issues) });
  return { ...parsed.data, audiences: uniqueAudiences(parsed.data.audiences) };
}

/** Locks the announcement row for the rest of the transaction and returns its status. */
async function lock(tx: Prisma.TransactionClient, id: string): Promise<AnnouncementStatusName> {
  const rows = await tx.$queryRaw<{ status: AnnouncementStatusName }[]>`SELECT "status"::text AS status FROM "announcement" WHERE "id" = ${id} FOR UPDATE`;
  const row = rows[0];
  if (!row) throw new StudentError("NOT_FOUND");
  return row.status;
}

/** Every department an audience names must exist. */
async function assertDepartmentsExist(tx: Prisma.TransactionClient, audiences: readonly AudienceChoice[]): Promise<void> {
  const ids = [...new Set(audiences.filter((a) => a.kind === "DEPARTMENT" && a.departmentId).map((a) => a.departmentId as string))];
  if (ids.length === 0) return;
  const found = await tx.department.count({ where: { id: { in: ids } } });
  if (found !== ids.length) throw new StudentError("VALIDATION", { fieldErrors: { audiences: "invalidChoice" } });
}

/**
 * The students an announcement reaches: everyone who matches ANY audience, each one once (it is one database query
 * over students, so a student in two audiences, say BBU and a department, appears once).
 */
export async function resolveRecipientIds(tx: Prisma.TransactionClient, audiences: readonly AudienceChoice[]): Promise<string[]> {
  const filter = audienceFilter(audiences);
  let where: Prisma.UserWhereInput;
  if (filter.all) {
    where = { role: "STUDENT" };
  } else {
    const any: Prisma.UserWhereInput[] = [];
    if (filter.bbu) any.push({ studentType: "BBU" });
    if (filter.external) any.push({ studentType: "EXTERNAL" });
    if (filter.departmentIds.length > 0) any.push({ departmentId: { in: filter.departmentIds } });
    if (any.length === 0) return [];
    where = { role: "STUDENT", OR: any };
  }
  const rows = await tx.user.findMany({ where, select: { id: true }, orderBy: { id: "asc" } });
  return rows.map((r) => r.id);
}

// --- Reading --------------------------------------------------------------------------------------------------

export interface AnnouncementListQuery {
  q?: string;
  status?: AnnouncementStatusName | null;
  page?: number;
  pageSize?: number;
}

export interface AnnouncementListResult {
  rows: AnnouncementDto[];
  total: number;
  page: number;
  pageCount: number;
  pageSize: number;
}

/** Announcements, newest first, optionally by status and title search. */
export async function listAnnouncements(actorId: string, query: AnnouncementListQuery = {}): Promise<AnnouncementListResult> {
  await requireAdmin(actorId);
  const pageSize = Math.min(Math.max(query.pageSize ?? 10, 1), 50);
  const text = escapeLike((query.q ?? "").trim());
  const where: Prisma.AnnouncementWhereInput = {
    ...(query.status ? { status: query.status } : {}),
    ...(text ? { OR: [{ title: { contains: text, mode: "insensitive" } }, { content: { contains: text, mode: "insensitive" } }] } : {}),
  };
  const total = await prisma.announcement.count({ where });
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(Math.max(query.page ?? 1, 1), pageCount);
  const rows = await prisma.announcement.findMany({ where, select, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * pageSize, take: pageSize });
  return { rows: rows.map(toDto), total, page, pageCount, pageSize };
}

export async function getAnnouncement(actorId: string, id: string): Promise<AnnouncementDetailDto | null> {
  await requireAdmin(actorId);
  const row = await prisma.announcement.findUnique({ where: { id }, select });
  if (!row) return null;
  const revisions = await prisma.announcementRevision.findMany({
    where: { announcementId: id },
    orderBy: { revision: "desc" },
    select: { revision: true, createdAt: true, before: true, after: true, admin: { select: { id: true, name: true } } },
  });
  return {
    ...toDto(row),
    revisions: revisions.map((r) => ({
      revision: r.revision,
      at: r.createdAt.toISOString(),
      admin: r.admin,
      before: (r.before ?? {}) as Record<string, unknown>,
      after: (r.after ?? {}) as Record<string, unknown>,
    })),
  };
}

export interface PublishPreview {
  title: string;
  content: string;
  priority: "HIGH" | "MEDIUM" | "LOW";
  audiences: AnnouncementDto["audiences"];
  /** ISO text of when it will go out: now, or the scheduled time. */
  publishTime: string;
  /** How many students it would reach right now. */
  recipientCount: number;
  ready: boolean;
}

/** What the publish confirmation shows: the text, who gets it, how many, its priority and when it goes out. */
export async function previewPublish(actorId: string, id: string, options: AnnouncementOptions = {}): Promise<PublishPreview> {
  await requireAdmin(actorId);
  const now = (options.clock ?? systemClock)();
  const row = await prisma.announcement.findUnique({ where: { id }, select });
  if (!row) throw new StudentError("NOT_FOUND");
  const dto = toDto(row);
  const recipientCount = row.status === "PUBLISHED" ? row._count.recipients : (await prisma.$transaction((tx) => resolveRecipientIds(tx, dto.audiences))).length;
  return {
    title: dto.title,
    content: dto.content,
    priority: dto.priority,
    audiences: dto.audiences,
    publishTime: (row.status === "SCHEDULED" && row.publishAt ? row.publishAt : now).toISOString(),
    recipientCount,
    ready: dto.audiences.length > 0 && dto.title.trim() !== "" && dto.content.trim() !== "",
  };
}

// --- Writing --------------------------------------------------------------------------------------------------

/** Creates a DRAFT. Nothing is sent. */
export async function createAnnouncement(actorId: string, rawInput: unknown, options: AnnouncementOptions = {}): Promise<AnnouncementDetailDto> {
  await requireAdmin(actorId);
  const input = parseInput(rawInput);
  const now = (options.clock ?? systemClock)();
  if (input.expiresAt && input.expiresAt.getTime() <= now.getTime()) throw new StudentError("VALIDATION", { fieldErrors: { expiresAt: "mustBeFuture" } });
  const id = await prisma.$transaction(async (tx) => {
    await assertDepartmentsExist(tx, input.audiences);
    const created = await tx.announcement.create({
      data: {
        title: input.title,
        content: input.content,
        priority: input.priority,
        expiresAt: input.expiresAt,
        createdById: actorId,
        audiences: { create: input.audiences.map((a) => ({ kind: a.kind, departmentId: a.departmentId })) },
      },
      select: { id: true },
    });
    return created.id;
  });
  return (await getAnnouncement(actorId, id))!;
}

const snapshotOf = (a: { title: string; content: string; priority: string; expiresAt: Date | null }): Prisma.InputJsonObject => ({
  title: a.title,
  content: a.content,
  priority: a.priority,
  expiresAt: a.expiresAt ? a.expiresAt.toISOString() : null,
});

/**
 * Edits an announcement.
 *  - DRAFT or SCHEDULED: any field, including the audience. Nothing was sent yet, so there is nothing to record.
 *  - PUBLISHED: the title, text, priority and expiry only. The change is kept as a numbered revision (who, when, before,
 *    after) and exactly the students it was sent to get an in-app "updated" notice. No email is sent.
 *  - ARCHIVED: never.
 */
export async function updateAnnouncement(actorId: string, id: string, rawInput: unknown, options: AnnouncementOptions = {}): Promise<AnnouncementDetailDto> {
  await requireAdmin(actorId);
  const input = parseInput(rawInput);
  const now = (options.clock ?? systemClock)();

  await prisma.$transaction(async (tx) => {
    const status = await lock(tx, id);
    if (status === "ARCHIVED") throw new StudentError("ANNOUNCEMENT_LOCKED");
    const current = await tx.announcement.findUniqueOrThrow({ where: { id }, select: { title: true, content: true, priority: true, expiresAt: true, publishAt: true, audiences: { select: { kind: true, departmentId: true } } } });

    // A new or changed expiry must be in the future (an unchanged one that has since passed is left alone: the scheduler archives it).
    const expiryChanged = input.expiresAt?.getTime() !== current.expiresAt?.getTime();
    if (input.expiresAt && expiryChanged && input.expiresAt.getTime() <= now.getTime()) throw new StudentError("VALIDATION", { fieldErrors: { expiresAt: "mustBeFuture" } });
    if (status === "SCHEDULED" && input.expiresAt && current.publishAt && input.expiresAt.getTime() <= current.publishAt.getTime()) {
      throw new StudentError("VALIDATION", { fieldErrors: { expiresAt: "mustBeAfterPublish" } });
    }

    if (status === "PUBLISHED") {
      // The audience is fixed once published: a change to it is refused, never silently ignored.
      const same = (a: AudienceChoice[], b: AudienceChoice[]) => {
        const key = (x: AudienceChoice) => `${x.kind}:${x.departmentId ?? ""}`;
        return a.length === b.length && new Set(a.map(key)).size === new Set([...a, ...b].map(key)).size;
      };
      if (!same(current.audiences, input.audiences)) throw new StudentError("ANNOUNCEMENT_LOCKED", { fieldErrors: { audiences: "locked" } });

      const before = snapshotOf(current);
      const after = snapshotOf({ ...input });
      if (JSON.stringify(before) === JSON.stringify(after)) return; // nothing changed: no revision, no notice

      const revision = (await tx.announcement.findUniqueOrThrow({ where: { id }, select: { revisionCount: true } })).revisionCount + 1;
      await tx.announcementRevision.create({ data: { announcementId: id, revision, adminId: actorId, before, after, createdAt: now } });
      await tx.announcement.update({
        where: { id },
        data: { title: input.title, content: input.content, priority: input.priority, expiresAt: input.expiresAt, revisionCount: revision, updatedAt: now },
      });
      // Exactly the students it was sent to, once per revision. In-app only.
      const recipients = await tx.announcementRecipient.findMany({ where: { announcementId: id }, select: { studentId: true } });
      const content = announcementNotice({ title: input.title, content: input.content, priority: input.priority, updated: true });
      await createNotifications(
        tx,
        recipients.map((r) => ({
          studentId: r.studentId,
          content,
          relatedKind: "announcement",
          relatedId: id,
          announcementId: id,
          snapshot: { revision, title: input.title },
          dedupeKey: `announcement-update:${id}:${revision}`,
          createdAt: now,
        })),
      );
      return;
    }

    // DRAFT or SCHEDULED
    await assertDepartmentsExist(tx, input.audiences);
    if (status === "SCHEDULED" && input.audiences.length === 0) throw new StudentError("ANNOUNCEMENT_NOT_READY", { fieldErrors: { audiences: "required" } });
    await tx.announcement.update({
      where: { id },
      data: { title: input.title, content: input.content, priority: input.priority, expiresAt: input.expiresAt, updatedAt: now },
    });
    await tx.announcementAudience.deleteMany({ where: { announcementId: id } });
    if (input.audiences.length > 0) {
      await tx.announcementAudience.createMany({ data: input.audiences.map((a) => ({ announcementId: id, kind: a.kind, departmentId: a.departmentId })) });
    }
  }, LONG_TRANSACTION);
  return (await getAnnouncement(actorId, id))!;
}

/** Checks an announcement can go out and returns what is needed, or says exactly what is missing. */
async function assertReady(tx: Prisma.TransactionClient, id: string, now: Date) {
  const row = await tx.announcement.findUniqueOrThrow({
    where: { id },
    select: { title: true, content: true, priority: true, expiresAt: true, createdById: true, publishedById: true, audiences: { select: { kind: true, departmentId: true } } },
  });
  if (!row.title.trim() || !row.content.trim()) throw new StudentError("ANNOUNCEMENT_NOT_READY");
  if (row.audiences.length === 0) throw new StudentError("ANNOUNCEMENT_NOT_READY", { fieldErrors: { audiences: "required" } });
  if (row.expiresAt && row.expiresAt.getTime() <= now.getTime()) throw new StudentError("ANNOUNCEMENT_NOT_READY", { fieldErrors: { expiresAt: "mustBeFuture" } });
  return row;
}

/**
 * Publishes inside a transaction that already holds the announcement's lock. Decides the recipients (each student once),
 * keeps them, gives each an in-app notice (a second notice for the same announcement is impossible: the database refuses
 * it), and marks the announcement published. Returns how many students were notified.
 */
export async function publishLocked(tx: Prisma.TransactionClient, id: string, publisherId: string, now: Date): Promise<number> {
  const row = await assertReady(tx, id, now);
  const recipientIds = await resolveRecipientIds(tx, row.audiences);
  if (recipientIds.length > 0) {
    await tx.announcementRecipient.createMany({ data: recipientIds.map((studentId) => ({ announcementId: id, studentId })), skipDuplicates: true });
    const content = announcementNotice({ title: row.title, content: row.content, priority: row.priority, updated: false });
    await createNotifications(
      tx,
      recipientIds.map((studentId) => ({
        studentId,
        content,
        relatedKind: "announcement",
        relatedId: id,
        announcementId: id,
        snapshot: { title: row.title },
        dedupeKey: `announcement:${id}`,
        createdAt: now,
      })),
    );
  }
  await tx.announcement.update({ where: { id }, data: { status: "PUBLISHED", publishedAt: now, publishedById: publisherId, updatedAt: now } });
  return recipientIds.length;
}

/** Publishes now. Only a DRAFT or a SCHEDULED announcement can be published, and only once. */
export async function publishAnnouncement(actorId: string, id: string, options: AnnouncementOptions = {}): Promise<{ recipients: number }> {
  await requireAdmin(actorId);
  const now = (options.clock ?? systemClock)();
  const recipients = await prisma.$transaction(async (tx) => {
    const status = await lock(tx, id);
    if (status !== "DRAFT" && status !== "SCHEDULED") throw new StudentError("ANNOUNCEMENT_LOCKED");
    return publishLocked(tx, id, actorId, now);
  }, LONG_TRANSACTION);
  return { recipients };
}

/** Schedules a DRAFT (or moves the time of a SCHEDULED one) to a future moment. The scheduler publishes it then. */
export async function scheduleAnnouncement(actorId: string, id: string, rawInput: unknown, options: AnnouncementOptions = {}): Promise<AnnouncementDetailDto> {
  await requireAdmin(actorId);
  const parsed = scheduleSchema.safeParse(rawInput);
  if (!parsed.success) throw new StudentError("VALIDATION", { fieldErrors: fieldErrorsOf(parsed.error.issues) });
  const { publishAt } = parsed.data;
  const now = (options.clock ?? systemClock)();
  if (publishAt.getTime() <= now.getTime()) throw new StudentError("VALIDATION", { fieldErrors: { publishAt: "mustBeFuture" } });

  await prisma.$transaction(async (tx) => {
    const status = await lock(tx, id);
    if (status !== "DRAFT" && status !== "SCHEDULED") throw new StudentError("ANNOUNCEMENT_LOCKED");
    const row = await assertReady(tx, id, now);
    if (row.expiresAt && row.expiresAt.getTime() <= publishAt.getTime()) throw new StudentError("VALIDATION", { fieldErrors: { expiresAt: "mustBeAfterPublish" } });
    await tx.announcement.update({ where: { id }, data: { status: "SCHEDULED", publishAt, publishedById: actorId, updatedAt: now } });
  });
  return (await getAnnouncement(actorId, id))!;
}

/** Takes a SCHEDULED announcement back to a DRAFT. */
export async function unscheduleAnnouncement(actorId: string, id: string, options: AnnouncementOptions = {}): Promise<void> {
  await requireAdmin(actorId);
  const now = (options.clock ?? systemClock)();
  await prisma.$transaction(async (tx) => {
    const status = await lock(tx, id);
    if (status !== "SCHEDULED") throw new StudentError("ANNOUNCEMENT_LOCKED");
    await tx.announcement.update({ where: { id }, data: { status: "DRAFT", publishAt: null, publishedById: null, updatedAt: now } });
  });
}

/** Archives an announcement (final). Students who already got it keep their notices. */
export async function archiveAnnouncement(actorId: string, id: string, options: AnnouncementOptions = {}): Promise<void> {
  await requireAdmin(actorId);
  const now = (options.clock ?? systemClock)();
  await prisma.$transaction(async (tx) => {
    const status = await lock(tx, id);
    if (status === "ARCHIVED") throw new StudentError("ANNOUNCEMENT_LOCKED");
    await tx.announcement.update({ where: { id }, data: { status: "ARCHIVED", archivedAt: now, updatedAt: now } });
  });
}
