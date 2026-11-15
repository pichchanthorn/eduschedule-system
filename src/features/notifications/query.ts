// Reading the Notification Center's search and filters from a page address. Pure (no database, no framework).

export const NOTIFICATION_CATEGORIES = ["ACCOUNT", "REGISTRATION", "SECTION", "SYSTEM"] as const;
export const NOTIFICATION_PRIORITIES = ["HIGH", "MEDIUM", "LOW"] as const;
export type NotificationCategoryName = (typeof NOTIFICATION_CATEGORIES)[number];
export type NotificationPriorityName = (typeof NOTIFICATION_PRIORITIES)[number];

/** Notifications older than this are removed (and are not searchable before that). */
export const RETENTION_DAYS = 90;
export const NOTIFICATION_PAGE_SIZE = 10;
export const NOTIFICATION_SEARCH_MAX = 100;

export interface NotificationQuery {
  /** Searches the title and the message (in both languages). */
  q: string;
  category: NotificationCategoryName | null;
  priority: NotificationPriorityName | null;
  page: number;
}

type Raw = Record<string, string | string[] | undefined>;
const first = (value: string | string[] | undefined): string => (Array.isArray(value) ? (value[0] ?? "") : (value ?? "")).trim();

/** Anything unknown or invalid falls back to a safe default: a hand-edited address never causes an error. */
export function parseNotificationQuery(raw: Raw): NotificationQuery {
  const category = first(raw.category);
  const priority = first(raw.priority);
  const page = Number.parseInt(first(raw.page), 10);
  return {
    q: first(raw.q).slice(0, NOTIFICATION_SEARCH_MAX),
    category: (NOTIFICATION_CATEGORIES as readonly string[]).includes(category) ? (category as NotificationCategoryName) : null,
    priority: (NOTIFICATION_PRIORITIES as readonly string[]).includes(priority) ? (priority as NotificationPriorityName) : null,
    page: Number.isInteger(page) && page >= 1 ? Math.min(page, 100_000) : 1,
  };
}

/** The moment before which a notification is too old to be shown (and is removed by the clean-up). */
export function retentionCutoff(now: Date): Date {
  return new Date(now.getTime() - RETENTION_DAYS * 86_400_000);
}
