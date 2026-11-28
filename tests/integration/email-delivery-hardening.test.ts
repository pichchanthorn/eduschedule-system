import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { resetStudentPassword, suspendStudent } from "@/features/students/account";
import { listStudentActivities } from "@/features/students/activity-log";
import { parseActivityQuery } from "@/features/students/activity-query";
import { attemptDelivery, listEmailDeliveries, processDueEmails, recoverStaleSending, retryEmailDelivery } from "@/features/students/email-delivery";
import { createStudent } from "@/features/students/students";
import type { EmailMessage, EmailProvider, SendResult } from "@/server/email/provider";
import { prisma } from "@/server/db";
import { createAdminUser } from "../support/catalog-fixtures";
import { assertConnectedToTestDatabase } from "../support/db-name";
import { fixedClock } from "../support/registration-fixtures";

// How the delivery engine behaves when an attempt is cut short, repeated, run twice at once, or answered with something it
// must not keep. Against the real eduschedule_test database, with mocked providers only: no real email is ever sent. Time is
// always passed in, so nothing here sleeps for real.

beforeAll(async () => {
  await assertConnectedToTestDatabase(prisma);
});

beforeEach(async () => {
  await prisma.$executeRawUnsafe('TRUNCATE TABLE "department" RESTART IDENTITY CASCADE');
  await prisma.$executeRawUnsafe('TRUNCATE TABLE "student_id_counter"');
  await createAdminUser("admin-1");
  await createAdminUser("admin-2");
});

const at = (iso: string) => ({ clock: fixedClock(new Date(iso)) });
const T0 = "2026-11-20T03:00:00.000Z";
// A made-up key-shaped string used to prove nothing like it is kept. Built here so no key-like text sits in the source.
const FAKE_KEY = ["re", "abcdefghijklmnop0123"].join("_");
const SUSPEND = { reason: "POLICY_VIOLATION", note: "Private note" };

async function queued(email = "dara@example.com", when = T0) {
  const created = await createStudent("admin-1", { type: "EXTERNAL", name: "Sok Dara", email });
  const result = await suspendStudent("admin-1", created.id, SUSPEND, at(when));
  return { studentId: created.id, id: result.emailDeliveryId };
}
const state = (id: string) => prisma.emailDelivery.findUniqueOrThrow({ where: { id } });
const attempts = (id: string) => prisma.emailAttempt.findMany({ where: { deliveryId: id }, orderBy: { attemptNo: "asc" } });

/** A provider that answers from a script and remembers every message it was handed. */
function scripted(script: (call: number, message: EmailMessage) => SendResult | Promise<SendResult>) {
  const calls: EmailMessage[] = [];
  const provider: EmailProvider = {
    name: "scripted",
    async send(message) {
      calls.push(message);
      return script(calls.length, message);
    },
  };
  return { provider, calls };
}

/**
 * Behaves like Resend with an idempotency key: the first request with a key sends the email; a repeat of the same key
 * is answered with the first result and sends nothing. `accepted` is what really reached a mailbox.
 */
function resendLike() {
  const accepted = new Map<string, EmailMessage>();
  const keys: string[] = [];
  const provider: EmailProvider = {
    name: "resend-like",
    async send(message) {
      keys.push(message.idempotencyKey);
      if (!accepted.has(message.idempotencyKey)) accepted.set(message.idempotencyKey, message);
      return { ok: true };
    },
  };
  return { provider, accepted, keys };
}

/** Puts a delivery in the state a crash leaves behind: attempt `n` started and never recorded. */
async function crashDuringAttempt(id: string, n: number, startedAt: string) {
  await prisma.emailDelivery.update({ where: { id }, data: { status: "SENDING", attempts: n, lastAttemptAt: new Date(startedAt) } });
}

describe("an attempt that was cut short", () => {
  it("is retried under the SAME idempotency key, so a message the provider already accepted is not sent twice", async () => {
    const { id } = await queued();
    const service = resendLike();

    // Attempt 1 reaches the provider, which accepts it... and then the application crashes before it can record anything.
    await service.provider.send({ to: "dara@example.com", subject: "s", text: "t", html: "h", idempotencyKey: `${id}-1` });
    await crashDuringAttempt(id, 1, T0);
    expect(service.accepted.size).toBe(1);

    // Later the interrupted attempt is settled, and the retry is made.
    expect(await recoverStaleSending(new Date("2026-11-20T03:11:00.000Z"))).toBe(1);
    expect(await state(id)).toMatchObject({ status: "RETRYING", lastError: "INTERRUPTED" });
    expect(await processDueEmails({ provider: service.provider, ...at("2026-11-20T03:12:00.000Z") })).toEqual({ attempted: 1, sent: 1 });

    // The retry used the first attempt's key: the provider recognised it, and no second email exists.
    expect(service.keys).toEqual([`${id}-1`, `${id}-1`]);
    expect(service.accepted.size).toBe(1);
    expect(await state(id)).toMatchObject({ status: "SENT", attempts: 2, lastError: null });
    expect((await attempts(id)).map((a) => [a.attemptNo, a.success, a.error])).toEqual([[1, false, "INTERRUPTED"], [2, true, null]]);
  });

  it("is settled with the same retry schedule as any failure: +1 minute, +5 minutes, then FAILED", async () => {
    const first = await queued("a@example.com");
    const second = await queued("b@example.com");
    const third = await queued("c@example.com");
    await crashDuringAttempt(first.id, 1, T0);
    await crashDuringAttempt(second.id, 2, T0);
    await crashDuringAttempt(third.id, 3, T0);
    expect(await recoverStaleSending(new Date("2026-11-20T03:11:00.000Z"))).toBe(3);

    expect(await state(first.id)).toMatchObject({ status: "RETRYING", nextAttemptAt: new Date("2026-11-20T03:12:00.000Z") });
    expect(await state(second.id)).toMatchObject({ status: "RETRYING", nextAttemptAt: new Date("2026-11-20T03:16:00.000Z") });
    expect(await state(third.id)).toMatchObject({ status: "FAILED", nextAttemptAt: null, lastError: "INTERRUPTED" });
  });

  it("is settled only once, even when two workers settle it at the same moment", async () => {
    const { id } = await queued();
    await crashDuringAttempt(id, 1, T0);
    const settled = await Promise.all([recoverStaleSending(new Date("2026-11-20T03:11:00.000Z")), recoverStaleSending(new Date("2026-11-20T03:11:00.000Z"))]);
    expect(await attempts(id)).toHaveLength(1);
    expect(settled.length).toBe(2);
    expect((await attempts(id))[0]).toMatchObject({ attemptNo: 1, error: "INTERRUPTED" });
  });

  it("is retried by only one of two schedulers running at the same moment, with one key", async () => {
    const { id } = await queued();
    await crashDuringAttempt(id, 1, T0);
    await recoverStaleSending(new Date("2026-11-20T03:11:00.000Z"));
    const service = resendLike();
    const slow: EmailProvider = {
      name: "slow",
      async send(message) {
        await new Promise((resolve) => setTimeout(resolve, 30));
        return service.provider.send(message);
      },
    };
    const runs = await Promise.all([processDueEmails({ provider: slow, ...at("2026-11-20T03:12:00.000Z") }), processDueEmails({ provider: slow, ...at("2026-11-20T03:12:00.000Z") })]);
    expect(runs.reduce((sum, r) => sum + r.attempted, 0)).toBe(1);
    expect(service.keys).toEqual([`${id}-1`]);
    expect((await state(id)).attempts).toBe(2);
  });
});

describe("idempotency keys across attempts and deliveries", () => {
  it("a definite failure gets a NEW key next time; an unknown outcome keeps the key; and the key survives to the manual retry", async () => {
    const { id } = await queued();
    const answers: SendResult[] = [
      { ok: false, error: "TIMEOUT" }, // attempt 1: unknown outcome
      { ok: false, error: "NETWORK" }, // attempt 2: unknown outcome
      { ok: false, error: "HTTP_503" }, // attempt 3: a definite answer -> FAILED
      { ok: false, error: "TIMEOUT" }, // attempt 4 (manual): unknown outcome
      { ok: true }, // attempt 5 (manual)
    ];
    const { provider, calls } = scripted((call) => answers[call - 1]!);
    expect(await attemptDelivery(id, { provider, ...at("2026-11-20T03:00:00.000Z") })).toBe("RETRYING");
    expect(await attemptDelivery(id, { provider, ...at("2026-11-20T03:01:00.000Z") })).toBe("RETRYING");
    expect(await attemptDelivery(id, { provider, ...at("2026-11-20T03:06:00.000Z") })).toBe("FAILED");
    expect(await retryEmailDelivery("admin-2", id, { provider, ...at("2026-11-20T03:07:00.000Z") })).toBe("FAILED");
    expect(await retryEmailDelivery("admin-1", id, { provider, ...at("2026-11-20T03:08:00.000Z") })).toBe("SENT");
    expect(calls.map((c) => c.idempotencyKey)).toEqual([`${id}-1`, `${id}-1`, `${id}-1`, `${id}-4`, `${id}-4`]);
  });

  it("two attempts that each failed with a definite answer never share a key", async () => {
    const { id } = await queued();
    const { provider, calls } = scripted(() => ({ ok: false, error: "HTTP_422" }));
    await attemptDelivery(id, { provider, ...at("2026-11-20T03:00:00.000Z") });
    await attemptDelivery(id, { provider, ...at("2026-11-20T03:01:00.000Z") });
    await attemptDelivery(id, { provider, ...at("2026-11-20T03:06:00.000Z") });
    expect(new Set(calls.map((c) => c.idempotencyKey)).size).toBe(3);
  });

  it("never shares a key between two deliveries, even when both were interrupted at the same attempt", async () => {
    const a = await queued("a@example.com");
    const b = await queued("b@example.com");
    for (const delivery of [a, b]) await crashDuringAttempt(delivery.id, 1, T0);
    await recoverStaleSending(new Date("2026-11-20T03:11:00.000Z"));
    const { provider, calls } = scripted(() => ({ ok: true }));
    expect(await processDueEmails({ provider, ...at("2026-11-20T03:12:00.000Z") })).toEqual({ attempted: 2, sent: 2 });
    const keys = calls.map((c) => c.idempotencyKey).sort();
    expect(keys).toEqual([`${a.id}-1`, `${b.id}-1`].sort());
    expect(new Set(keys).size).toBe(2);
  });

  it("a successful attempt is never repeated: nothing is sent again, under any key", async () => {
    const { id } = await queued();
    const { provider, calls } = scripted(() => ({ ok: true }));
    expect(await attemptDelivery(id, { provider, ...at(T0) })).toBe("SENT");
    expect(await attemptDelivery(id, { provider, ...at("2026-11-20T04:00:00.000Z") })).toBe("SKIPPED");
    expect(await processDueEmails({ provider, ...at("2026-11-20T05:00:00.000Z") })).toEqual({ attempted: 0, sent: 0 });
    await expect(retryEmailDelivery("admin-1", id, { provider, ...at("2026-11-20T06:00:00.000Z") })).rejects.toMatchObject({ code: "EMAIL_NOT_RETRYABLE" });
    expect(calls).toHaveLength(1);
  });

  it("an email cannot be queued twice for the same activity", async () => {
    const { id, studentId } = await queued();
    const delivery = await state(id);
    const payload = { kind: "ACCOUNT_SUSPENDED", studentName: "Sok Dara", systemStudentId: null, reason: "OTHER", suspendedAt: T0 };
    await expect(prisma.emailDelivery.create({ data: { studentId, activityId: delivery.activityId, toEmail: "dara@example.com", payload, status: "PENDING" } })).rejects.toThrow();
    expect(await prisma.emailDelivery.count({ where: { activityId: delivery.activityId } })).toBe(1);
  });
});

describe("what is kept and shown about a failure", () => {
  const LEAKS = ["student@example.org", `${FAKE_KEY}`, "<html>", "ECONNREFUSED", "stack trace", "Bearer"];

  it("stores only an allowed code, whatever the provider answers or throws", async () => {
    const { id, studentId } = await queued();
    const answers: (SendResult | Error)[] = [
      { ok: false, error: `student@example.org is not a valid recipient, key ${FAKE_KEY}` },
      { ok: false, error: "<html><body>502 Bad Gateway</body></html>" },
      new Error(`connect ECONNREFUSED 10.0.0.1:443 Bearer ${FAKE_KEY} at stack trace`),
    ];
    const { provider } = scripted((call) => {
      const answer = answers[call - 1]!;
      if (answer instanceof Error) throw answer;
      return answer;
    });
    await attemptDelivery(id, { provider, ...at("2026-11-20T03:00:00.000Z") });
    await attemptDelivery(id, { provider, ...at("2026-11-20T03:01:00.000Z") });
    await attemptDelivery(id, { provider, ...at("2026-11-20T03:06:00.000Z") });

    expect(await state(id)).toMatchObject({ status: "FAILED", lastError: "ERROR" });
    expect((await attempts(id)).map((a) => a.error)).toEqual(["ERROR", "ERROR", "ERROR"]);
    const everything = JSON.stringify([await state(id), await attempts(id), await listEmailDeliveries("admin-1", studentId)]);
    for (const leak of LEAKS) expect(everything, leak).not.toContain(leak);
  });

  it("shows only an allowed code even when a stored value is not one (a damaged or edited record)", async () => {
    const { id, studentId } = await queued();
    await prisma.emailDelivery.update({ where: { id }, data: { lastError: `raw provider text for student@example.org ${FAKE_KEY}` } });
    await prisma.emailAttempt.create({ data: { deliveryId: id, attemptNo: 1, at: new Date(T0), success: false, error: `<html>502</html> Bearer ${FAKE_KEY}`, manual: false } });

    const list = await listEmailDeliveries("admin-2", studentId);
    expect(list[0]!.lastError).toBe("ERROR");
    expect(list[0]!.attemptsLog[0]!.error).toBe("ERROR");
    const activity = await listStudentActivities("admin-2", studentId, parseActivityQuery({}));
    const withEmail = activity.rows.find((row) => row.email);
    expect(withEmail?.email?.lastError).toBe("ERROR");
    for (const leak of LEAKS) expect(JSON.stringify([list, activity]), leak).not.toContain(leak);
  });

  it("keeps a good code as it is", async () => {
    const { id, studentId } = await queued();
    const { provider } = scripted(() => ({ ok: false, error: "HTTP_429" }));
    await attemptDelivery(id, { provider, ...at(T0) });
    expect((await listEmailDeliveries("admin-1", studentId))[0]).toMatchObject({ lastError: "HTTP_429", attemptsLog: [{ error: "HTTP_429" }] });
  });
});

describe("the engine writes each email by the kind of its stored payload", () => {
  /** A password reset, which queues its own notice email. */
  async function resetEmail() {
    const created = await createStudent("admin-1", { type: "EXTERNAL", name: "Sok Dara", email: "reset@example.com" });
    const { emailDeliveryId } = await resetStudentPassword("admin-1", created.id, at(T0));
    return { studentId: created.id, id: emailDeliveryId };
  }

  it("sends the suspension notice for a suspension and the reset notice for a reset, each under its own key", async () => {
    const suspension = await queued("susp@example.com");
    const reset = await resetEmail();
    const { provider, calls } = scripted(() => ({ ok: true }));
    expect(await processDueEmails({ provider, ...at("2026-11-20T03:00:00.000Z") })).toEqual({ attempted: 2, sent: 2 });

    const bySubject = (pattern: RegExp) => calls.filter((c) => pattern.test(c.subject));
    expect(bySubject(/account was suspended/i)).toHaveLength(1);
    expect(bySubject(/password was reset/i)).toHaveLength(1);
    expect(bySubject(/password was reset/i)[0]!.to).toBe("reset@example.com");
    expect(bySubject(/password was reset/i)[0]!.text).toContain("never sends a password");
    expect(new Set(calls.map((c) => c.idempotencyKey))).toEqual(new Set([`${suspension.id}-1`, `${reset.id}-1`]));

    const kinds = [...(await listEmailDeliveries("admin-1", suspension.studentId)), ...(await listEmailDeliveries("admin-1", reset.studentId))].map((d) => d.kind).sort();
    expect(kinds).toEqual(["ACCOUNT_SUSPENDED", "PASSWORD_RESET"]);
  });

  it("records an unreadable or unknown payload as a failed attempt, without sending, and follows the normal schedule", async () => {
    const { id, studentId } = await queued();
    await prisma.emailDelivery.update({ where: { id }, data: { payload: { kind: "MARKETING", studentName: "Sok Dara" } } });
    const { provider, calls } = scripted(() => ({ ok: true }));
    expect(await attemptDelivery(id, { provider, ...at(T0) })).toBe("RETRYING");
    expect(calls).toHaveLength(0);
    expect(await state(id)).toMatchObject({ status: "RETRYING", lastError: "INVALID_PAYLOAD", nextAttemptAt: new Date("2026-11-20T03:01:00.000Z") });
    expect((await listEmailDeliveries("admin-1", studentId))[0]!.kind).toBe("UNKNOWN");
  });

  it("refuses a recipient that is not one plain address, without sending", async () => {
    const { id } = await queued();
    await prisma.emailDelivery.update({ where: { id }, data: { toEmail: "dara@example.com\nBcc: someone@example.org" } });
    const { provider, calls } = scripted(() => ({ ok: true }));
    expect(await attemptDelivery(id, { provider, ...at(T0) })).toBe("RETRYING");
    expect(calls).toHaveLength(0);
    expect(await state(id)).toMatchObject({ lastError: "INVALID_RECIPIENT" });
  });
});

describe("the retry schedule and the manual retry are exactly as before", () => {
  it("the whole timeline: now, +1 minute, +5 minutes, FAILED, then a manual retry with a one-minute cooldown by any administrator", async () => {
    const { id } = await queued();
    const { provider, calls } = scripted(() => ({ ok: false, error: "HTTP_500" }));

    expect(await processDueEmails({ provider, ...at("2026-11-20T03:00:00.000Z") })).toEqual({ attempted: 1, sent: 0 });
    expect(await processDueEmails({ provider, ...at("2026-11-20T03:00:59.000Z") })).toEqual({ attempted: 0, sent: 0 });
    expect(await processDueEmails({ provider, ...at("2026-11-20T03:01:00.000Z") })).toEqual({ attempted: 1, sent: 0 });
    expect(await processDueEmails({ provider, ...at("2026-11-20T03:05:59.000Z") })).toEqual({ attempted: 0, sent: 0 });
    expect(await processDueEmails({ provider, ...at("2026-11-20T03:06:00.000Z") })).toEqual({ attempted: 1, sent: 0 });
    expect(await state(id)).toMatchObject({ status: "FAILED", attempts: 3, nextAttemptAt: null });
    expect(await processDueEmails({ provider, ...at("2026-11-21T03:00:00.000Z") })).toEqual({ attempted: 0, sent: 0 }); // never again by itself
    expect(calls).toHaveLength(3);

    await expect(retryEmailDelivery("admin-2", id, { provider, ...at("2026-11-20T03:06:59.000Z") })).rejects.toMatchObject({ code: "EMAIL_COOLDOWN" });
    await expect(retryEmailDelivery("ghost", id, { provider, ...at("2026-11-20T03:07:00.000Z") })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(await retryEmailDelivery("admin-2", id, { provider: scripted(() => ({ ok: true })).provider, ...at("2026-11-20T03:07:00.000Z") })).toBe("SENT");
    expect((await attempts(id)).at(-1)).toMatchObject({ attemptNo: 4, success: true, manual: true, actorId: "admin-2" });
  });

  it("a suspension is not affected by any of this: the account stays suspended and its sessions are gone", async () => {
    const { id, studentId } = await queued();
    const { provider } = scripted(() => {
      throw new Error("provider down");
    });
    await attemptDelivery(id, { provider, ...at(T0) });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: studentId } })).accountStatus).toBe("SUSPENDED");
    expect(await prisma.session.count({ where: { userId: studentId } })).toBe(0);
    expect(await prisma.studentActivity.count({ where: { studentId, type: "ACCOUNT_SUSPENDED" } })).toBe(1);
  });
});
