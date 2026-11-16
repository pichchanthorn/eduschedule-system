import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { NoticeContent } from "./templates";

export interface NotificationItem {
  studentId: string;
  content: NoticeContent;
  relatedKind?: string | undefined;
  relatedId?: string | undefined;
  snapshot?: Prisma.InputJsonObject | undefined;
  announcementId?: string | undefined;
  /** One notification per student for the same event: a second one with the same key is ignored. */
  dedupeKey?: string | undefined;
  createdAt?: Date | undefined;
}

/**
 * Creates in-app notifications with the `tx` of the transaction that makes the change they report, so a change and
 * its notification are saved together or not at all. Items with a dedupe key that a student already has are skipped
 * (never duplicated). Returns how many were really created.
 */
export async function createNotifications(tx: Prisma.TransactionClient, items: readonly NotificationItem[]): Promise<number> {
  if (items.length === 0) return 0;
  const result = await tx.notification.createMany({
    skipDuplicates: true,
    data: items.map((i) => ({
      studentId: i.studentId,
      type: i.content.type,
      category: i.content.category,
      priority: i.content.priority,
      titleEn: i.content.titleEn,
      titleKm: i.content.titleKm,
      messageEn: i.content.messageEn,
      messageKm: i.content.messageKm,
      relatedKind: i.relatedKind ?? null,
      relatedId: i.relatedId ?? null,
      ...(i.snapshot ? { snapshot: i.snapshot } : {}),
      announcementId: i.announcementId ?? null,
      dedupeKey: i.dedupeKey ?? null,
      ...(i.createdAt ? { createdAt: i.createdAt } : {}),
    })),
  });
  return result.count;
}
