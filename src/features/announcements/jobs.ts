import "server-only";
import { systemClock, type Clock } from "@/domain/registration";
import { purgeOldNotifications } from "@/features/notifications/center";
import { processDueEmails, type DeliveryOptions } from "@/features/students/email-delivery";
import { StudentError } from "@/features/students/errors";
import { prisma } from "@/server/db";
import { publishLocked } from "./announcements";

// The work a scheduler does about once a minute: publish announcements that are due, archive the ones that expired, retry
// emails that are due, and remove notifications older than 90 days. Every step is safe to run twice, or at the same moment
// as an administrator or another scheduler: each one takes a lock or an atomic claim first.

export interface JobOptions {
  clock?: Clock;
}

const LONG_TRANSACTION = { maxWait: 10_000, timeout: 60_000 } as const;

/** Publishes every SCHEDULED announcement whose time has come. An announcement that already expired is archived instead. */
export async function publishDueAnnouncements(options: JobOptions = {}): Promise<{ published: number; archived: number; notified: number }> {
  const clock = options.clock ?? systemClock;
  const due = await prisma.announcement.findMany({
    where: { status: "SCHEDULED", publishAt: { lte: clock() } },
    select: { id: true, createdById: true, publishedById: true },
    orderBy: { publishAt: "asc" },
    take: 50,
  });
  let published = 0;
  let archived = 0;
  let notified = 0;
  for (const item of due) {
    try {
      const count = await prisma.$transaction(async (tx) => {
        const rows = await tx.$queryRaw<{ status: string }[]>`SELECT "status"::text AS status FROM "announcement" WHERE "id" = ${item.id} FOR UPDATE`;
        if (rows[0]?.status !== "SCHEDULED") return null; // an administrator got there first
        return publishLocked(tx, item.id, item.publishedById ?? item.createdById, clock());
      }, LONG_TRANSACTION);
      if (count !== null) {
        published += 1;
        notified += count;
      }
    } catch (error) {
      if (!(error instanceof StudentError) || error.code !== "ANNOUNCEMENT_NOT_READY") throw error;
      // It can no longer go out (it expired before its time, or lost its audience): archive it rather than retry forever.
      const now = clock();
      const result = await prisma.announcement.updateMany({ where: { id: item.id, status: "SCHEDULED" }, data: { status: "ARCHIVED", archivedAt: now, updatedAt: now } });
      archived += result.count;
    }
  }
  return { published, archived, notified };
}

/** Archives every PUBLISHED announcement whose expiry has passed. Students keep the notices they already have. */
export async function expireAnnouncements(options: JobOptions = {}): Promise<number> {
  const now = (options.clock ?? systemClock)();
  const result = await prisma.announcement.updateMany({
    where: { status: "PUBLISHED", expiresAt: { lte: now } },
    data: { status: "ARCHIVED", archivedAt: now, updatedAt: now },
  });
  return result.count;
}

export interface JobSummary {
  announcementsPublished: number;
  announcementsArchived: number;
  studentsNotified: number;
  announcementsExpired: number;
  emailsAttempted: number;
  emailsSent: number;
  notificationsRemoved: number;
}

/** Everything the scheduler does, in order. */
export async function runDueJobs(options: JobOptions & { email?: DeliveryOptions } = {}): Promise<JobSummary> {
  const publishing = await publishDueAnnouncements(options);
  const announcementsExpired = await expireAnnouncements(options);
  const emails = await processDueEmails({ ...(options.email ?? {}), ...(options.clock ? { clock: options.clock } : {}) });
  const notificationsRemoved = await purgeOldNotifications(options);
  return {
    announcementsPublished: publishing.published,
    announcementsArchived: publishing.archived,
    studentsNotified: publishing.notified,
    announcementsExpired,
    emailsAttempted: emails.attempted,
    emailsSent: emails.sent,
    notificationsRemoved,
  };
}
