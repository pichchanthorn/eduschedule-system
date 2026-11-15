import type { NotificationCategory, NotificationPriority, NotificationType } from "@/generated/prisma/client";

// The wording of each system notification, in Khmer and English. Pure functions (no database, no framework), so the
// text is easy to test. Each notification stores both languages, so it reads correctly in either language and keeps
// reading correctly after the section, registration or announcement it was about changes.

export interface NoticeContent {
  type: NotificationType;
  category: NotificationCategory;
  priority: NotificationPriority;
  titleEn: string;
  titleKm: string;
  messageEn: string;
  messageKm: string;
}

/** What a notification was about, kept with it so it can still be shown after the original changes. */
export interface SectionSnapshot {
  courseCode: string;
  courseTitleEn: string;
  courseTitleKm: string | null;
  sectionCode: string;
  termCode: string;
  sectionId?: string;
  registrationId?: string;
}

const titleKmOf = (s: SectionSnapshot) => s.courseTitleKm ?? s.courseTitleEn;
const labelEn = (s: SectionSnapshot) => `${s.courseCode} ${s.courseTitleEn}, section ${s.sectionCode} (${s.termCode})`;
const labelKm = (s: SectionSnapshot) => `${s.courseCode} ${titleKmOf(s)} ថ្នាក់ ${s.sectionCode} (${s.termCode})`;

export function registrationSuccessNotice(s: SectionSnapshot): NoticeContent {
  return {
    type: "REGISTRATION_SUCCESS",
    category: "REGISTRATION",
    priority: "MEDIUM",
    titleEn: "Registration successful",
    titleKm: "ការចុះឈ្មោះជោគជ័យ",
    messageEn: `You are registered for ${labelEn(s)}.`,
    messageKm: `អ្នកបានចុះឈ្មោះក្នុង ${labelKm(s)}។`,
  };
}

export function registrationCancelledNotice(s: SectionSnapshot, by: "STUDENT" | "ADMIN"): NoticeContent {
  return {
    type: "REGISTRATION_CANCELLED",
    category: "REGISTRATION",
    priority: "MEDIUM",
    titleEn: "Registration cancelled",
    titleKm: "ការចុះឈ្មោះត្រូវបានលុបចោល",
    messageEn: `Your registration for ${labelEn(s)} was cancelled${by === "ADMIN" ? " by an administrator" : ""}.`,
    messageKm: `ការចុះឈ្មោះរបស់អ្នកក្នុង ${labelKm(s)} ត្រូវបានលុបចោល${by === "ADMIN" ? "ដោយអ្នកគ្រប់គ្រង" : ""}។`,
  };
}

export function sectionCancelledNotice(s: SectionSnapshot): NoticeContent {
  return {
    type: "SECTION_CANCELLED",
    category: "SECTION",
    priority: "HIGH",
    titleEn: "Section cancelled",
    titleKm: "ថ្នាក់ត្រូវបានលុបចោល",
    messageEn: `The section ${labelEn(s)} was cancelled, and your registration in it was cancelled too.`,
    messageKm: `ថ្នាក់ ${labelKm(s)} ត្រូវបានលុបចោល ហើយការចុះឈ្មោះរបស់អ្នកក្នុងថ្នាក់នោះត្រូវបានលុបចោលដែរ។`,
  };
}

export function sectionChangedNotice(from: SectionSnapshot, to: SectionSnapshot): NoticeContent {
  return {
    type: "SECTION_CHANGED",
    category: "SECTION",
    priority: "MEDIUM",
    titleEn: "Your section was changed by an administrator",
    titleKm: "អ្នកគ្រប់គ្រងបានប្តូរថ្នាក់របស់អ្នក",
    messageEn: `An administrator moved you from ${labelEn(from)} to ${labelEn(to)}.`,
    messageKm: `អ្នកគ្រប់គ្រងបានប្តូរអ្នកពី ${labelKm(from)} ទៅ ${labelKm(to)}។`,
  };
}

export function accountSuspendedNotice(): NoticeContent {
  return {
    type: "ACCOUNT_SUSPENDED",
    category: "ACCOUNT",
    priority: "HIGH",
    titleEn: "Your account was suspended",
    titleKm: "គណនីរបស់អ្នកត្រូវបានផ្អាក",
    messageEn: "Your account was suspended. Please contact the administration if you have questions.",
    messageKm: "គណនីរបស់អ្នកត្រូវបានផ្អាក។ សូមទាក់ទងអ្នកគ្រប់គ្រង ប្រសិនបើអ្នកមានសំណួរ។",
  };
}

export function accountReactivatedNotice(): NoticeContent {
  return {
    type: "ACCOUNT_REACTIVATED",
    category: "ACCOUNT",
    priority: "HIGH",
    titleEn: "Your account was reactivated",
    titleKm: "គណនីរបស់អ្នកត្រូវបានដំណើរការឡើងវិញ",
    messageEn: "Your account is active again. You can use the system as usual.",
    messageKm: "គណនីរបស់អ្នកដំណើរការឡើងវិញហើយ។ អ្នកអាចប្រើប្រាស់ប្រព័ន្ធបានដូចធម្មតា។",
  };
}

export function passwordResetNotice(): NoticeContent {
  return {
    type: "PASSWORD_RESET",
    category: "ACCOUNT",
    priority: "HIGH",
    titleEn: "Your password was reset",
    titleKm: "ពាក្យសម្ងាត់របស់អ្នកត្រូវបានកំណត់ឡើងវិញ",
    messageEn: "An administrator reset your password. You must choose a new password the next time you sign in.",
    messageKm: "អ្នកគ្រប់គ្រងបានកំណត់ពាក្យសម្ងាត់របស់អ្នកឡើងវិញ។ អ្នកត្រូវជ្រើសរើសពាក្យសម្ងាត់ថ្មី នៅពេលចូលគណនីលើកក្រោយ។",
  };
}

/** An announcement (or its update). The text is the administrator's own, shown as written in both languages. */
export function announcementNotice(input: { title: string; content: string; priority: NotificationPriority; updated: boolean }): NoticeContent {
  const { title, content, priority, updated } = input;
  return {
    type: updated ? "ANNOUNCEMENT_UPDATED" : "ANNOUNCEMENT",
    category: "SYSTEM",
    priority,
    titleEn: updated ? `Updated announcement: ${title}` : title,
    titleKm: updated ? `ការប្រកាសត្រូវបានកែប្រែ៖ ${title}` : title,
    messageEn: content,
    messageKm: content,
  };
}

/** The category of each notification type (the Notification Center filters by category). */
export const CATEGORY_OF: Record<NotificationType, NotificationCategory> = {
  ACCOUNT_SUSPENDED: "ACCOUNT",
  ACCOUNT_REACTIVATED: "ACCOUNT",
  PASSWORD_RESET: "ACCOUNT",
  REGISTRATION_SUCCESS: "REGISTRATION",
  REGISTRATION_CANCELLED: "REGISTRATION",
  SECTION_CANCELLED: "SECTION",
  SECTION_CHANGED: "SECTION",
  SYSTEM_NOTICE: "SYSTEM",
  ANNOUNCEMENT: "SYSTEM",
  ANNOUNCEMENT_UPDATED: "SYSTEM",
};
