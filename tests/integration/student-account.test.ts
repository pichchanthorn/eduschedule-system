import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { reactivateStudent, resetStudentPassword, suspendStudent } from "@/features/students/account";
import { attemptDelivery, listEmailDeliveries, processDueEmails, recoverStaleSending, retryEmailDelivery } from "@/features/students/email-delivery";
import { StudentError } from "@/features/students/errors";
import { createStudent } from "@/features/students/students";
import { registerForSection } from "@/features/registration/registrations";
import type { EmailMessage, EmailProvider, SendResult } from "@/server/email/provider";
import { auth } from "@/server/auth";
import { prisma } from "@/server/db";
import { authPost } from "../support/auth-http";
import { createAdminUser } from "../support/catalog-fixtures";
import { assertConnectedToTestDatabase } from "../support/db-name";
import { buildWorld, fixedClock, NOW, resetRegistrationData, type World } from "../support/registration-fixtures";

// Password reset, suspension, reactivation and the suspension email, against the real eduschedule_test database and
// Better Auth's real handler. Time is always passed in, so nothing here sleeps.

beforeAll(async () => {
  await assertConnectedToTestDatabase(prisma);
});

beforeEach(async () => {
  await prisma.$executeRawUnsafe('TRUNCATE TABLE "department" RESTART IDENTITY CASCADE');
  await prisma.$executeRawUnsafe('TRUNCATE TABLE "student_id_counter"');
  await createAdminUser("admin-1");
  await createAdminUser("admin-2");
});

async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    return "OK";
  } catch (error) {
    return error instanceof StudentError ? error.code : `THROWN:${error instanceof Error ? error.message : String(error)}`;
  }
}

/** A student made the real way (hashed temporary password), plus that password for signing in. */
async function newStudent(email = "dara@example.com") {
  const created = await createStudent("admin-1", { type: "EXTERNAL", name: "Sok Dara", email });
  return { id: created.id, email, password: created.temporaryPassword };
}
const signIn = (email: string, password: string) => authPost("/sign-in/email", { email, password });
const at = (iso: string) => ({ clock: fixedClock(new Date(iso)) });
const SUSPEND = { reason: "POLICY_VIOLATION", note: "Private note" };

describe("resetting a password", () => {
  it("gives a new temporary password that works once, forces a change, and stops the old one working", async () => {
    const s = await newStudent();
    const { temporaryPassword, sessionsRevoked } = await resetStudentPassword("admin-1", s.id);
    expect(temporaryPassword.length).toBeGreaterThanOrEqual(12);
    expect(temporaryPassword).not.toBe(s.password);
    expect(sessionsRevoked).toBe(0);

    expect((await signIn(s.email, s.password)).status).not.toBe(200); // the old password is dead
    expect((await signIn(s.email, temporaryPassword)).status).toBe(200);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: s.id } })).mustChangePassword).toBe(true);
  });

  it("is stored only as a hash, and never appears in an activity record or a notification", async () => {
    const s = await newStudent();
    const { temporaryPassword } = await resetStudentPassword("admin-1", s.id);
    const account = await prisma.account.findFirstOrThrow({ where: { userId: s.id, providerId: "credential" } });
    expect(account.password).not.toBe(temporaryPassword);
    expect(account.password).not.toContain(temporaryPassword);
    expect(await (await auth.$context).password.verify({ hash: account.password!, password: temporaryPassword })).toBe(true);

    const everything = JSON.stringify([
      await prisma.studentActivity.findMany({ where: { studentId: s.id } }),
      await prisma.notification.findMany({ where: { studentId: s.id } }),
    ]);
    expect(everything).not.toContain(temporaryPassword);
    expect(everything).not.toContain(account.password!);
    const log = await prisma.studentActivity.findMany({ where: { studentId: s.id }, orderBy: { type: "asc" } });
    expect(log.map((a) => a.type)).toEqual(expect.arrayContaining(["PASSWORD_RESET", "SESSION_REVOKED"]));
    expect((await prisma.notification.findMany({ where: { studentId: s.id } })).map((n) => n.type)).toEqual(["PASSWORD_RESET"]);
  });

  it("revokes every session the student has", async () => {
    const s = await newStudent();
    const first = await signIn(s.email, s.password);
    const second = await signIn(s.email, s.password);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(await prisma.session.count({ where: { userId: s.id } })).toBe(2);

    const { sessionsRevoked } = await resetStudentPassword("admin-1", s.id);
    expect(sessionsRevoked).toBe(2);
    expect(await prisma.session.count({ where: { userId: s.id } })).toBe(0);
    const session = await auth.api.getSession({ headers: new Headers({ cookie: first.cookie }) });
    expect(session).toBeNull();
    const revoked = await prisma.studentActivity.findFirstOrThrow({ where: { studentId: s.id, type: "SESSION_REVOKED" } });
    expect(revoked.details).toEqual({ sessionsRevoked: 2 });
  });

  it("is for administrators and for students only", async () => {
    const s = await newStudent();
    expect(await codeOf(resetStudentPassword(s.id, s.id))).toBe("FORBIDDEN");
    expect(await codeOf(resetStudentPassword("ghost", s.id))).toBe("FORBIDDEN");
    expect(await codeOf(resetStudentPassword("admin-1", "admin-2"))).toBe("NOT_FOUND");
    expect(await codeOf(resetStudentPassword("admin-1", "nobody"))).toBe("NOT_FOUND");
  });
});

describe("suspending a student", () => {
  it("blocks sign-in even with the right password, and says why only to someone who knows the password", async () => {
    const s = await newStudent();
    expect((await signIn(s.email, s.password)).status).toBe(200);
    await suspendStudent("admin-1", s.id, SUSPEND);

    const blocked = await signIn(s.email, s.password);
    expect(blocked.status).toBe(403);
    expect(blocked.body).toMatchObject({ code: "ACCOUNT_SUSPENDED" });
    expect(blocked.cookie).toBe("");

    // A wrong password gets the ordinary answer, so a suspension is not revealed to someone without the password.
    const wrong = await signIn(s.email, "not-the-password-123");
    expect(wrong.body).not.toMatchObject({ code: "ACCOUNT_SUSPENDED" });
    expect(await prisma.session.count({ where: { userId: s.id } })).toBe(0);
  });

  it("no session can be created for a suspended account by any route", async () => {
    const s = await newStudent();
    await suspendStudent("admin-1", s.id, SUSPEND);
    const context = await auth.$context;
    await expect(context.internalAdapter.createSession(s.id)).rejects.toThrow();
    expect(await prisma.session.count({ where: { userId: s.id } })).toBe(0);
  });

  it("revokes the sessions the student already had", async () => {
    const s = await newStudent();
    const signedIn = await signIn(s.email, s.password);
    expect(await auth.api.getSession({ headers: new Headers({ cookie: signedIn.cookie }) })).not.toBeNull();
    const result = await suspendStudent("admin-1", s.id, SUSPEND);
    expect(result.sessionsRevoked).toBe(1);
    expect(await auth.api.getSession({ headers: new Headers({ cookie: signedIn.cookie }) })).toBeNull();
  });

  it("records the reason, who and when; tells the student; queues the email; and keeps the private note out of both", async () => {
    const s = await newStudent();
    const result = await suspendStudent("admin-2", s.id, SUSPEND, at("2026-11-20T03:00:00.000Z"));
    expect(result.suspendedAt).toBe("2026-11-20T03:00:00.000Z");

    const user = await prisma.user.findUniqueOrThrow({ where: { id: s.id } });
    expect(user).toMatchObject({ accountStatus: "SUSPENDED", suspendedById: "admin-2", suspensionReason: "POLICY_VIOLATION", suspensionNote: "Private note" });

    const log = await prisma.studentActivity.findFirstOrThrow({ where: { studentId: s.id, type: "ACCOUNT_SUSPENDED" } });
    expect(log).toMatchObject({ actorId: "admin-2", reason: "POLICY_VIOLATION" });
    expect(log.details).toMatchObject({ note: "Private note" });

    const notice = await prisma.notification.findFirstOrThrow({ where: { studentId: s.id, type: "ACCOUNT_SUSPENDED" } });
    expect(notice.priority).toBe("HIGH");

    const delivery = await prisma.emailDelivery.findUniqueOrThrow({ where: { id: result.emailDeliveryId } });
    expect(delivery).toMatchObject({ status: "PENDING", attempts: 0, toEmail: s.email, activityId: log.id });
    expect(JSON.stringify(delivery.payload)).not.toContain("Private note");
    expect(JSON.stringify(delivery.payload)).not.toMatch(/pass(word)?|secret|token|hash/i);
  });

  it("cannot suspend twice, needs a valid reason, and never suspends an administrator", async () => {
    const s = await newStudent();
    expect(await codeOf(suspendStudent("admin-1", s.id, { reason: "BECAUSE" }))).toBe("VALIDATION");
    expect(await codeOf(suspendStudent("admin-1", s.id, {}))).toBe("VALIDATION");
    expect(await codeOf(suspendStudent("admin-1", s.id, SUSPEND))).toBe("OK");
    expect(await codeOf(suspendStudent("admin-2", s.id, SUSPEND))).toBe("ALREADY_SUSPENDED");
    expect(await codeOf(suspendStudent("admin-1", "admin-2", SUSPEND))).toBe("NOT_FOUND");
    expect(await codeOf(suspendStudent(s.id, s.id, SUSPEND))).toBe("FORBIDDEN");
    expect((await prisma.user.findUniqueOrThrow({ where: { id: "admin-2" } })).accountStatus).toBe("ACTIVE");
  });
});

describe("reactivating a student", () => {
  it("lets the student sign in again, records the reason, and tells them", async () => {
    const s = await newStudent();
    await suspendStudent("admin-1", s.id, SUSPEND);
    expect((await signIn(s.email, s.password)).status).toBe(403);

    await reactivateStudent("admin-2", s.id, { reason: "ISSUE_RESOLVED", note: "Checked" });
    expect((await signIn(s.email, s.password)).status).toBe(200);

    const user = await prisma.user.findUniqueOrThrow({ where: { id: s.id } });
    expect(user).toMatchObject({ accountStatus: "ACTIVE", reactivatedById: "admin-2" });
    const log = await prisma.studentActivity.findFirstOrThrow({ where: { studentId: s.id, type: "ACCOUNT_REACTIVATED" } });
    expect(log).toMatchObject({ actorId: "admin-2", reason: "ISSUE_RESOLVED" });
    expect((await prisma.notification.findFirstOrThrow({ where: { studentId: s.id, type: "ACCOUNT_REACTIVATED" } })).priority).toBe("HIGH");
  });

  it("needs a suspended account and a valid reason", async () => {
    const s = await newStudent();
    expect(await codeOf(reactivateStudent("admin-1", s.id, { reason: "ISSUE_RESOLVED" }))).toBe("NOT_SUSPENDED");
    await suspendStudent("admin-1", s.id, SUSPEND);
    expect(await codeOf(reactivateStudent("admin-1", s.id, { reason: "POLICY_VIOLATION" }))).toBe("VALIDATION");
    expect(await codeOf(reactivateStudent(s.id, s.id, { reason: "ISSUE_RESOLVED" }))).toBe("FORBIDDEN");
  });
});

describe("registrations and a suspension", () => {
  let w: World;
  beforeEach(async () => {
    await resetRegistrationData();
    w = await buildWorld();
  });

  it("suspending keeps the registrations and their seats; the student cannot register until reactivated", async () => {
    const ctx = { clock: fixedClock(NOW) };
    const reg = await registerForSection(w.s1, { sectionId: w.secA }, ctx);
    const seatsBefore = await prisma.registration.count({ where: { sectionId: w.secA, status: "ACTIVE" } });

    await suspendStudent(w.admin, w.s1, SUSPEND, ctx);
    expect((await prisma.registration.findUniqueOrThrow({ where: { id: reg.id } })).status).toBe("ACTIVE");
    expect(await prisma.registration.count({ where: { sectionId: w.secA, status: "ACTIVE" } })).toBe(seatsBefore);
    await expect(registerForSection(w.s1, { sectionId: w.secC }, ctx)).rejects.toMatchObject({ code: "STUDENT_SUSPENDED" });

    await reactivateStudent(w.admin, w.s1, { reason: "ISSUE_RESOLVED" }, ctx);
    await expect(registerForSection(w.s1, { sectionId: w.secC }, ctx)).resolves.toMatchObject({ status: "ACTIVE" });
  });
});

// --- the suspension email -------------------------------------------------------------------------------------

function fakeProvider(script: (call: number, message: EmailMessage) => SendResult | Promise<SendResult>) {
  const calls: EmailMessage[] = [];
  const provider: EmailProvider = {
    name: "fake",
    async send(message) {
      calls.push(message);
      return script(calls.length, message);
    },
  };
  return { provider, calls };
}
const fails = (code = "HTTP_500"): SendResult => ({ ok: false, error: code });
const works: SendResult = { ok: true };

async function queued(email?: string) {
  const s = await newStudent(email);
  const result = await suspendStudent("admin-1", s.id, SUSPEND, at("2026-11-20T03:00:00.000Z"));
  return { s, id: result.emailDeliveryId };
}
const state = (id: string) => prisma.emailDelivery.findUniqueOrThrow({ where: { id } });
const attempts = (id: string) => prisma.emailAttempt.findMany({ where: { deliveryId: id }, orderBy: { attemptNo: "asc" } });

describe("sending the suspension email", () => {
  it("is SENT only when the provider says so, after one attempt, with the full bilingual message", async () => {
    const { id } = await queued();
    const { provider, calls } = fakeProvider(() => works);
    expect(await attemptDelivery(id, { provider, ...at("2026-11-20T03:00:00.000Z") })).toBe("SENT");
    expect(await state(id)).toMatchObject({ status: "SENT", attempts: 1, lastError: null, nextAttemptAt: null });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.to).toBe("dara@example.com");
    expect(calls[0]!.text).toContain("Sok Dara");
    expect(calls[0]!.text).toMatch(/[ក-៿]/);
    expect(calls[0]!.text).toContain("Policy violation");
    expect(calls[0]!.text).not.toContain("Private note");
    expect(await attempts(id)).toMatchObject([{ attemptNo: 1, success: true, manual: false }]);
  });

  it("with no email provider it fails honestly and is never shown as sent", async () => {
    const { id } = await queued();
    const outcome = await attemptDelivery(id, at("2026-11-20T03:00:00.000Z")); // the default provider: none
    expect(outcome).toBe("RETRYING");
    expect(await state(id)).toMatchObject({ status: "RETRYING", lastError: "EMAIL_NOT_CONFIGURED" });
  });

  it("tries three times (now, +1 minute, +5 minutes), then FAILED, and a suspension is unaffected", async () => {
    const { s, id } = await queued();
    const { provider, calls } = fakeProvider(() => fails());

    expect(await attemptDelivery(id, { provider, ...at("2026-11-20T03:00:00.000Z") })).toBe("RETRYING");
    expect((await state(id)).nextAttemptAt?.toISOString()).toBe("2026-11-20T03:01:00.000Z");

    // Not due yet: nothing is sent.
    expect(await attemptDelivery(id, { provider, ...at("2026-11-20T03:00:59.000Z") })).toBe("SKIPPED");
    expect(calls).toHaveLength(1);

    expect(await attemptDelivery(id, { provider, ...at("2026-11-20T03:01:00.000Z") })).toBe("RETRYING");
    expect((await state(id)).nextAttemptAt?.toISOString()).toBe("2026-11-20T03:06:00.000Z");
    expect(await attemptDelivery(id, { provider, ...at("2026-11-20T03:05:59.000Z") })).toBe("SKIPPED");

    expect(await attemptDelivery(id, { provider, ...at("2026-11-20T03:06:00.000Z") })).toBe("FAILED");
    expect(await state(id)).toMatchObject({ status: "FAILED", attempts: 3, nextAttemptAt: null, lastError: "HTTP_500" });

    // No further automatic attempt, ever.
    expect(await attemptDelivery(id, { provider, ...at("2026-11-21T03:00:00.000Z") })).toBe("SKIPPED");
    expect(calls).toHaveLength(3);
    expect((await attempts(id)).map((a) => [a.attemptNo, a.success, a.manual])).toEqual([[1, false, false], [2, false, false], [3, false, false]]);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: s.id } })).accountStatus).toBe("SUSPENDED");
  });

  it("a provider that throws is recorded as a failed attempt and never leaves the email stuck sending", async () => {
    const { id } = await queued();
    const { provider } = fakeProvider(() => {
      throw new Error("connect ECONNREFUSED internal-host:25");
    });
    expect(await attemptDelivery(id, { provider, ...at("2026-11-20T03:00:00.000Z") })).toBe("RETRYING");
    const row = await state(id);
    expect(row.lastError).toBe("ERROR");
    expect(JSON.stringify(await attempts(id))).not.toContain("internal-host");
  });

  it("two attempts at the same moment send exactly once", async () => {
    const { id } = await queued();
    const { provider, calls } = fakeProvider(async () => {
      await new Promise((r) => setTimeout(r, 30));
      return works;
    });
    const outcomes = await Promise.all(Array.from({ length: 5 }, () => attemptDelivery(id, { provider, ...at("2026-11-20T03:00:00.000Z") })));
    expect(outcomes.filter((o) => o === "SENT")).toHaveLength(1);
    expect(outcomes.filter((o) => o === "SKIPPED")).toHaveLength(4);
    expect(calls).toHaveLength(1);
    expect((await state(id)).attempts).toBe(1);
  });

  describe("after the automatic attempts are used up", () => {
    async function failedEmail() {
      const made = await queued();
      const { provider } = fakeProvider(() => fails("HTTP_422"));
      for (const time of ["03:00:00", "03:01:00", "03:06:00"]) await attemptDelivery(made.id, { provider, ...at(`2026-11-20T${time}.000Z`) });
      expect((await state(made.id)).status).toBe("FAILED");
      return made;
    }

    it("any administrator can retry, but not within a minute of the last attempt", async () => {
      const { id } = await failedEmail();
      const { provider, calls } = fakeProvider(() => works);
      expect(await codeOf(retryEmailDelivery("admin-2", id, { provider, ...at("2026-11-20T03:06:59.000Z") }))).toBe("EMAIL_COOLDOWN");
      expect(calls).toHaveLength(0);

      expect(await retryEmailDelivery("admin-2", id, { provider, ...at("2026-11-20T03:07:00.000Z") })).toBe("SENT");
      expect(await state(id)).toMatchObject({ status: "SENT", attempts: 4 });
      const log = await attempts(id);
      expect(log).toHaveLength(4);
      expect(log[3]).toMatchObject({ attemptNo: 4, success: true, manual: true, actorId: "admin-2" });
    });

    it("can be retried again and again while it keeps failing, each time a minute apart", async () => {
      const { id } = await failedEmail();
      const { provider } = fakeProvider(() => fails("HTTP_503"));
      expect(await retryEmailDelivery("admin-1", id, { provider, ...at("2026-11-20T03:07:00.000Z") })).toBe("FAILED");
      expect(await codeOf(retryEmailDelivery("admin-2", id, { provider, ...at("2026-11-20T03:07:30.000Z") }))).toBe("EMAIL_COOLDOWN");
      expect(await retryEmailDelivery("admin-2", id, { provider, ...at("2026-11-20T03:08:00.000Z") })).toBe("FAILED");
      expect(await retryEmailDelivery("admin-1", id, { provider, ...at("2026-11-20T03:09:00.000Z") })).toBe("FAILED");
      expect((await state(id)).attempts).toBe(6);
      expect((await attempts(id)).slice(3).every((a) => a.manual && !a.success)).toBe(true);
    });

    it("two administrators retrying at the same moment send once", async () => {
      const { id } = await failedEmail();
      const { provider, calls } = fakeProvider(async () => {
        await new Promise((r) => setTimeout(r, 30));
        return works;
      });
      const results = await Promise.all([
        codeOf(retryEmailDelivery("admin-1", id, { provider, ...at("2026-11-20T03:10:00.000Z") })),
        codeOf(retryEmailDelivery("admin-2", id, { provider, ...at("2026-11-20T03:10:00.000Z") })),
      ]);
      expect(results.filter((r) => r === "OK")).toHaveLength(1);
      expect(calls).toHaveLength(1);
      expect((await state(id)).attempts).toBe(4);
    });

    it("only a FAILED email can be retried, only by an administrator, and an unknown one is not found", async () => {
      const { id } = await failedEmail();
      const { provider } = fakeProvider(() => works);
      expect(await codeOf(retryEmailDelivery("ghost", id, { provider, ...at("2026-11-20T03:10:00.000Z") }))).toBe("FORBIDDEN");
      expect(await codeOf(retryEmailDelivery("admin-1", "no-such-email", { provider, ...at("2026-11-20T03:10:00.000Z") }))).toBe("NOT_FOUND");
      await retryEmailDelivery("admin-1", id, { provider, ...at("2026-11-20T03:10:00.000Z") });
      expect(await codeOf(retryEmailDelivery("admin-2", id, { provider, ...at("2026-11-20T03:20:00.000Z") }))).toBe("EMAIL_NOT_RETRYABLE");
      const waiting = await queued("waiting@example.com"); // PENDING: not failed yet
      expect(await codeOf(retryEmailDelivery("admin-1", waiting.id, { provider, ...at("2026-11-20T03:20:00.000Z") }))).toBe("EMAIL_NOT_RETRYABLE");
    });
  });

  it("the scheduler makes the attempts that are due, and only those", async () => {
    const a = await queued();
    const b = await newStudent("b@example.com");
    const second = await suspendStudent("admin-1", b.id, SUSPEND, at("2026-11-20T03:30:00.000Z"));
    const { provider, calls } = fakeProvider(() => works);

    // At 03:00 only the first is due; the second was queued for 03:30.
    expect(await processDueEmails({ provider, ...at("2026-11-20T03:00:00.000Z") })).toEqual({ attempted: 1, sent: 1 });
    expect((await state(a.id)).status).toBe("SENT");
    expect((await state(second.emailDeliveryId)).status).toBe("PENDING");
    expect(await processDueEmails({ provider, ...at("2026-11-20T03:30:00.000Z") })).toEqual({ attempted: 1, sent: 1 });
    expect(await processDueEmails({ provider, ...at("2026-11-20T04:00:00.000Z") })).toEqual({ attempted: 0, sent: 0 });
    expect(calls).toHaveLength(2);
  });

  it("an attempt stuck as sending for too long is settled as an interrupted attempt, not forgotten", async () => {
    const { id } = await queued();
    await prisma.emailDelivery.update({ where: { id }, data: { status: "SENDING", attempts: 1, lastAttemptAt: new Date("2026-11-20T03:00:00.000Z") } });
    expect(await recoverStaleSending(new Date("2026-11-20T03:05:00.000Z"))).toBe(0); // only 5 minutes: still in flight
    expect((await state(id)).status).toBe("SENDING");
    expect(await recoverStaleSending(new Date("2026-11-20T03:11:00.000Z"))).toBe(1);
    expect(await state(id)).toMatchObject({ status: "RETRYING", lastError: "INTERRUPTED" });
    expect(await attempts(id)).toMatchObject([{ attemptNo: 1, success: false, error: "INTERRUPTED" }]);
  });

  it("shows the status and every attempt to an administrator, and to no one else", async () => {
    const { s, id } = await queued();
    const { provider } = fakeProvider(() => fails("HTTP_500"));
    await attemptDelivery(id, { provider, ...at("2026-11-20T03:00:00.000Z") });

    const list = await listEmailDeliveries("admin-2", s.id);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id, status: "RETRYING", attempts: 1, kind: "ACCOUNT_SUSPENDED", canRetry: false, lastError: "HTTP_500" });
    expect(list[0]!.attemptsLog).toMatchObject([{ attemptNo: 1, success: false, manual: false, error: "HTTP_500" }]);
    expect(await codeOf(listEmailDeliveries(s.id, s.id))).toBe("FORBIDDEN");
  });
});
