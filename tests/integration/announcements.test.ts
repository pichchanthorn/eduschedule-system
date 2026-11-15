import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  archiveAnnouncement,
  createAnnouncement,
  getAnnouncement,
  listAnnouncements,
  previewPublish,
  publishAnnouncement,
  scheduleAnnouncement,
  unscheduleAnnouncement,
  updateAnnouncement,
} from "@/features/announcements/announcements";
import { expireAnnouncements, publishDueAnnouncements, runDueJobs } from "@/features/announcements/jobs";
import { StudentError } from "@/features/students/errors";
import { prisma } from "@/server/db";
import { assertConnectedToTestDatabase } from "../support/db-name";
import { createAdmin, createStudent, fixedClock, resetRegistrationData } from "../support/registration-fixtures";

// Announcements against the real eduschedule_test database: audiences and recipients, publishing, scheduling, expiry,
// and edits after publishing. "Now" is always passed in, so nothing depends on the real time.

const T0 = new Date("2027-03-01T03:00:00.000Z");
const at = (iso: string) => ({ clock: fixedClock(new Date(iso)) });
const ctx = { clock: fixedClock(T0) };

let cs = "";
let law = "";

beforeAll(async () => {
  await assertConnectedToTestDatabase(prisma);
});

beforeEach(async () => {
  await resetRegistrationData();
  await prisma.$executeRawUnsafe('TRUNCATE TABLE "department" RESTART IDENTITY CASCADE');
  await createAdmin("adm-1");
  await createAdmin("adm-2");
  cs = (await prisma.department.create({ data: { name: "Computer Science" } })).id;
  law = (await prisma.department.create({ data: { name: "Law" } })).id;
  // bbu-cs and bbu-law are BBU students in a department; ext-cs is external in Computer Science; ext-none has none.
  await createStudent("bbu-cs", { bbuVerifiedById: "adm-1" });
  await createStudent("bbu-law", { bbuVerifiedById: "adm-1" });
  await createStudent("ext-cs");
  await createStudent("ext-none");
  await prisma.user.update({ where: { id: "bbu-cs" }, data: { departmentId: cs } });
  await prisma.user.update({ where: { id: "bbu-law" }, data: { departmentId: law } });
  await prisma.user.update({ where: { id: "ext-cs" }, data: { departmentId: cs } });
});

async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    return "OK";
  } catch (error) {
    return error instanceof StudentError ? error.code : `THROWN:${error instanceof Error ? error.message : String(error)}`;
  }
}

const draft = (over: Record<string, unknown> = {}) =>
  createAnnouncement("adm-1", { title: "Holiday", content: "Closed on Monday", priority: "MEDIUM", audiences: [{ kind: "ALL" }], ...over }, ctx);
const noticesFor = (studentId: string) => prisma.notification.findMany({ where: { studentId }, orderBy: { createdAt: "asc" } });
const recipientsOf = async (id: string) => (await prisma.announcementRecipient.findMany({ where: { announcementId: id }, orderBy: { studentId: "asc" } })).map((r) => r.studentId);
const everyone = ["bbu-cs", "bbu-law", "ext-cs", "ext-none"];

describe("writing an announcement", () => {
  it("is saved as a draft, sends nothing, and keeps its audiences, priority and expiry", async () => {
    const a = await draft({ audiences: [{ kind: "BBU" }, { kind: "DEPARTMENT", departmentId: cs }], priority: "HIGH", expiresAt: "2027-06-01T10:00" });
    expect(a).toMatchObject({ status: "DRAFT", title: "Holiday", priority: "HIGH", revisionCount: 0, recipientCount: 0, publishedAt: null, createdBy: { id: "adm-1" } });
    expect(a.expiresAt).toBe("2027-06-01T03:00:00.000Z");
    expect(a.audiences.map((x) => [x.kind, x.departmentName])).toEqual([["BBU", null], ["DEPARTMENT", "Computer Science"]]);
    expect(await prisma.notification.count()).toBe(0);
  });

  it("checks what it is given", async () => {
    expect(await codeOf(draft({ title: "" }))).toBe("VALIDATION");
    expect(await codeOf(draft({ content: "  " }))).toBe("VALIDATION");
    expect(await codeOf(draft({ priority: "URGENT" }))).toBe("VALIDATION");
    expect(await codeOf(draft({ audiences: [{ kind: "DEPARTMENT" }] }))).toBe("VALIDATION");
    expect(await codeOf(draft({ audiences: [{ kind: "DEPARTMENT", departmentId: "no-such-department" }] }))).toBe("VALIDATION");
    expect(await codeOf(draft({ expiresAt: "2027-02-01T10:00" }))).toBe("VALIDATION"); // already past
    expect(await prisma.announcement.count()).toBe(0);
  });

  it("the same audience listed twice is stored once", async () => {
    const a = await draft({ audiences: [{ kind: "BBU" }, { kind: "BBU" }, { kind: "DEPARTMENT", departmentId: cs }, { kind: "DEPARTMENT", departmentId: cs }] });
    expect(a.audiences).toHaveLength(2);
  });

  it("is for administrators only", async () => {
    const a = await draft();
    for (const call of [
      createAnnouncement("bbu-cs", {}, ctx),
      createAnnouncement("ghost", {}, ctx),
      updateAnnouncement("ext-cs", a.id, {}, ctx),
      publishAnnouncement("bbu-law", a.id, ctx),
      scheduleAnnouncement("ext-none", a.id, { publishAt: "2027-04-01T10:00" }, ctx),
      unscheduleAnnouncement("ext-cs", a.id, ctx),
      archiveAnnouncement("ghost", a.id, ctx),
      previewPublish("ext-cs", a.id, ctx),
      listAnnouncements("bbu-cs"),
      getAnnouncement("ghost", a.id),
    ]) {
      expect(await codeOf(call)).toBe("FORBIDDEN");
    }
    expect((await getAnnouncement("adm-2", a.id))?.status).toBe("DRAFT");
  });
});

describe("who receives it", () => {
  it("All reaches every student and no administrator", async () => {
    const a = await draft({ audiences: [{ kind: "ALL" }] });
    expect(await publishAnnouncement("adm-1", a.id, ctx)).toEqual({ recipients: 4 });
    expect(await recipientsOf(a.id)).toEqual([...everyone].sort());
    expect(await noticesFor("adm-1")).toHaveLength(0);
  });

  it("BBU and External each reach their own students", async () => {
    const bbu = await draft({ audiences: [{ kind: "BBU" }] });
    await publishAnnouncement("adm-1", bbu.id, ctx);
    expect(await recipientsOf(bbu.id)).toEqual(["bbu-cs", "bbu-law"]);
    const ext = await draft({ title: "For learners", audiences: [{ kind: "EXTERNAL" }] });
    await publishAnnouncement("adm-1", ext.id, ctx);
    expect(await recipientsOf(ext.id)).toEqual(["ext-cs", "ext-none"]);
  });

  it("one or several departments reach the students (of either type) who are in them", async () => {
    const one = await draft({ audiences: [{ kind: "DEPARTMENT", departmentId: cs }] });
    await publishAnnouncement("adm-1", one.id, ctx);
    expect(await recipientsOf(one.id)).toEqual(["bbu-cs", "ext-cs"]);
    const two = await draft({ title: "Two", audiences: [{ kind: "DEPARTMENT", departmentId: cs }, { kind: "DEPARTMENT", departmentId: law }] });
    await publishAnnouncement("adm-1", two.id, ctx);
    expect(await recipientsOf(two.id)).toEqual(["bbu-cs", "bbu-law", "ext-cs"]);
  });

  it("a student who matches several audiences gets exactly one notice", async () => {
    // bbu-cs matches BBU, Computer Science, and All; ext-cs matches External and Computer Science.
    const a = await draft({ audiences: [{ kind: "BBU" }, { kind: "EXTERNAL" }, { kind: "DEPARTMENT", departmentId: cs }, { kind: "DEPARTMENT", departmentId: cs }, { kind: "ALL" }] });
    expect(await publishAnnouncement("adm-1", a.id, ctx)).toEqual({ recipients: 4 });
    for (const id of everyone) expect(await noticesFor(id)).toHaveLength(1);
    expect(await prisma.notification.count()).toBe(4);
    expect(await prisma.announcementRecipient.count({ where: { announcementId: a.id } })).toBe(4);

    const mixed = await draft({ title: "Mixed", audiences: [{ kind: "BBU" }, { kind: "DEPARTMENT", departmentId: cs }] });
    await publishAnnouncement("adm-1", mixed.id, ctx);
    expect(await recipientsOf(mixed.id)).toEqual(["bbu-cs", "bbu-law", "ext-cs"]); // bbu-cs matched twice, counted once
    expect(await prisma.notification.count({ where: { announcementId: mixed.id } })).toBe(3);
  });

  it("the preview says how many students it would reach, before anything is sent", async () => {
    const a = await draft({ audiences: [{ kind: "BBU" }, { kind: "DEPARTMENT", departmentId: cs }], priority: "HIGH" });
    const preview = await previewPublish("adm-1", a.id, ctx);
    expect(preview).toMatchObject({ title: "Holiday", content: "Closed on Monday", priority: "HIGH", recipientCount: 3, ready: true, publishTime: T0.toISOString() });
    expect(preview.audiences.map((x) => x.kind)).toEqual(["BBU", "DEPARTMENT"]);
    expect(await prisma.notification.count()).toBe(0);
    expect(await codeOf(previewPublish("adm-1", "nope", ctx))).toBe("NOT_FOUND");
  });
});

describe("publishing", () => {
  it("marks it published, records who and when, and notifies each recipient with its priority", async () => {
    const a = await draft({ priority: "HIGH" });
    await publishAnnouncement("adm-2", a.id, at("2027-03-01T04:00:00.000Z"));
    const read = (await getAnnouncement("adm-1", a.id))!;
    expect(read).toMatchObject({ status: "PUBLISHED", publishedAt: "2027-03-01T04:00:00.000Z", publishedBy: { id: "adm-2" }, recipientCount: 4 });
    const [notice] = await noticesFor("bbu-cs");
    expect(notice).toMatchObject({ type: "ANNOUNCEMENT", category: "SYSTEM", priority: "HIGH", titleEn: "Holiday", messageEn: "Closed on Monday", announcementId: a.id, relatedKind: "announcement", readAt: null });
  });

  it("needs an audience, and cannot be published twice", async () => {
    const empty = await draft({ audiences: [] });
    expect(await codeOf(publishAnnouncement("adm-1", empty.id, ctx))).toBe("ANNOUNCEMENT_NOT_READY");
    expect((await previewPublish("adm-1", empty.id, ctx)).ready).toBe(false);

    const a = await draft();
    expect(await codeOf(publishAnnouncement("adm-1", a.id, ctx))).toBe("OK");
    expect(await codeOf(publishAnnouncement("adm-2", a.id, ctx))).toBe("ANNOUNCEMENT_LOCKED");
    expect(await prisma.notification.count({ where: { announcementId: a.id } })).toBe(4);
    expect(await codeOf(publishAnnouncement("adm-1", "nope", ctx))).toBe("NOT_FOUND");
  });

  it("publishing at the same moment from several places notifies each student once", async () => {
    const a = await draft();
    const results = await Promise.all([1, 2, 3, 4].map((i) => codeOf(publishAnnouncement(i % 2 ? "adm-1" : "adm-2", a.id, ctx))));
    expect(results.filter((r) => r === "OK")).toHaveLength(1);
    expect(results.filter((r) => r === "ANNOUNCEMENT_LOCKED")).toHaveLength(3);
    for (const id of everyone) expect(await noticesFor(id)).toHaveLength(1);
  });

  it("with nobody in the audience it still publishes, to no one", async () => {
    await prisma.user.update({ where: { id: "bbu-law" }, data: { departmentId: null } });
    const a = await draft({ audiences: [{ kind: "DEPARTMENT", departmentId: law }] });
    expect(await publishAnnouncement("adm-1", a.id, ctx)).toEqual({ recipients: 0 });
    expect((await getAnnouncement("adm-1", a.id))?.status).toBe("PUBLISHED");
  });
});

describe("scheduling", () => {
  it("must be for a future time, and a draft that is not ready cannot be scheduled", async () => {
    const a = await draft();
    expect(await codeOf(scheduleAnnouncement("adm-1", a.id, { publishAt: "2027-03-01T10:00" }, ctx))).toBe("VALIDATION"); // 10:00 Cambodia = 03:00 UTC = now
    expect(await codeOf(scheduleAnnouncement("adm-1", a.id, { publishAt: "never" }, ctx))).toBe("VALIDATION");
    const empty = await draft({ audiences: [] });
    expect(await codeOf(scheduleAnnouncement("adm-1", empty.id, { publishAt: "2027-03-02T10:00" }, ctx))).toBe("ANNOUNCEMENT_NOT_READY");
    expect(await codeOf(scheduleAnnouncement("adm-1", a.id, { publishAt: "2027-03-02T10:00" }, ctx))).toBe("OK");
    expect(await getAnnouncement("adm-1", a.id)).toMatchObject({ status: "SCHEDULED", publishAt: "2027-03-02T03:00:00.000Z", recipientCount: 0 });
  });

  it("is not sent before its time, is sent when it arrives, and is sent once however often the scheduler runs", async () => {
    const a = await draft();
    await scheduleAnnouncement("adm-2", a.id, { publishAt: "2027-03-02T10:00" }, ctx); // 03:00 UTC next day

    expect(await publishDueAnnouncements(at("2027-03-02T02:59:59.000Z"))).toEqual({ published: 0, archived: 0, notified: 0 });
    expect(await prisma.notification.count()).toBe(0);

    expect(await publishDueAnnouncements(at("2027-03-02T03:00:00.000Z"))).toEqual({ published: 1, archived: 0, notified: 4 });
    const read = (await getAnnouncement("adm-1", a.id))!;
    expect(read).toMatchObject({ status: "PUBLISHED", publishedAt: "2027-03-02T03:00:00.000Z", publishedBy: { id: "adm-2" } });
    expect((await noticesFor("ext-none"))[0]!.createdAt.toISOString()).toBe("2027-03-02T03:00:00.000Z");

    expect(await publishDueAnnouncements(at("2027-03-02T03:01:00.000Z"))).toEqual({ published: 0, archived: 0, notified: 0 });
    expect(await prisma.notification.count()).toBe(4);
  });

  it("two schedulers running at the same moment publish it once", async () => {
    const a = await draft();
    await scheduleAnnouncement("adm-1", a.id, { publishAt: "2027-03-02T10:00" }, ctx);
    const runs = await Promise.all([1, 2, 3].map(() => publishDueAnnouncements(at("2027-03-02T03:00:00.000Z"))));
    expect(runs.reduce((sum, r) => sum + r.published, 0)).toBe(1);
    for (const id of everyone) expect(await noticesFor(id)).toHaveLength(1);
  });

  it("an administrator publishing it first leaves nothing for the scheduler to do", async () => {
    const a = await draft();
    await scheduleAnnouncement("adm-1", a.id, { publishAt: "2027-03-02T10:00" }, ctx);
    await publishAnnouncement("adm-2", a.id, at("2027-03-01T12:00:00.000Z"));
    expect(await publishDueAnnouncements(at("2027-03-02T03:00:00.000Z"))).toMatchObject({ published: 0 });
    expect(await prisma.notification.count()).toBe(4);
  });

  it("can be taken back to a draft, and then the scheduler leaves it alone", async () => {
    const a = await draft();
    await scheduleAnnouncement("adm-1", a.id, { publishAt: "2027-03-02T10:00" }, ctx);
    await unscheduleAnnouncement("adm-2", a.id, ctx);
    expect(await getAnnouncement("adm-1", a.id)).toMatchObject({ status: "DRAFT", publishAt: null });
    expect((await publishDueAnnouncements(at("2027-03-03T00:00:00.000Z"))).published).toBe(0);
    expect(await codeOf(unscheduleAnnouncement("adm-1", a.id, ctx))).toBe("ANNOUNCEMENT_LOCKED");
  });

  it("one that expires before its time is archived instead of being sent", async () => {
    const a = await draft({ expiresAt: "2027-03-05T10:00" });
    await scheduleAnnouncement("adm-1", a.id, { publishAt: "2027-03-04T10:00" }, ctx);
    expect(await publishDueAnnouncements(at("2027-03-06T00:00:00.000Z"))).toEqual({ published: 0, archived: 1, notified: 0 });
    expect((await getAnnouncement("adm-1", a.id))?.status).toBe("ARCHIVED");
    expect(await prisma.notification.count()).toBe(0);
  });

  it("its expiry must come after the time it is published", async () => {
    const a = await draft({ expiresAt: "2027-03-05T10:00" });
    expect(await codeOf(scheduleAnnouncement("adm-1", a.id, { publishAt: "2027-03-05T10:00" }, ctx))).toBe("VALIDATION");
    expect(await codeOf(scheduleAnnouncement("adm-1", a.id, { publishAt: "2027-03-06T10:00" }, ctx))).toBe("VALIDATION");
    expect(await codeOf(scheduleAnnouncement("adm-1", a.id, { publishAt: "2027-03-04T10:00" }, ctx))).toBe("OK");
  });
});

describe("expiry and archiving", () => {
  it("an announcement is archived when it expires, and students keep the notices they already have", async () => {
    const a = await draft({ expiresAt: "2027-03-10T10:00" });
    await publishAnnouncement("adm-1", a.id, ctx);
    expect(await expireAnnouncements(at("2027-03-10T02:59:59.000Z"))).toBe(0);
    expect(await expireAnnouncements(at("2027-03-10T03:00:00.000Z"))).toBe(1);
    expect(await getAnnouncement("adm-1", a.id)).toMatchObject({ status: "ARCHIVED", archivedAt: "2027-03-10T03:00:00.000Z" });
    expect(await prisma.notification.count({ where: { announcementId: a.id } })).toBe(4);
    expect(await expireAnnouncements(at("2027-03-11T00:00:00.000Z"))).toBe(0);
  });

  it("an announcement with no expiry never expires", async () => {
    const a = await draft();
    await publishAnnouncement("adm-1", a.id, ctx);
    expect(await expireAnnouncements(at("2030-01-01T00:00:00.000Z"))).toBe(0);
  });

  it("an administrator can archive a draft, a scheduled or a published announcement; an archived one is final", async () => {
    const a = await draft();
    await archiveAnnouncement("adm-1", a.id, ctx);
    expect(await getAnnouncement("adm-1", a.id)).toMatchObject({ status: "ARCHIVED", archivedAt: T0.toISOString() });
    expect(await codeOf(archiveAnnouncement("adm-1", a.id, ctx))).toBe("ANNOUNCEMENT_LOCKED");
    expect(await codeOf(publishAnnouncement("adm-1", a.id, ctx))).toBe("ANNOUNCEMENT_LOCKED");
    expect(await codeOf(updateAnnouncement("adm-1", a.id, { title: "T", content: "C", audiences: [{ kind: "ALL" }] }, ctx))).toBe("ANNOUNCEMENT_LOCKED");
  });
});

describe("editing", () => {
  it("a draft can be changed freely, including its audience, with no revision and no notice", async () => {
    const a = await draft();
    const edited = await updateAnnouncement("adm-2", a.id, { title: "New title", content: "New text", priority: "LOW", audiences: [{ kind: "EXTERNAL" }], expiresAt: "" }, ctx);
    expect(edited).toMatchObject({ title: "New title", content: "New text", priority: "LOW", revisionCount: 0, revisions: [] });
    expect(edited.audiences.map((x) => x.kind)).toEqual(["EXTERNAL"]);
    expect(await prisma.notification.count()).toBe(0);
  });

  describe("after it was published", () => {
    async function published() {
      const a = await draft({ audiences: [{ kind: "DEPARTMENT", departmentId: cs }], priority: "MEDIUM" });
      await publishAnnouncement("adm-1", a.id, ctx);
      return a;
    }
    const edit = (id: string, over: Record<string, unknown>, when = "2027-03-02T05:00:00.000Z") =>
      updateAnnouncement("adm-2", id, { title: "Holiday", content: "Closed on Monday", priority: "MEDIUM", audiences: [{ kind: "DEPARTMENT", departmentId: cs }], ...over }, at(when));

    it("keeps a numbered revision with who, when, and the text before and after", async () => {
      const a = await published();
      const edited = await edit(a.id, { content: "Closed on Tuesday instead", priority: "HIGH" });
      expect(edited.revisionCount).toBe(1);
      expect(edited).toMatchObject({ content: "Closed on Tuesday instead", priority: "HIGH", status: "PUBLISHED" });
      expect(edited.revisions).toHaveLength(1);
      expect(edited.revisions[0]).toMatchObject({ revision: 1, at: "2027-03-02T05:00:00.000Z", admin: { id: "adm-2" } });
      expect(edited.revisions[0]!.before).toMatchObject({ content: "Closed on Monday", priority: "MEDIUM" });
      expect(edited.revisions[0]!.after).toMatchObject({ content: "Closed on Tuesday instead", priority: "HIGH" });

      const second = await edit(a.id, { content: "Closed on Wednesday" }, "2027-03-03T05:00:00.000Z");
      expect(second.revisionCount).toBe(2);
      expect(second.revisions.map((r) => r.revision)).toEqual([2, 1]);
    });

    it("notifies exactly the students it was sent to, once per edit, in the app only", async () => {
      const a = await published(); // sent to bbu-cs and ext-cs
      await edit(a.id, { content: "New text" });
      for (const id of ["bbu-cs", "ext-cs"]) {
        const notices = await noticesFor(id);
        expect(notices.map((n) => n.type)).toEqual(["ANNOUNCEMENT", "ANNOUNCEMENT_UPDATED"]);
        expect(notices[1]).toMatchObject({ messageEn: "New text", announcementId: a.id, createdAt: new Date("2027-03-02T05:00:00.000Z") });
      }
      for (const id of ["bbu-law", "ext-none"]) expect(await noticesFor(id)).toHaveLength(0);
      expect(await prisma.emailDelivery.count()).toBe(0); // no email

      await edit(a.id, { content: "Newer text" }, "2027-03-03T05:00:00.000Z");
      expect(await prisma.notification.count({ where: { type: "ANNOUNCEMENT_UPDATED" } })).toBe(4); // 2 students, 2 edits
    });

    it("still notifies the original recipients if they moved department, and never someone who joined later", async () => {
      const a = await published();
      await prisma.user.update({ where: { id: "ext-cs" }, data: { departmentId: law } }); // no longer in the audience
      await prisma.user.update({ where: { id: "ext-none" }, data: { departmentId: cs } }); // would match now, but was not a recipient
      await edit(a.id, { title: "Holiday (updated)" });
      expect((await noticesFor("ext-cs")).map((n) => n.type)).toEqual(["ANNOUNCEMENT", "ANNOUNCEMENT_UPDATED"]);
      expect(await noticesFor("ext-none")).toHaveLength(0);
      expect(await recipientsOf(a.id)).toEqual(["bbu-cs", "ext-cs"]);
    });

    it("an edit that changes nothing makes no revision and no notice", async () => {
      const a = await published();
      const same = await edit(a.id, {});
      expect(same.revisionCount).toBe(0);
      expect(await prisma.announcementRevision.count()).toBe(0);
      expect(await prisma.notification.count({ where: { type: "ANNOUNCEMENT_UPDATED" } })).toBe(0);
    });

    it("the audience can no longer be changed, and nothing is half-saved when it is refused", async () => {
      const a = await published();
      expect(await codeOf(edit(a.id, { audiences: [{ kind: "ALL" }], title: "Sneaky" }))).toBe("ANNOUNCEMENT_LOCKED");
      expect(await codeOf(edit(a.id, { audiences: [] }))).toBe("ANNOUNCEMENT_LOCKED");
      const read = (await getAnnouncement("adm-1", a.id))!;
      expect(read.title).toBe("Holiday");
      expect(read.audiences.map((x) => x.kind)).toEqual(["DEPARTMENT"]);
      expect(await prisma.announcementRevision.count()).toBe(0);
    });

    it("two edits at the same moment get two different revision numbers", async () => {
      const a = await published();
      await Promise.all([edit(a.id, { content: "Version A" }), edit(a.id, { content: "Version B" })]);
      const revisions = await prisma.announcementRevision.findMany({ orderBy: { revision: "asc" } });
      expect(revisions.map((r) => r.revision)).toEqual([1, 2]);
      expect((await getAnnouncement("adm-1", a.id))?.revisionCount).toBe(2);
    });

    it("a revision can never be changed or deleted afterwards", async () => {
      const a = await published();
      await edit(a.id, { content: "Changed" });
      const revision = await prisma.announcementRevision.findFirstOrThrow();
      await expect(prisma.announcementRevision.update({ where: { id: revision.id }, data: { revision: 9 } })).rejects.toThrow(/append-only/);
      await expect(prisma.announcementRevision.delete({ where: { id: revision.id } })).rejects.toThrow(/append-only/);
    });
  });
});

describe("the list", () => {
  it("lists newest first, and filters by status and by a search of the title and text", async () => {
    const a = await createAnnouncement("adm-1", { title: "Alpha notice", content: "first", audiences: [{ kind: "ALL" }] }, at("2027-03-01T01:00:00.000Z"));
    const b = await createAnnouncement("adm-1", { title: "Beta notice", content: "mentions 100% of it", audiences: [{ kind: "ALL" }] }, at("2027-03-01T02:00:00.000Z"));
    await publishAnnouncement("adm-1", b.id, ctx);
    expect((await listAnnouncements("adm-1")).rows.map((r) => r.title)).toEqual(["Beta notice", "Alpha notice"]);
    expect((await listAnnouncements("adm-1", { status: "PUBLISHED" })).rows.map((r) => r.id)).toEqual([b.id]);
    expect((await listAnnouncements("adm-1", { status: "DRAFT" })).rows.map((r) => r.id)).toEqual([a.id]);
    expect((await listAnnouncements("adm-1", { q: "ALPHA" })).rows.map((r) => r.id)).toEqual([a.id]);
    expect((await listAnnouncements("adm-1", { q: "100%" })).rows.map((r) => r.id)).toEqual([b.id]);
    expect((await listAnnouncements("adm-1", { q: "%" })).rows.map((r) => r.id)).toEqual([b.id]);
    expect((await listAnnouncements("adm-1", { status: "ARCHIVED" })).total).toBe(0);
  });

  it("pages the results", async () => {
    for (let i = 0; i < 12; i++) await createAnnouncement("adm-1", { title: `n${i}`, content: "c" }, at(`2027-03-01T00:${String(i).padStart(2, "0")}:00.000Z`));
    const one = await listAnnouncements("adm-1", { pageSize: 5 });
    expect([one.rows.length, one.total, one.pageCount]).toEqual([5, 12, 3]);
    expect((await listAnnouncements("adm-1", { pageSize: 5, page: 3 })).rows).toHaveLength(2);
    expect((await listAnnouncements("adm-1", { pageSize: 5, page: 99 })).page).toBe(3);
  });
});

describe("the scheduler", () => {
  it("does everything that is due in one call, and a second call finds nothing left to do", async () => {
    const scheduled = await draft({ title: "Scheduled" });
    await scheduleAnnouncement("adm-1", scheduled.id, { publishAt: "2027-03-02T10:00" }, ctx);
    const expiring = await draft({ title: "Expiring", expiresAt: "2027-03-02T09:00" });
    await publishAnnouncement("adm-1", expiring.id, ctx);
    await prisma.notification.create({
      data: { studentId: "ext-none", type: "SYSTEM_NOTICE", category: "SYSTEM", priority: "LOW", titleEn: "t", titleKm: "t", messageEn: "m", messageKm: "m", createdAt: new Date("2026-10-01T00:00:00.000Z") },
    });
    const when = at("2027-03-02T03:00:00.000Z");
    const summary = await runDueJobs(when);
    expect(summary).toMatchObject({ announcementsPublished: 1, studentsNotified: 4, announcementsExpired: 1, notificationsRemoved: 1, emailsAttempted: 0 });
    expect(await runDueJobs(when)).toMatchObject({ announcementsPublished: 0, studentsNotified: 0, announcementsExpired: 0, notificationsRemoved: 0 });
  });
});
