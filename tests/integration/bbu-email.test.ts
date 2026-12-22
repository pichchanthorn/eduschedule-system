import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/server/db";
import type { EmailMessage, EmailProvider, SendResult } from "@/server/email/provider";
import { createAdmin, createStudent } from "../support/registration-fixtures";

// The settings are read once per copy of the modules, so the server with the feature on is a second copy of them.
type Verification = typeof import("@/features/bbu-email/verification");
let on: Verification;
let off: Verification;

beforeAll(async () => {
  off = await import("@/features/bbu-email/verification");
  vi.stubEnv("BBU_EMAIL_VERIFICATION", "on");
  vi.stubEnv("BBU_EMAIL_DOMAINS", "school.example");
  vi.resetModules();
  on = await import("@/features/bbu-email/verification");
  await on.getSchoolEmailState({ id: "nobody", role: "STUDENT", studentType: "EXTERNAL" });
});

afterAll(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

const EMAIL = "dara@school.example";
const NOW = new Date("2026-12-22T03:00:00.000Z");
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
const failsWith = (code: string) => expect.objectContaining({ name: "StudentError", code });

let inbox: EmailMessage[];
let provider: EmailProvider;
const mailbox = (result: SendResult = { ok: true }): EmailProvider => ({
  name: "fake",
  async send(message) {
    inbox.push(message);
    return result;
  },
});
const lastCode = () => /\b\d{6}\b/.exec(inbox.at(-1)!.text)![0];
const otherThan = (code: string) => (code === "111111" ? "222222" : "111111");
/** Lets the one-minute wait and the hourly limits pass: they are counted by the database's own clock. */
const forgetLimits = () => prisma.verification.deleteMany({ where: { identifier: "rate-limit" } });
const row = (userId: string) => prisma.bbuEmailVerification.findUnique({ where: { userId } });
const student = (id: string) => ({ id, role: "STUDENT", studentType: "EXTERNAL" });

beforeEach(async () => {
  inbox = [];
  provider = mailbox();
  await createAdmin();
  await createStudent("s1");
  await createStudent("s2");
});

describe("proving a school address", () => {
  it("sends a code, and the right code verifies the address for good", async () => {
    expect(await on.requestSchoolEmailCode("s1", "  Dara@School.example ", { now: NOW, provider })).toEqual({ email: EMAIL });
    expect(inbox).toHaveLength(1);
    expect(inbox[0]!.to).toBe(EMAIL);
    expect(await on.getSchoolEmailState(student("s1"), NOW)).toEqual({ pendingEmail: EMAIL, verified: null });

    expect(await on.confirmSchoolEmailCode("s1", lastCode(), { now: later(9) })).toEqual({ email: EMAIL });
    expect(await on.getSchoolEmailState(student("s1"), later(9))).toEqual({ pendingEmail: null, verified: { email: EMAIL, at: later(9) } });
    expect(await on.getVerifiedSchoolEmail("adm1", "s1")).toEqual({ email: EMAIL, at: later(9) });

    await forgetLimits();
    await expect(on.requestSchoolEmailCode("s1", "other@school.example", { now: later(10), provider })).rejects.toEqual(failsWith("BBU_EMAIL_ALREADY_VERIFIED"));
    await expect(on.confirmSchoolEmailCode("s1", lastCode(), { now: later(10) })).rejects.toEqual(failsWith("BBU_EMAIL_ALREADY_VERIFIED"));
  });

  it("changes nothing else about the account: still external, same ID", async () => {
    const before = await prisma.user.findUniqueOrThrow({ where: { id: "s1" } });
    await on.requestSchoolEmailCode("s1", EMAIL, { now: NOW, provider });
    await on.confirmSchoolEmailCode("s1", lastCode(), { now: NOW });
    expect(await prisma.user.findUniqueOrThrow({ where: { id: "s1" } })).toEqual(before);
  });

  it("stores no code, only a hash that differs between accounts", async () => {
    await on.requestSchoolEmailCode("s1", EMAIL, { now: NOW, provider });
    expect(JSON.stringify(await row("s1"))).not.toContain(lastCode());
    expect(on.hashSchoolEmailCode("k", "s1", EMAIL, "123456")).not.toBe(on.hashSchoolEmailCode("k", "s2", EMAIL, "123456"));
  });

  it("refuses an address that is not at the school, or is not an address, and sends nothing", async () => {
    for (const other of ["dara@gmail.example", "dara@mail.school.example", "dara+1@school.example"]) {
      await expect(on.requestSchoolEmailCode("s1", other, { provider })).rejects.toEqual(failsWith("BBU_EMAIL_NOT_SCHOOL"));
    }
    for (const bad of ["", "dara", "a@b@school.example", "dara@school.example\r\nBcc: x@school.example", 5, null]) {
      await expect(on.requestSchoolEmailCode("s1", bad, { provider })).rejects.toEqual(failsWith("VALIDATION"));
    }
    expect(inbox).toEqual([]);
    expect(await row("s1")).toBeNull();
  });
});

describe("a code's limits", () => {
  it("stops working after ten minutes", async () => {
    await on.requestSchoolEmailCode("s1", EMAIL, { now: NOW, provider });
    await expect(on.confirmSchoolEmailCode("s1", lastCode(), { now: later(10) })).rejects.toEqual(failsWith("BBU_CODE_EXPIRED"));
    expect(await on.getSchoolEmailState(student("s1"), later(10))).toEqual({ pendingEmail: null, verified: null });
  });

  it("allows five wrong tries, then refuses even the right code; a badly typed code is not a try", async () => {
    await on.requestSchoolEmailCode("s1", EMAIL, { now: NOW, provider });
    const code = lastCode();
    await expect(on.confirmSchoolEmailCode("s1", "12", { now: NOW })).rejects.toEqual(failsWith("VALIDATION"));
    for (let i = 0; i < 5; i++) await expect(on.confirmSchoolEmailCode("s1", otherThan(code), { now: NOW })).rejects.toEqual(failsWith("BBU_CODE_WRONG"));
    await expect(on.confirmSchoolEmailCode("s1", code, { now: NOW })).rejects.toEqual(failsWith("BBU_CODE_EXPIRED"));
  });

  it("gives parallel guesses no more than five tries", async () => {
    await on.requestSchoolEmailCode("s1", EMAIL, { now: NOW, provider });
    const wrong = otherThan(lastCode());
    const results = await Promise.allSettled(Array.from({ length: 12 }, () => on.confirmSchoolEmailCode("s1", wrong, { now: NOW })));
    const codes = results.map((r) => (r.status === "rejected" ? (r.reason as { code: string }).code : "OK"));
    expect(codes.filter((c) => c === "BBU_CODE_WRONG")).toHaveLength(5);
    expect(codes.filter((c) => c === "BBU_CODE_EXPIRED")).toHaveLength(7);
  });

  it("a new code replaces the old one", async () => {
    await on.requestSchoolEmailCode("s1", EMAIL, { now: NOW, provider });
    const first = lastCode();
    await forgetLimits();
    await on.requestSchoolEmailCode("s1", "dara2@school.example", { now: NOW, provider });
    if (first !== lastCode()) await expect(on.confirmSchoolEmailCode("s1", first, { now: NOW })).rejects.toEqual(failsWith("BBU_CODE_WRONG"));
    expect(await on.confirmSchoolEmailCode("s1", lastCode(), { now: NOW })).toEqual({ email: "dara2@school.example" });
  });

  it("works only for the account that asked", async () => {
    await on.requestSchoolEmailCode("s1", EMAIL, { now: NOW, provider });
    await expect(on.confirmSchoolEmailCode("s2", lastCode(), { now: NOW })).rejects.toEqual(failsWith("BBU_CODE_EXPIRED"));
  });

  it("asks for a minute between codes, also for parallel requests", async () => {
    const results = await Promise.allSettled(Array.from({ length: 4 }, () => on.requestSchoolEmailCode("s1", EMAIL, { now: NOW, provider })));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(inbox).toHaveLength(1);
    await expect(on.requestSchoolEmailCode("s1", EMAIL, { now: NOW, provider })).rejects.toEqual(failsWith("BBU_EMAIL_WAIT"));
  });

  it("sends one address at most five codes an hour, whichever accounts ask", async () => {
    for (let i = 0; i < 6; i++) await createStudent(`many${i}`);
    for (let i = 0; i < 5; i++) await on.requestSchoolEmailCode(`many${i}`, EMAIL, { now: NOW, provider });
    await expect(on.requestSchoolEmailCode("many5", EMAIL, { now: NOW, provider })).rejects.toEqual(failsWith("BBU_EMAIL_LIMIT"));
    expect(inbox).toHaveLength(5);
  });
});

describe("one school address, one account", () => {
  it("says so only after the second person has proved the mailbox is theirs", async () => {
    await on.requestSchoolEmailCode("s1", EMAIL, { now: NOW, provider });
    await on.confirmSchoolEmailCode("s1", lastCode(), { now: NOW });
    await on.requestSchoolEmailCode("s2", EMAIL, { now: NOW, provider });
    await expect(on.confirmSchoolEmailCode("s2", lastCode(), { now: NOW })).rejects.toEqual(failsWith("BBU_EMAIL_USED"));
    expect((await row("s2"))?.verifiedAt).toBeNull();
  });
});

describe("when the email cannot be sent", () => {
  it("says so, leaves no waiting code, and does not use up the hour", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(on.requestSchoolEmailCode("s1", EMAIL, { now: NOW, provider: mailbox({ ok: false, error: "HTTP_500" }) })).rejects.toEqual(failsWith("BBU_EMAIL_NOT_SENT"));
    expect(log.mock.calls.flat().join(" ")).not.toContain(EMAIL);
    log.mockRestore();
    expect(await row("s1")).toMatchObject({ pendingEmail: null, codeHash: null, codeExpiresAt: null });
    const counts = await prisma.verification.findMany({ where: { identifier: "rate-limit" }, select: { id: true, value: true } });
    for (const { id, value } of counts) expect(value, id).toBe(id.startsWith("rl:bbu-wait:") ? "1" : "0");
  });
});

describe("who may use it", () => {
  it("refuses administrators, BBU students, temporary passwords, suspended accounts and unknown ids", async () => {
    await createStudent("bbu", { bbuVerifiedById: "adm1" });
    await createStudent("temp", { mustChangePassword: true });
    await prisma.user.update({ where: { id: "s2" }, data: { accountStatus: "SUSPENDED", suspendedAt: NOW, suspendedById: "adm1", suspensionReason: "OTHER" } });
    for (const id of ["adm1", "bbu", "temp", "s2", "nobody"]) {
      await expect(on.requestSchoolEmailCode(id, EMAIL, { provider }), id).rejects.toEqual(failsWith("FORBIDDEN"));
      await expect(on.confirmSchoolEmailCode(id, "123456"), id).rejects.toEqual(failsWith("FORBIDDEN"));
    }
    expect(inbox).toEqual([]);
  });

  it("shows another person's verified address to administrators only", async () => {
    await expect(on.getVerifiedSchoolEmail("s2", "s1")).rejects.toEqual(failsWith("FORBIDDEN"));
  });
});

describe("while BBU_EMAIL_VERIFICATION is not on", () => {
  it("shows nothing, refuses everything, and never touches its table", async () => {
    // A site that has not run the migration has no such table: any query on it would fail here.
    await prisma.$executeRawUnsafe('ALTER TABLE "bbu_email_verification" RENAME TO "bbu_email_verification_hidden"');
    try {
      expect(await off.getSchoolEmailState(student("s1"))).toBeNull();
      expect(await off.getVerifiedSchoolEmail("adm1", "s1")).toBeNull();
      await expect(off.requestSchoolEmailCode("s1", EMAIL, { provider })).rejects.toEqual(failsWith("BBU_EMAIL_OFF"));
      await expect(off.confirmSchoolEmailCode("s1", "123456")).rejects.toEqual(failsWith("BBU_EMAIL_OFF"));
    } finally {
      await prisma.$executeRawUnsafe('ALTER TABLE "bbu_email_verification_hidden" RENAME TO "bbu_email_verification"');
    }
    expect(inbox).toEqual([]);
  });
});

describe("a production server that cannot send email", () => {
  it("keeps the feature off, and never prints a code", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("EMAIL_PROVIDER", "none");
    vi.stubEnv("BBU_EMAIL_VERIFICATION", "on");
    vi.stubEnv("BBU_EMAIL_DOMAINS", "school.example");
    vi.resetModules();
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const { schoolEmailFeature } = await import("@/features/bbu-email/settings");
    const { sendSchoolEmailCode } = await import("@/server/email/service");
    expect(schoolEmailFeature()).toEqual({ on: false, reason: "NO_EMAIL" });
    expect(await sendSchoolEmailCode({ to: EMAIL, code: "123456", minutes: 10, idempotencyKey: "k" })).toEqual({ ok: false, error: "EMAIL_NOT_CONFIGURED" });
    expect(info).not.toHaveBeenCalled();
    info.mockRestore();
  });
});
