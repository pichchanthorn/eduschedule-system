import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as centerModule from "@/features/notifications/center";
import {
  countMyUnread,
  getMyNotification,
  listMyNotifications,
  markAllMyNotificationsRead,
  markMyNotificationRead,
  purgeOldNotifications,
} from "@/features/notifications/center";
import { createNotifications } from "@/features/notifications/create";
import { parseNotificationQuery } from "@/features/notifications/query";
import { announcementNotice, registrationSuccessNotice, type NoticeContent } from "@/features/notifications/templates";
import { StudentError } from "@/features/students/errors";
import { prisma } from "@/server/db";
import { createAdminUser, createExternalStudent } from "../support/catalog-fixtures";
import { assertConnectedToTestDatabase } from "../support/db-name";
import { fixedClock, resetRegistrationData } from "../support/registration-fixtures";

// The student's Notification Center against the real eduschedule_test database. "Now" is always passed in.

const NOW = new Date("2027-03-01T03:00:00.000Z");
const ctx = { clock: fixedClock(NOW) };
const daysAgo = (days: number, extraMs = 0) => new Date(NOW.getTime() - days * 86_400_000 + extraMs);
const q = (raw: Record<string, string> = {}) => parseNotificationQuery(raw);

beforeAll(async () => {
  await assertConnectedToTestDatabase(prisma);
});

beforeEach(async () => {
  await resetRegistrationData();
  await createAdminUser("admin-1");
  await createExternalStudent("stu-1");
  await createExternalStudent("stu-2");
  await prisma.user.updateMany({ where: { role: "STUDENT" }, data: { mustChangePassword: false } });
});

async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    return "OK";
  } catch (error) {
    return error instanceof StudentError ? error.code : `THROWN:${error instanceof Error ? error.message : String(error)}`;
  }
}

function notice(over: Partial<NoticeContent> = {}): NoticeContent {
  return { type: "SYSTEM_NOTICE", category: "SYSTEM", priority: "MEDIUM", titleEn: "Title", titleKm: "ចំណងជើង", messageEn: "Message", messageKm: "សារ", ...over };
}
const add = (studentId: string, content: NoticeContent, createdAt: Date, extra: { dedupeKey?: string; relatedKind?: string; relatedId?: string; snapshot?: Record<string, string> } = {}) =>
  prisma.$transaction((tx) => createNotifications(tx, [{ studentId, content, createdAt, ...extra }]));

describe("the list", () => {
  it("shows High first, then Medium, then Low, and the newest first inside each priority", async () => {
    await add("stu-1", notice({ priority: "LOW", titleEn: "low-new" }), daysAgo(1));
    await add("stu-1", notice({ priority: "HIGH", titleEn: "high-old" }), daysAgo(5));
    await add("stu-1", notice({ priority: "MEDIUM", titleEn: "medium" }), daysAgo(2));
    await add("stu-1", notice({ priority: "HIGH", titleEn: "high-new" }), daysAgo(3));
    await add("stu-1", notice({ priority: "LOW", titleEn: "low-old" }), daysAgo(4));
    const { rows } = await listMyNotifications("stu-1", q(), ctx);
    expect(rows.map((r) => r.titleEn)).toEqual(["high-new", "high-old", "medium", "low-new", "low-old"]);
  });

  it("is ten to a page, and a page past the end shows the last page", async () => {
    for (let i = 0; i < 23; i++) await add("stu-1", notice({ titleEn: `n${i}` }), daysAgo(0, -i * 1000));
    const one = await listMyNotifications("stu-1", q(), ctx);
    const three = await listMyNotifications("stu-1", q({ page: "3" }), ctx);
    expect([one.rows.length, one.total, one.pageCount, one.page]).toEqual([10, 23, 3, 1]);
    expect(three.rows).toHaveLength(3);
    const ids = new Set([...one.rows, ...(await listMyNotifications("stu-1", q({ page: "2" }), ctx)).rows, ...three.rows].map((r) => r.id));
    expect(ids.size).toBe(23);
    expect((await listMyNotifications("stu-1", q({ page: "99" }), ctx)).page).toBe(3);
  });

  it("shows a student only their own", async () => {
    await add("stu-1", notice({ titleEn: "mine" }), daysAgo(1));
    await add("stu-2", notice({ titleEn: "theirs" }), daysAgo(1));
    expect((await listMyNotifications("stu-1", q(), ctx)).rows.map((r) => r.titleEn)).toEqual(["mine"]);
    expect((await listMyNotifications("stu-2", q(), ctx)).rows.map((r) => r.titleEn)).toEqual(["theirs"]);
  });

  it("searches the title and the message in either language, ignoring letter case, and treats % as an ordinary character", async () => {
    await add("stu-1", notice({ titleEn: "Exam timetable", titleKm: "កាលវិភាគ", messageEn: "Bring your card", messageKm: "យកប័ណ្ណមក" }), daysAgo(1));
    await add("stu-1", notice({ titleEn: "Fees", titleKm: "ថ្លៃសិក្សា", messageEn: "Pay 100% by Friday", messageKm: "បង់ឲ្យបាន" }), daysAgo(2));
    const titles = async (text: string, extra: Record<string, string> = {}) => (await listMyNotifications("stu-1", q({ q: text, ...extra }), ctx)).rows.map((r) => r.titleEn);
    expect(await titles("EXAM")).toEqual(["Exam timetable"]);
    expect(await titles("card")).toEqual(["Exam timetable"]);
    expect(await titles("កាលវិភាគ")).toEqual(["Exam timetable"]);
    expect(await titles("បង់")).toEqual(["Fees"]);
    expect(await titles("100%")).toEqual(["Fees"]);
    expect(await titles("%")).toEqual(["Fees"]);
    expect(await titles("nothing like this")).toEqual([]);
  });

  it("filters by category and by priority, and the two together", async () => {
    await add("stu-1", notice({ category: "ACCOUNT", priority: "HIGH", titleEn: "a-high" }), daysAgo(1));
    await add("stu-1", notice({ category: "ACCOUNT", priority: "LOW", titleEn: "a-low" }), daysAgo(2));
    await add("stu-1", notice({ category: "SECTION", priority: "HIGH", titleEn: "s-high" }), daysAgo(3));
    const titles = async (raw: Record<string, string>) => (await listMyNotifications("stu-1", q(raw), ctx)).rows.map((r) => r.titleEn);
    expect(await titles({ category: "ACCOUNT" })).toEqual(["a-high", "a-low"]);
    expect(await titles({ priority: "HIGH" })).toEqual(["a-high", "s-high"]);
    expect(await titles({ category: "ACCOUNT", priority: "LOW" })).toEqual(["a-low"]);
    expect(await titles({ category: "SYSTEM" })).toEqual([]);
  });
});

describe("the 90 days", () => {
  it("anything older than 90 days is not shown, searched or counted, even before the clean-up has run", async () => {
    await add("stu-1", notice({ titleEn: "recent", priority: "LOW" }), daysAgo(89));
    await add("stu-1", notice({ titleEn: "old", priority: "HIGH" }), daysAgo(90, -1000));
    const list = await listMyNotifications("stu-1", q(), ctx);
    expect(list.rows.map((r) => r.titleEn)).toEqual(["recent"]);
    expect(list.unread).toBe(1);
    expect(await countMyUnread("stu-1", ctx)).toBe(1);
    expect((await listMyNotifications("stu-1", q({ q: "old" }), ctx)).total).toBe(0);
    const old = await prisma.notification.findFirstOrThrow({ where: { titleEn: "old" } });
    expect(await getMyNotification("stu-1", old.id, ctx)).toBeNull();
  });

  it("the clean-up removes only old notifications, and never a registration, an activity record, an email or an announcement", async () => {
    await add("stu-1", notice({ titleEn: "recent" }), daysAgo(10));
    await add("stu-1", notice({ titleEn: "old-1" }), daysAgo(91));
    await add("stu-2", notice({ titleEn: "old-2" }), daysAgo(400));
    await add("stu-2", notice({ titleEn: "recent-2" }), daysAgo(89));

    // Records that must survive: an activity record (with an email delivery) and an announcement, both older than 90 days.
    const activity = await prisma.studentActivity.create({ data: { studentId: "stu-1", actorId: "admin-1", type: "ACCOUNT_SUSPENDED", reason: "OTHER", createdAt: daysAgo(200) } });
    await prisma.emailDelivery.create({ data: { studentId: "stu-1", activityId: activity.id, toEmail: "stu-1@example.com", payload: {}, createdAt: daysAgo(200) } });
    await prisma.announcement.create({ data: { title: "Old", content: "Old", createdById: "admin-1", createdAt: daysAgo(300) } });
    const before = { activity: await prisma.studentActivity.count(), email: await prisma.emailDelivery.count(), announcement: await prisma.announcement.count(), user: await prisma.user.count() };

    expect(await purgeOldNotifications(ctx)).toBe(2);
    expect((await prisma.notification.findMany({ orderBy: { titleEn: "asc" } })).map((n) => n.titleEn)).toEqual(["recent", "recent-2"]);
    expect({ activity: await prisma.studentActivity.count(), email: await prisma.emailDelivery.count(), announcement: await prisma.announcement.count(), user: await prisma.user.count() }).toEqual(before);
    expect(await purgeOldNotifications(ctx)).toBe(0); // nothing left to remove; safe to run again
  });

  it("removing notifications leaves registration history alone", async () => {
    const course = await prisma.course.create({ data: { code: "C-1", titleEn: "Course", credits: 3 } });
    const term = await prisma.term.create({
      data: { code: "T-1", nameEn: "Term", startDate: new Date("2026-01-10T00:00:00Z"), endDate: new Date("2026-05-10T00:00:00Z"), registrationOpensAt: new Date("2025-12-01T00:00:00Z"), registrationClosesAt: new Date("2026-01-20T00:00:00Z") },
    });
    const sec = await prisma.section.create({ data: { courseId: course.id, termId: term.id, sectionCode: "A", capacity: 5, status: "PUBLISHED", publishedAt: new Date("2025-11-01T00:00:00Z") } });
    const reg = await prisma.registration.create({ data: { studentId: "stu-1", sectionId: sec.id, courseId: course.id, termId: term.id, status: "ACTIVE", source: "STUDENT", registeredById: "stu-1", registeredAt: daysAgo(300) } });
    await add("stu-1", registrationSuccessNotice({ courseCode: "C-1", courseTitleEn: "Course", courseTitleKm: null, sectionCode: "A", termCode: "T-1" }), daysAgo(300), { relatedKind: "registration", relatedId: reg.id });

    expect(await purgeOldNotifications(ctx)).toBe(1);
    expect((await prisma.registration.findUniqueOrThrow({ where: { id: reg.id } })).status).toBe("ACTIVE");
    expect(await prisma.registration.count()).toBe(1);
  });
});

describe("reading and marking as read", () => {
  it("opening a notification does not mark it as read; only Mark as read does, and it keeps the first time", async () => {
    await add("stu-1", notice({ titleEn: "n" }), daysAgo(1));
    const { id } = (await listMyNotifications("stu-1", q(), ctx)).rows[0]!;

    const opened = await getMyNotification("stu-1", id, ctx);
    expect(opened).toMatchObject({ id, readAt: null });
    expect(await countMyUnread("stu-1", ctx)).toBe(1); // still unread after opening

    expect(await markMyNotificationRead("stu-1", id, ctx)).toBe(true);
    expect((await getMyNotification("stu-1", id, ctx))!.readAt).toBe(NOW.toISOString());
    expect(await countMyUnread("stu-1", ctx)).toBe(0);

    // A later second mark keeps the original time.
    await markMyNotificationRead("stu-1", id, { clock: fixedClock(new Date(NOW.getTime() + 60_000)) });
    expect((await getMyNotification("stu-1", id, ctx))!.readAt).toBe(NOW.toISOString());
  });

  it("Mark all as read marks every unread one, only the student's own, and says how many", async () => {
    await add("stu-1", notice(), daysAgo(1));
    await add("stu-1", notice(), daysAgo(2));
    await add("stu-1", notice(), daysAgo(3));
    await add("stu-2", notice(), daysAgo(1));
    const [first] = (await listMyNotifications("stu-1", q(), ctx)).rows;
    await markMyNotificationRead("stu-1", first!.id, ctx);

    expect(await markAllMyNotificationsRead("stu-1", ctx)).toBe(2);
    expect(await countMyUnread("stu-1", ctx)).toBe(0);
    expect(await countMyUnread("stu-2", ctx)).toBe(1); // the other student's is untouched
    expect(await markAllMyNotificationsRead("stu-1", ctx)).toBe(0);
  });

  it("cannot read or mark someone else's notification, and the answer is the same as for one that does not exist", async () => {
    await add("stu-2", notice(), daysAgo(1));
    const theirs = await prisma.notification.findFirstOrThrow({ where: { studentId: "stu-2" } });
    expect(await getMyNotification("stu-1", theirs.id, ctx)).toBeNull();
    expect(await getMyNotification("stu-1", "no-such-id", ctx)).toBeNull();
    expect(await markMyNotificationRead("stu-1", theirs.id, ctx)).toBe(false);
    expect((await prisma.notification.findUniqueOrThrow({ where: { id: theirs.id } })).readAt).toBeNull();
  });

  it("a student has no way to delete a notification", () => {
    const names = Object.keys(centerModule);
    expect(names.filter((name) => /delete|remove|dismiss|clear/i.test(name))).toEqual([]);
    expect(names).toContain("purgeOldNotifications"); // the scheduler's clean-up is the only removal, and it is not student-callable
  });
});

describe("opening one: where it leads, or the snapshot", () => {
  it("a registration notice leads to the registrations page and keeps what it was about", async () => {
    const snapshot = { courseCode: "C-1", sectionCode: "A" };
    const course = await prisma.course.create({ data: { code: "C-1", titleEn: "Course", credits: 3 } });
    const term = await prisma.term.create({
      data: { code: "T-1", nameEn: "Term", startDate: new Date("2027-01-10T00:00:00Z"), endDate: new Date("2027-05-10T00:00:00Z"), registrationOpensAt: new Date("2026-12-01T00:00:00Z"), registrationClosesAt: new Date("2027-01-20T00:00:00Z") },
    });
    const sec = await prisma.section.create({ data: { courseId: course.id, termId: term.id, sectionCode: "A", capacity: 5, status: "PUBLISHED", publishedAt: new Date("2026-11-01T00:00:00Z") } });
    const reg = await prisma.registration.create({ data: { studentId: "stu-1", sectionId: sec.id, courseId: course.id, termId: term.id, status: "ACTIVE", source: "STUDENT", registeredById: "stu-1", registeredAt: daysAgo(1) } });
    await add("stu-1", notice({ type: "REGISTRATION_SUCCESS", category: "REGISTRATION" }), daysAgo(1), { relatedKind: "registration", relatedId: reg.id, snapshot });
    const row = await prisma.notification.findFirstOrThrow({ where: { studentId: "stu-1" } });
    const detail = await getMyNotification("stu-1", row.id, ctx);
    expect(detail?.link).toEqual({ kind: "registrations" });
    expect(detail?.snapshot).toEqual(snapshot);

    // Someone else's registration id in a notification never becomes a link for this student.
    await add("stu-2", notice({ type: "REGISTRATION_SUCCESS", category: "REGISTRATION" }), daysAgo(1), { relatedKind: "registration", relatedId: reg.id });
    const other = await prisma.notification.findFirstOrThrow({ where: { studentId: "stu-2" } });
    expect((await getMyNotification("stu-2", other.id, ctx))?.link).toBeNull();
  });

  it("an account notice leads to the account page; an announcement has no page, so the screen shows what it says", async () => {
    await add("stu-1", notice({ type: "ACCOUNT_REACTIVATED", category: "ACCOUNT" }), daysAgo(1));
    await add("stu-1", announcementNotice({ title: "Holiday", content: "Closed Monday", priority: "LOW", updated: false }), daysAgo(2));
    const rows = await prisma.notification.findMany({ where: { studentId: "stu-1" }, orderBy: { createdAt: "desc" } });
    expect((await getMyNotification("stu-1", rows[0]!.id, ctx))?.link).toEqual({ kind: "account" });
    const announcement = await getMyNotification("stu-1", rows[1]!.id, ctx);
    expect(announcement?.link).toBeNull();
    expect(announcement?.messageEn).toBe("Closed Monday");
  });
});

describe("who may use it", () => {
  it("is for a student who is not suspended and has no temporary password pending", async () => {
    await add("stu-1", notice(), daysAgo(1));
    await prisma.user.update({ where: { id: "stu-1" }, data: { mustChangePassword: true } });
    expect(await codeOf(listMyNotifications("stu-1", q(), ctx))).toBe("FORBIDDEN");
    await prisma.user.update({ where: { id: "stu-1" }, data: { mustChangePassword: false, accountStatus: "SUSPENDED", suspendedAt: NOW, suspensionReason: "OTHER" } });
    expect(await codeOf(listMyNotifications("stu-1", q(), ctx))).toBe("ACCOUNT_SUSPENDED");
    expect(await codeOf(countMyUnread("stu-1", ctx))).toBe("ACCOUNT_SUSPENDED");
    expect(await codeOf(markAllMyNotificationsRead("stu-1", ctx))).toBe("ACCOUNT_SUSPENDED");
    expect(await codeOf(listMyNotifications("admin-1", q(), ctx))).toBe("FORBIDDEN");
    expect(await codeOf(listMyNotifications("ghost", q(), ctx))).toBe("FORBIDDEN");
  });
});

describe("creating notifications", () => {
  it("never creates two for the same event: the same key is ignored the second time", async () => {
    const item = { studentId: "stu-1", content: notice(), dedupeKey: "event-1", createdAt: daysAgo(1) };
    expect(await prisma.$transaction((tx) => createNotifications(tx, [item]))).toBe(1);
    expect(await prisma.$transaction((tx) => createNotifications(tx, [item, { ...item, studentId: "stu-2" }]))).toBe(1); // stu-2 is new
    expect(await prisma.notification.count()).toBe(2);
  });

  it("is saved together with the change it reports: a rolled-back change leaves no notification", async () => {
    await expect(
      prisma.$transaction(async (tx) => {
        await createNotifications(tx, [{ studentId: "stu-1", content: notice() }]);
        throw new Error("abort");
      }),
    ).rejects.toThrow("abort");
    expect(await prisma.notification.count()).toBe(0);
  });
});
