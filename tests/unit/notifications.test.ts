import { describe, expect, it } from "vitest";
import { parseNotificationQuery, retentionCutoff, RETENTION_DAYS, NOTIFICATION_PAGE_SIZE } from "@/features/notifications/query";
import {
  accountReactivatedNotice,
  accountSuspendedNotice,
  announcementNotice,
  CATEGORY_OF,
  passwordResetNotice,
  registrationCancelledNotice,
  registrationSuccessNotice,
  sectionCancelledNotice,
  sectionChangedNotice,
  type SectionSnapshot,
} from "@/features/notifications/templates";

const KHMER = /[ក-៿]/;
const section: SectionSnapshot = { courseCode: "CS101", courseTitleEn: "Intro to Computing", courseTitleKm: "សេចក្តីផ្តើមកុំព្យូទ័រ", sectionCode: "A", termCode: "2027-S1" };
const other: SectionSnapshot = { ...section, sectionCode: "B" };

describe("parseNotificationQuery", () => {
  it("has safe defaults", () => {
    expect(parseNotificationQuery({})).toEqual({ q: "", category: null, priority: null, page: 1 });
  });

  it("reads valid filters, and ignores anything else", () => {
    expect(parseNotificationQuery({ q: " exam ", category: "SECTION", priority: "HIGH", page: "2" })).toEqual({ q: "exam", category: "SECTION", priority: "HIGH", page: 2 });
    expect(parseNotificationQuery({ category: "ADMIN", priority: "urgent", page: "0" })).toEqual({ q: "", category: null, priority: null, page: 1 });
    expect(parseNotificationQuery({ q: "x".repeat(300) }).q).toHaveLength(100);
    expect(parseNotificationQuery({ category: ["ACCOUNT", "SYSTEM"] }).category).toBe("ACCOUNT");
  });

  it("keeps notifications 90 days, ten to a page", () => {
    expect(RETENTION_DAYS).toBe(90);
    expect(NOTIFICATION_PAGE_SIZE).toBe(10);
    const now = new Date("2027-03-01T00:00:00.000Z");
    expect(retentionCutoff(now).toISOString()).toBe("2026-12-01T00:00:00.000Z");
  });
});

describe("what each notification says", () => {
  const all = [
    registrationSuccessNotice(section),
    registrationCancelledNotice(section, "STUDENT"),
    registrationCancelledNotice(section, "ADMIN"),
    sectionCancelledNotice(section),
    sectionChangedNotice(section, other),
    accountSuspendedNotice(),
    accountReactivatedNotice(),
    passwordResetNotice(),
  ];

  it("is written in both languages, and the Khmer is Khmer", () => {
    for (const notice of all) {
      for (const text of [notice.titleEn, notice.titleKm, notice.messageEn, notice.messageKm]) expect(text.trim()).not.toBe("");
      expect(notice.titleKm).toMatch(KHMER);
      expect(notice.messageKm).toMatch(KHMER);
      expect(notice.titleEn).not.toMatch(KHMER);
    }
  });

  it("uses the priorities of the specification: account and section cancellation are High, the rest Medium", () => {
    expect(accountSuspendedNotice().priority).toBe("HIGH");
    expect(accountReactivatedNotice().priority).toBe("HIGH");
    expect(passwordResetNotice().priority).toBe("HIGH");
    expect(sectionCancelledNotice(section).priority).toBe("HIGH");
    expect(registrationSuccessNotice(section).priority).toBe("MEDIUM");
    expect(sectionChangedNotice(section, other).priority).toBe("MEDIUM");
  });

  it("names the course and section, and says who cancelled", () => {
    expect(registrationSuccessNotice(section).messageEn).toContain("CS101");
    expect(registrationSuccessNotice(section).messageEn).toContain("section A");
    expect(registrationSuccessNotice(section).messageKm).toContain("សេចក្តីផ្តើមកុំព្យូទ័រ");
    expect(registrationCancelledNotice(section, "ADMIN").messageEn).toContain("administrator");
    expect(registrationCancelledNotice(section, "STUDENT").messageEn).not.toContain("administrator");
    const moved = sectionChangedNotice(section, other).messageEn;
    expect(moved.indexOf("section A")).toBeLessThan(moved.indexOf("section B"));
  });

  it("falls back to the English course title when there is no Khmer title", () => {
    expect(registrationSuccessNotice({ ...section, courseTitleKm: null }).messageKm).toContain("Intro to Computing");
  });

  it("never carries a password or a secret", () => {
    for (const notice of all) expect(JSON.stringify(notice)).not.toMatch(/temporary password:|secret|token|hash/i);
  });

  it("an announcement keeps the administrator's own words, and an update says it is one", () => {
    const fresh = announcementNotice({ title: "Holiday", content: "Closed Monday", priority: "LOW", updated: false });
    expect(fresh).toMatchObject({ type: "ANNOUNCEMENT", category: "SYSTEM", priority: "LOW", titleEn: "Holiday", messageEn: "Closed Monday", messageKm: "Closed Monday" });
    const updated = announcementNotice({ title: "Holiday", content: "Closed Tuesday", priority: "LOW", updated: true });
    expect(updated.type).toBe("ANNOUNCEMENT_UPDATED");
    expect(updated.titleEn).toContain("Updated");
    expect(updated.titleKm).toMatch(KHMER);
  });

  it("every type belongs to one category", () => {
    for (const notice of all) expect(CATEGORY_OF[notice.type]).toBe(notice.category);
  });
});
