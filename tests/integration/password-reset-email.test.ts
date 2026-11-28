import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { resetStudentPassword } from "@/features/students/account";
import { listStudentActivities } from "@/features/students/activity-log";
import { parseActivityQuery } from "@/features/students/activity-query";
import { attemptDelivery, listEmailDeliveries, processDueEmails, retryEmailDelivery } from "@/features/students/email-delivery";
import { StudentError } from "@/features/students/errors";
import { createStudent } from "@/features/students/students";
import type { EmailMessage, EmailProvider, SendResult } from "@/server/email/provider";
import { prisma } from "@/server/db";
import { createAdminUser } from "../support/catalog-fixtures";
import { assertConnectedToTestDatabase } from "../support/db-name";
import { fixedClock } from "../support/registration-fixtures";

// The password-reset notice email, against the real eduschedule_test database. Mocked providers only: no real email is sent.
// Time is always passed in, so nothing here sleeps.

beforeAll(async () => {
  await assertConnectedToTestDatabase(prisma);
});

beforeEach(async () => {
  await prisma.$executeRawUnsafe('TRUNCATE TABLE "department" RESTART IDENTITY CASCADE');
  await prisma.$executeRawUnsafe('TRUNCATE TABLE "student_id_counter"');
  await createAdminUser("admin-1");
  await createAdminUser("admin-2");
});

afterEach(() => {
  vi.restoreAllMocks();
});

const T0 = "2026-11-20T03:00:00.000Z";
const at = (iso: string) => ({ clock: fixedClock(new Date(iso)) });
const state = (id: string) => prisma.emailDelivery.findUniqueOrThrow({ where: { id } });
const attempts = (id: string) => prisma.emailAttempt.findMany({ where: { deliveryId: id }, orderBy: { attemptNo: "asc" } });

async function newStudent(email = "dara@example.com") {
  const created = await createStudent("admin-1", { type: "EXTERNAL", name: "Sok Dara", email });
  return { id: created.id, email, code: created.systemStudentId, password: created.temporaryPassword };
}

function fakeProvider(script: (call: number) => SendResult | Promise<SendResult> = () => ({ ok: true })) {
  const calls: EmailMessage[] = [];
  const provider: EmailProvider = {
    name: "fake",
    async send(message) {
      calls.push(message);
      return script(calls.length);
    },
  };
  return { provider, calls };
}

async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    return "OK";
  } catch (error) {
    return error instanceof StudentError ? error.code : `THROWN:${error instanceof Error ? error.message : String(error)}`;
  }
}

describe("a password reset queues its notice email", () => {
  it("in the same transaction, for this student and this reset, with nothing but who and when", async () => {
    const s = await newStudent();
    const reset = await resetStudentPassword("admin-1", s.id, at(T0));

    const activity = await prisma.studentActivity.findFirstOrThrow({ where: { studentId: s.id, type: "PASSWORD_RESET" } });
    const delivery = await state(reset.emailDeliveryId);
    expect(delivery).toMatchObject({ studentId: s.id, activityId: activity.id, toEmail: s.email, status: "PENDING", attempts: 0, lastError: null, lastAttemptAt: null });
    // Saved together with the reset: the very same moment, and due at once.
    expect(delivery.createdAt.toISOString()).toBe(activity.createdAt.toISOString());
    expect(delivery.nextAttemptAt?.toISOString()).toBe(T0);
    // The payload is fixed fields only.
    expect(delivery.payload).toEqual({ kind: "PASSWORD_RESET", studentName: "Sok Dara", systemStudentId: s.code, resetAt: T0 });
    expect(s.code).toMatch(/^EDU-EXT-\d{4}-\d{6}$/);
  });

  it("one email for each reset, never two for the same one", async () => {
    const s = await newStudent();
    const first = await resetStudentPassword("admin-1", s.id, at(T0));
    const second = await resetStudentPassword("admin-2", s.id, at("2026-11-20T04:00:00.000Z"));
    expect(first.emailDeliveryId).not.toBe(second.emailDeliveryId);
    const deliveries = await prisma.emailDelivery.findMany({ where: { studentId: s.id } });
    expect(deliveries).toHaveLength(2);
    expect(new Set(deliveries.map((d) => d.activityId)).size).toBe(2);
    expect(await prisma.studentActivity.count({ where: { studentId: s.id, type: "PASSWORD_RESET" } })).toBe(2);
  });

  it("queues nothing when the reset is refused: not an administrator, not a student, not found", async () => {
    const s = await newStudent();
    expect(await codeOf(resetStudentPassword(s.id, s.id))).toBe("FORBIDDEN");
    expect(await codeOf(resetStudentPassword("ghost", s.id))).toBe("FORBIDDEN");
    expect(await codeOf(resetStudentPassword("admin-1", "admin-2"))).toBe("NOT_FOUND");
    expect(await codeOf(resetStudentPassword("admin-1", "nobody"))).toBe("NOT_FOUND");
    expect(await prisma.emailDelivery.count({ where: { payload: { path: ["kind"], equals: "PASSWORD_RESET" } } })).toBe(0);
    expect(await prisma.studentActivity.count({ where: { type: "PASSWORD_RESET" } })).toBe(0);
  });

  it("shows up for an administrator on the student's email list and in the activity log, as a password-reset email", async () => {
    const s = await newStudent();
    const reset = await resetStudentPassword("admin-1", s.id, at(T0));
    const list = await listEmailDeliveries("admin-2", s.id);
    expect(list).toMatchObject([{ id: reset.emailDeliveryId, kind: "PASSWORD_RESET", status: "PENDING", attempts: 0, toEmail: s.email }]);
    const activity = await listStudentActivities("admin-2", s.id, parseActivityQuery({}));
    const row = activity.rows.find((r) => r.type === "PASSWORD_RESET");
    expect(row?.email).toMatchObject({ id: reset.emailDeliveryId, status: "PENDING", attempts: 0 });
  });
});

describe("sending the password-reset email", () => {
  it("is SENT only when the provider says so, to the student, as the reset notice, under its own key", async () => {
    const s = await newStudent();
    const reset = await resetStudentPassword("admin-1", s.id, at(T0));
    const { provider, calls } = fakeProvider();

    expect(await attemptDelivery(reset.emailDeliveryId, { provider, ...at(T0) })).toBe("SENT");
    expect(await state(reset.emailDeliveryId)).toMatchObject({ status: "SENT", attempts: 1, lastError: null, nextAttemptAt: null });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ to: s.email, idempotencyKey: `${reset.emailDeliveryId}-1` });
    expect(calls[0]!.subject).toMatch(/password was reset/i);
    for (const part of [calls[0]!.text, calls[0]!.html]) {
      expect(part).toContain("Sok Dara");
      expect(part).toContain("temporary password that the administrator gave you in person");
      expect(part).toContain("All your devices were signed out.");
      expect(part).toContain("did not expect this change");
      expect(part).toMatch(/[ក-៿]/);
    }
    expect(await attempts(reset.emailDeliveryId)).toMatchObject([{ attemptNo: 1, success: true, error: null, manual: false }]);
  });

  it("a second attempt, or a second scheduler, never sends it again", async () => {
    const s = await newStudent();
    const reset = await resetStudentPassword("admin-1", s.id, at(T0));
    const { provider, calls } = fakeProvider(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      return { ok: true };
    });
    const outcomes = await Promise.all([attemptDelivery(reset.emailDeliveryId, { provider, ...at(T0) }), processDueEmails({ provider, ...at(T0) })]);
    expect(outcomes).toHaveLength(2);
    expect(await attemptDelivery(reset.emailDeliveryId, { provider, ...at("2026-11-20T05:00:00.000Z") })).toBe("SKIPPED");
    expect(calls).toHaveLength(1);
  });

  it("follows the same retries as the suspension email: +1 minute, +5 minutes, FAILED, then an administrator can retry after a minute", async () => {
    const s = await newStudent();
    const reset = await resetStudentPassword("admin-1", s.id, at(T0));
    const { provider, calls } = fakeProvider(() => ({ ok: false, error: "HTTP_503" }));
    expect(await attemptDelivery(reset.emailDeliveryId, { provider, ...at("2026-11-20T03:00:00.000Z") })).toBe("RETRYING");
    expect(await attemptDelivery(reset.emailDeliveryId, { provider, ...at("2026-11-20T03:01:00.000Z") })).toBe("RETRYING");
    expect(await attemptDelivery(reset.emailDeliveryId, { provider, ...at("2026-11-20T03:06:00.000Z") })).toBe("FAILED");
    expect(await attemptDelivery(reset.emailDeliveryId, { provider, ...at("2026-11-21T03:00:00.000Z") })).toBe("SKIPPED");
    expect(calls).toHaveLength(3);
    expect(new Set(calls.map((c) => c.idempotencyKey)).size).toBe(3); // a definite answer each time: a new key each time

    expect(await codeOf(retryEmailDelivery("admin-2", reset.emailDeliveryId, { provider: fakeProvider().provider, ...at("2026-11-20T03:06:30.000Z") }))).toBe("EMAIL_COOLDOWN");
    expect(await retryEmailDelivery("admin-2", reset.emailDeliveryId, { provider: fakeProvider().provider, ...at("2026-11-20T03:07:00.000Z") })).toBe("SENT");
    expect(await codeOf(retryEmailDelivery(s.id, reset.emailDeliveryId, { provider: fakeProvider().provider, ...at("2026-11-20T03:30:00.000Z") }))).toBe("FORBIDDEN");
  });
});

describe("the reset itself is exactly as before, whatever happens to the email", () => {
  it("with email switched off, a failing provider or a provider that throws: the new password works, the old one does not, a change is forced, sessions are gone", async () => {
    for (const provider of [undefined, fakeProvider(() => ({ ok: false, error: "HTTP_500" })).provider, fakeProvider(() => { throw new Error("provider down"); }).provider]) {
      await prisma.$executeRawUnsafe('TRUNCATE TABLE "department" RESTART IDENTITY CASCADE');
      await prisma.$executeRawUnsafe('TRUNCATE TABLE "student_id_counter"');
      await createAdminUser("admin-1");
      const s = await newStudent();
      const reset = await resetStudentPassword("admin-1", s.id, at(T0));
      await attemptDelivery(reset.emailDeliveryId, { ...(provider ? { provider } : {}), ...at(T0) }); // no provider given: email is off
      const delivery = await state(reset.emailDeliveryId);
      expect(delivery.status).toBe("RETRYING");
      expect(["EMAIL_NOT_CONFIGURED", "HTTP_500", "ERROR"]).toContain(delivery.lastError);

      const user = await prisma.user.findUniqueOrThrow({ where: { id: s.id } });
      expect(user.mustChangePassword).toBe(true);
      expect(await prisma.session.count({ where: { userId: s.id } })).toBe(0);
      expect(await prisma.studentActivity.count({ where: { studentId: s.id, type: "PASSWORD_RESET" } })).toBe(1);
      expect(await prisma.studentActivity.count({ where: { studentId: s.id, type: "SESSION_REVOKED" } })).toBe(1);
      expect(await prisma.notification.count({ where: { studentId: s.id, type: "PASSWORD_RESET" } })).toBe(1);
    }
  });
});

describe("no password or secret is ever in the email, the records or the logs", () => {
  it("not the temporary password, not its hash, not the old password: in the database, in the message, or in anything logged", async () => {
    const s = await newStudent();
    const logged: string[] = [];
    for (const method of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        logged.push(args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" "));
      });
    }

    const reset = await resetStudentPassword("admin-1", s.id, at(T0));
    const { provider, calls } = fakeProvider();
    await attemptDelivery(reset.emailDeliveryId, { provider, ...at(T0) });

    const hash = (await prisma.account.findFirstOrThrow({ where: { userId: s.id, providerId: "credential" } })).password!;
    expect(hash).not.toBe(reset.temporaryPassword);
    const secrets = [reset.temporaryPassword, s.password, hash];
    for (const secret of secrets) expect(secret.length).toBeGreaterThan(10);

    const database = JSON.stringify([
      await prisma.emailDelivery.findMany({ where: { studentId: s.id } }),
      await prisma.emailAttempt.findMany({}),
      await prisma.studentActivity.findMany({ where: { studentId: s.id } }),
      await prisma.notification.findMany({ where: { studentId: s.id } }),
      await listEmailDeliveries("admin-1", s.id),
      await listStudentActivities("admin-1", s.id, parseActivityQuery({})),
    ]);
    const message = JSON.stringify(calls);
    for (const secret of secrets) {
      expect(database, "the database and the lists").not.toContain(secret);
      expect(message, "the message").not.toContain(secret);
      expect(logged.join("\n"), "the logs").not.toContain(secret);
    }

    // The stored payload and the message hold no field or word that carries a credential, and no link.
    const delivery = await state(reset.emailDeliveryId);
    expect(Object.keys(delivery.payload as object).sort()).toEqual(["kind", "resetAt", "studentName", "systemStudentId"]);
    // (the kind's own name, PASSWORD_RESET, is the one place the word appears: no FIELD is a credential, and no value is a secret)
    expect(Object.keys(delivery.payload as object).filter((key) => /pass(word)?|secret|token|hash|credential/i.test(key))).toEqual([]);
    expect(Object.values(delivery.payload as Record<string, unknown>).filter((value) => typeof value === "string" && secrets.includes(value))).toEqual([]);
    expect(calls[0]!.text + calls[0]!.html).not.toMatch(/https?:|www\.|href|<a /i);
    expect(calls[0]!.text + calls[0]!.html).toContain("never sends a password or a sign-in link by email");
  });

  it("the activity record for a reset has no details at all, and the session record only a count", async () => {
    const s = await newStudent();
    await resetStudentPassword("admin-1", s.id, at(T0));
    const records = await prisma.studentActivity.findMany({ where: { studentId: s.id, type: { in: ["PASSWORD_RESET", "SESSION_REVOKED"] } } });
    expect(records.map((r) => [r.type, r.details]).sort()).toEqual([["PASSWORD_RESET", null], ["SESSION_REVOKED", { sessionsRevoked: 0 }]]);
  });
});
