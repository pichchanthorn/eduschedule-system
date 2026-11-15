import "server-only";
import { systemClock, type Clock } from "@/domain/registration";
import type { Prisma } from "@/generated/prisma/client";
import { StudentError } from "@/features/students/errors";
import { escapeLike } from "@/lib/like";
import { prisma } from "@/server/db";
import { NOTIFICATION_PAGE_SIZE, retentionCutoff, type NotificationCategoryName, type NotificationPriorityName, type NotificationQuery } from "./query";

// The student's Notification Center. A student sees only their own notifications, from the last 90 days. They are
// mandatory (never turned off), in-app only, and the student can never delete one: the only things a student can do
// are mark as read and read. Opening a notification does NOT mark it as read; that is always a separate, deliberate step.

export interface NotificationOptions {
  clock?: Clock;
}

/** A student who may use the center: signed in as a STUDENT, not suspended, no temporary password pending. */
async function assertSelf(studentId: string): Promise<void> {
  const user = await prisma.user.findUnique({ where: { id: studentId }, select: { role: true, accountStatus: true, mustChangePassword: true } });
  if (!user || user.role !== "STUDENT" || user.mustChangePassword) throw new StudentError("FORBIDDEN");
  if (user.accountStatus === "SUSPENDED") throw new StudentError("ACCOUNT_SUSPENDED");
}

export interface NotificationDto {
  id: string;
  type: string;
  category: NotificationCategoryName;
  priority: NotificationPriorityName;
  titleEn: string;
  titleKm: string;
  messageEn: string;
  messageKm: string;
  /** ISO text. */
  createdAt: string;
  /** ISO text, or null while unread. */
  readAt: string | null;
}

export interface NotificationListResult {
  rows: NotificationDto[];
  total: number;
  unread: number;
  page: number;
  pageCount: number;
  pageSize: number;
}

const select = {
  id: true,
  type: true,
  category: true,
  priority: true,
  titleEn: true,
  titleKm: true,
  messageEn: true,
  messageKm: true,
  createdAt: true,
  readAt: true,
} as const;

type Row = Prisma.NotificationGetPayload<{ select: typeof select }>;

const toDto = (row: Row): NotificationDto => ({
  id: row.id,
  type: row.type,
  category: row.category,
  priority: row.priority,
  titleEn: row.titleEn,
  titleKm: row.titleKm,
  messageEn: row.messageEn,
  messageKm: row.messageKm,
  createdAt: row.createdAt.toISOString(),
  readAt: row.readAt ? row.readAt.toISOString() : null,
});

/** Only the student's own, and only the last 90 days. The same rule everywhere, so no screen can show more. */
const visible = (studentId: string, now: Date): Prisma.NotificationWhereInput => ({ studentId, createdAt: { gte: retentionCutoff(now) } });

/**
 * The student's notifications: High, then Medium, then Low priority, and the newest first inside each. Search matches
 * the title and the message in either language. Ten per page; a page past the end shows the last page.
 */
export async function listMyNotifications(studentId: string, query: NotificationQuery, options: NotificationOptions = {}): Promise<NotificationListResult> {
  await assertSelf(studentId);
  const now = (options.clock ?? systemClock)();
  const text = escapeLike(query.q.trim());
  const where: Prisma.NotificationWhereInput = {
    ...visible(studentId, now),
    ...(query.category ? { category: query.category } : {}),
    ...(query.priority ? { priority: query.priority } : {}),
    ...(text
      ? {
          OR: [
            { titleEn: { contains: text, mode: "insensitive" } },
            { titleKm: { contains: text, mode: "insensitive" } },
            { messageEn: { contains: text, mode: "insensitive" } },
            { messageKm: { contains: text, mode: "insensitive" } },
          ],
        }
      : {}),
  };
  const [total, unread] = await Promise.all([
    prisma.notification.count({ where }),
    prisma.notification.count({ where: { ...visible(studentId, now), readAt: null } }),
  ]);
  const pageCount = Math.max(1, Math.ceil(total / NOTIFICATION_PAGE_SIZE));
  const page = Math.min(query.page, pageCount);
  const rows = await prisma.notification.findMany({
    where,
    // Priority is an enum declared HIGH, MEDIUM, LOW, so ascending is High first.
    orderBy: [{ priority: "asc" }, { createdAt: "desc" }, { id: "desc" }],
    skip: (page - 1) * NOTIFICATION_PAGE_SIZE,
    take: NOTIFICATION_PAGE_SIZE,
    select,
  });
  return { rows: rows.map(toDto), total, unread, page, pageCount, pageSize: NOTIFICATION_PAGE_SIZE };
}

/** The number on the bell: unread notifications in the last 90 days. */
export async function countMyUnread(studentId: string, options: NotificationOptions = {}): Promise<number> {
  await assertSelf(studentId);
  const now = (options.clock ?? systemClock)();
  return prisma.notification.count({ where: { ...visible(studentId, now), readAt: null } });
}

export interface NotificationDetailDto extends NotificationDto {
  /** What the notification was about, as it was when it was sent (so it still reads correctly after changes). */
  snapshot: unknown;
  /**
   * Where "open" can go. Null when what the notification is about is gone or changed, in which case the screen shows the
   * snapshot instead. Opening never marks anything as read.
   */
  link: { kind: "registrations" | "account" | "section"; sectionId?: string } | null;
}

/** One of the student's own notifications, or null (also for someone else's, so nothing about it is revealed). */
export async function getMyNotification(studentId: string, id: string, options: NotificationOptions = {}): Promise<NotificationDetailDto | null> {
  await assertSelf(studentId);
  const now = (options.clock ?? systemClock)();
  const row = await prisma.notification.findFirst({
    where: { id, ...visible(studentId, now) },
    select: { ...select, relatedKind: true, relatedId: true, snapshot: true },
  });
  if (!row) return null;

  let link: NotificationDetailDto["link"] = null;
  if (row.relatedKind === "registration" && row.relatedId) {
    const registration = await prisma.registration.findFirst({
      where: { id: row.relatedId, studentId },
      select: { status: true, section: { select: { id: true, status: true } } },
    });
    // The registration list always shows the registration (active or cancelled). A section page exists only while it is published.
    if (registration) link = { kind: "registrations" };
    if (registration && row.type === "SECTION_CHANGED" && registration.section.status === "PUBLISHED") {
      link = { kind: "section", sectionId: registration.section.id };
    }
  } else if (row.category === "ACCOUNT") {
    link = { kind: "account" };
  }
  return { ...toDto(row), snapshot: row.snapshot ?? null, link };
}

/** Marks one of the student's own notifications as read. Already read stays as it was. Returns false when it is not theirs. */
export async function markMyNotificationRead(studentId: string, id: string, options: NotificationOptions = {}): Promise<boolean> {
  await assertSelf(studentId);
  const now = (options.clock ?? systemClock)();
  const exists = await prisma.notification.findFirst({ where: { id, ...visible(studentId, now) }, select: { id: true } });
  if (!exists) return false;
  await prisma.notification.updateMany({ where: { id, studentId, readAt: null }, data: { readAt: now } });
  return true;
}

/** Marks every unread notification of the student as read. Returns how many were marked. */
export async function markAllMyNotificationsRead(studentId: string, options: NotificationOptions = {}): Promise<number> {
  await assertSelf(studentId);
  const now = (options.clock ?? systemClock)();
  const result = await prisma.notification.updateMany({ where: { ...visible(studentId, now), readAt: null }, data: { readAt: now } });
  return result.count;
}

/**
 * Removes notifications older than 90 days (the scheduler calls this). It touches ONLY the notification table: never a
 * registration, an activity record, an email record or an announcement. Returns how many were removed.
 */
export async function purgeOldNotifications(options: NotificationOptions = {}): Promise<number> {
  const now = (options.clock ?? systemClock)();
  const result = await prisma.notification.deleteMany({ where: { createdAt: { lt: retentionCutoff(now) } } });
  return result.count;
}
