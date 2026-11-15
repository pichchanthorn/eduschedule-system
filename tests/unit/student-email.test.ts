import { describe, expect, it, vi } from "vitest";
import { AUTOMATIC_ATTEMPTS, MANUAL_COOLDOWN_MS, manualRetryAvailableAt, nextAfterFailure } from "@/features/students/email-schedule";
import {
  buildSuspensionPayload,
  formatSuspensionTime,
  parseSuspensionPayload,
  reasonLabel,
  renderSuspensionEmail,
} from "@/features/students/suspension-email";
import { createResendProvider, noEmailProvider } from "@/server/email/provider";

vi.mock("server-only", () => ({}));

const T = new Date("2026-11-20T03:00:00.000Z");

describe("when the suspension email is tried again", () => {
  it("makes three automatic attempts: now, then after 1 minute, then after 5 minutes, then it is FAILED", () => {
    expect(AUTOMATIC_ATTEMPTS).toBe(3);
    expect(nextAfterFailure(1, false, T)).toEqual({ status: "RETRYING", nextAttemptAt: new Date(T.getTime() + 60_000) });
    expect(nextAfterFailure(2, false, T)).toEqual({ status: "RETRYING", nextAttemptAt: new Date(T.getTime() + 5 * 60_000) });
    expect(nextAfterFailure(3, false, T)).toEqual({ status: "FAILED", nextAttemptAt: null });
  });

  it("a failed manual attempt stays FAILED and schedules nothing", () => {
    for (const attemptNo of [1, 2, 3, 4, 9]) expect(nextAfterFailure(attemptNo, true, T)).toEqual({ status: "FAILED", nextAttemptAt: null });
  });

  it("a manual retry has a one-minute cooldown after the last attempt", () => {
    expect(MANUAL_COOLDOWN_MS).toBe(60_000);
    expect(manualRetryAvailableAt(T)).toEqual(new Date(T.getTime() + 60_000));
    expect(manualRetryAvailableAt(null)).toBeNull();
  });
});

describe("the suspension email", () => {
  const payload = parseSuspensionPayload(
    buildSuspensionPayload({ name: "Sok Dara", studentCode: "BBU-001", reason: "POLICY_VIOLATION", suspendedAt: T }),
  );
  const email = renderSuspensionEmail(payload, "admin@example.com");

  it("is in Khmer and English, and carries the name, student ID, status, reason, date and time, and contact", () => {
    for (const part of ["Sok Dara", "BBU-001", "Suspended", "Policy violation", "admin@example.com", "ត្រូវបានផ្អាក", "ការរំលោភគោលការណ៍"]) {
      expect(email.text, part).toContain(part);
    }
    expect(email.text).toContain("10:00"); // 03:00 UTC is 10:00 in Phnom Penh
    expect(email.text).toContain("2026");
    expect(email.subject).toMatch(/suspended/i);
    expect(email.subject).toMatch(/[ក-៿]/);
    expect(email.text.indexOf("សួស្តី")).toBeLessThan(email.text.indexOf("Hello"));
  });

  it("never contains a password, a token or a hash, and the payload has no such field", () => {
    const stored = JSON.stringify(buildSuspensionPayload({ name: "A", studentCode: null, reason: "OTHER", suspendedAt: T }));
    expect(stored).not.toMatch(/pass(word)?|secret|token|hash/i);
    expect(email.text + email.html).not.toMatch(/password|secret|token/i);
  });

  it("escapes what it puts in the HTML part", () => {
    const hostile = renderSuspensionEmail({ ...payload, studentName: '<script>alert("x")</script>' }, "a&b");
    expect(hostile.html).not.toContain("<script>");
    expect(hostile.html).toContain("&lt;script&gt;");
    expect(hostile.html).toContain("a&amp;b");
  });

  it("shows a reason it does not know as it is, and refuses a payload that is not a suspension", () => {
    expect(reasonLabel("SOMETHING_NEW")).toEqual({ en: "SOMETHING_NEW", km: "SOMETHING_NEW" });
    expect(() => parseSuspensionPayload({ kind: "OTHER" })).toThrow();
    expect(() => parseSuspensionPayload(null)).toThrow();
  });

  it("writes the time in Cambodia time in both languages", () => {
    expect(formatSuspensionTime(T.toISOString(), "en")).toContain("Phnom Penh time");
    expect(formatSuspensionTime(T.toISOString(), "km")).toMatch(/[ក-៿]/);
    expect(formatSuspensionTime("not a date", "en")).toBe("not a date");
  });
});

describe("email providers never pretend", () => {
  const message = { to: "a@example.com", subject: "s", text: "t", html: "h", idempotencyKey: "k-1" };

  it("with nothing configured, a send fails with a clear code", async () => {
    expect(await noEmailProvider.send(message)).toEqual({ ok: false, error: "EMAIL_NOT_CONFIGURED" });
  });

  it("the Resend provider reports success only for a 2xx answer, and keeps only the status number of a failure", async () => {
    const ok = createResendProvider({ apiKey: "k", from: "f" }, (async () => new Response("{}", { status: 200 })) as typeof fetch);
    expect(await ok.send(message)).toEqual({ ok: true });
    const refused = createResendProvider({ apiKey: "k", from: "f" }, (async () => new Response("a@example.com is invalid", { status: 422 })) as typeof fetch);
    expect(await refused.send(message)).toEqual({ ok: false, error: "HTTP_422" });
    const down = createResendProvider({ apiKey: "k", from: "f" }, (async () => {
      throw new Error("connect ECONNREFUSED secret-host");
    }) as typeof fetch);
    expect(await down.send(message)).toEqual({ ok: false, error: "NETWORK" });
  });

  it("sends the key only as a bearer header and passes the idempotency key", async () => {
    const seen: { headers: Record<string, string>; body: string }[] = [];
    const provider = createResendProvider({ apiKey: "secret-key", from: "EduSchedule <no-reply@example.com>" }, (async (_url: unknown, init: RequestInit) => {
      seen.push({ headers: init.headers as Record<string, string>, body: String(init.body) });
      return new Response("{}", { status: 200 });
    }) as unknown as typeof fetch);
    await provider.send(message);
    expect(seen[0]!.headers.Authorization).toBe("Bearer secret-key");
    expect(seen[0]!.headers["Idempotency-Key"]).toBe("k-1");
    expect(seen[0]!.body).not.toContain("secret-key");
  });
});
