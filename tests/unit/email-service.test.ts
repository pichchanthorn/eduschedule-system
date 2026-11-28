import { describe, expect, it, vi } from "vitest";
import { buildPasswordResetPayload, buildSuspensionPayload } from "@/server/email/payloads";
import { createResendProvider, noEmailProvider, type EmailMessage, type EmailProvider, type SendResult } from "@/server/email/provider";
import { safeErrorCode } from "@/server/email/errors";
import { sendEmail } from "@/server/email/service";
import { emailStatusOf } from "@/server/email/status";
import { reportEmailConfiguration } from "@/server/email/startup";

vi.mock("server-only", () => ({}));
// getEnv is read only for the status and for the default provider; these tests pass what they need, so it must not be touched.
vi.mock("@/lib/env", () => ({ getEnv: () => ({ EMAIL_PROVIDER: undefined }) }));

const T = new Date("2026-11-20T03:00:00.000Z");
const suspension = buildSuspensionPayload({ name: "Sok Dara", systemStudentId: "EDU-BBU-2026-000001", reason: "POLICY_VIOLATION", suspendedAt: T });
const reset = buildPasswordResetPayload({ name: "Sok Dara", systemStudentId: "EDU-BBU-2026-000001", resetAt: T });
const CONTACT = "office@example.org";

function fake(result: SendResult | (() => Promise<SendResult>)): EmailProvider & { sent: EmailMessage[] } {
  const sent: EmailMessage[] = [];
  return {
    name: "fake",
    sent,
    async send(message) {
      sent.push(message);
      return typeof result === "function" ? result() : result;
    },
  };
}

describe("sending an email through the central service", () => {
  it("renders the payload, sends it once, and reports success only when the provider did", async () => {
    const provider = fake({ ok: true });
    expect(await sendEmail({ to: "student@example.org", payload: suspension, idempotencyKey: "d1-1", provider, supportContact: CONTACT })).toEqual({ ok: true });
    expect(provider.sent).toHaveLength(1);
    const message = provider.sent[0]!;
    expect(message.to).toBe("student@example.org");
    expect(message.idempotencyKey).toBe("d1-1");
    expect(message.subject).toMatch(/suspended/i);
    expect(message.text).toContain("Sok Dara");
    expect(message.text).toContain(CONTACT);
    expect(message.html).toContain("<strong>");
  });

  it("sends the password-reset notice, which holds no password", async () => {
    const provider = fake({ ok: true });
    await sendEmail({ to: "student@example.org", payload: reset, idempotencyKey: "d2-1", provider, supportContact: CONTACT });
    expect(provider.sent[0]!.subject).toMatch(/password was reset/i);
    expect(provider.sent[0]!.text).toContain("never sends a password");
  });

  it("with email off, every send fails with a clear code and is never reported as sent", async () => {
    expect(await sendEmail({ to: "student@example.org", payload: suspension, idempotencyKey: "k", provider: noEmailProvider, supportContact: CONTACT })).toEqual({ ok: false, error: "EMAIL_NOT_CONFIGURED" });
  });

  it("passes a provider's failure code on, and nothing else about it", async () => {
    for (const error of ["HTTP_422", "HTTP_429", "HTTP_500", "TIMEOUT", "NETWORK"]) {
      const result = await sendEmail({ to: "student@example.org", payload: suspension, idempotencyKey: "k", provider: fake({ ok: false, error }), supportContact: CONTACT });
      expect(result, error).toEqual({ ok: false, error });
    }
  });

  it("turns an unsafe failure message into a plain ERROR: no address, key or text from a provider is ever kept", async () => {
    for (const error of ["student@example.org is not allowed", "invalid api key re_abc123", "http 500: <html>", "", "lowercase_code", "A".repeat(80)]) {
      const result = await sendEmail({ to: "student@example.org", payload: suspension, idempotencyKey: "k", provider: fake({ ok: false, error }), supportContact: CONTACT });
      expect(result, JSON.stringify(error)).toEqual({ ok: false, error: "ERROR" });
    }
  });

  it("never lets a provider that throws escape, and never keeps its message", async () => {
    const throwing: EmailProvider = {
      name: "throws",
      async send() {
        throw new Error("connect ECONNREFUSED 10.0.0.1 with key re_SECRET");
      },
    };
    expect(await sendEmail({ to: "student@example.org", payload: suspension, idempotencyKey: "k", provider: throwing, supportContact: CONTACT })).toEqual({ ok: false, error: "ERROR" });
  });

  it("refuses a damaged or unknown payload without sending", async () => {
    const provider = fake({ ok: true });
    for (const payload of [null, {}, { kind: "MARKETING" }, { ...suspension, suspendedAt: "nope" }]) {
      expect(await sendEmail({ to: "student@example.org", payload, idempotencyKey: "k", provider, supportContact: CONTACT })).toEqual({ ok: false, error: "INVALID_PAYLOAD" });
    }
    expect(provider.sent).toHaveLength(0);
  });

  it("refuses a recipient that is not one plain address, without sending", async () => {
    const provider = fake({ ok: true });
    for (const to of ["", "nobody", "a@example.org\nBcc: b@example.org", "a@example.org, b@example.org", "Name <a@example.org>"]) {
      expect(await sendEmail({ to, payload: suspension, idempotencyKey: "k", provider, supportContact: CONTACT }), JSON.stringify(to)).toEqual({ ok: false, error: "INVALID_RECIPIENT" });
    }
    expect(provider.sent).toHaveLength(0);
  });

  it("only a plain code is a safe error code", () => {
    for (const ok of ["EMAIL_NOT_CONFIGURED", "HTTP_503", "TIMEOUT", "INTERRUPTED"]) expect(safeErrorCode(ok)).toBe(ok);
    for (const bad of ["", "x", "A", "SOME_NEW_CODE", "has space", "a@b.c", 42, null, undefined, "HTTP_503\nX"]) expect(safeErrorCode(bad)).toBe("ERROR");
  });
});

describe("a real Resend request, with the network replaced", () => {
  it("is sent as one JSON request with the key only in the header, and a stored attempt key", async () => {
    const seen: { url: string; init: RequestInit }[] = [];
    const resend = createResendProvider({ apiKey: "re_secret_key_000000000", from: "EduSchedule <no-reply@mail.example.org>" }, (async (url: unknown, init: RequestInit) => {
      seen.push({ url: String(url), init });
      return new Response(JSON.stringify({ id: "msg_1" }), { status: 200 });
    }) as unknown as typeof fetch);
    expect(await sendEmail({ to: "student@example.org", payload: reset, idempotencyKey: "delivery-3", provider: resend, supportContact: CONTACT })).toEqual({ ok: true });
    expect(seen).toHaveLength(1);
    expect(seen[0]!.url).toBe("https://api.resend.com/emails");
    const body = JSON.parse(String(seen[0]!.init.body));
    expect(body).toMatchObject({ from: "EduSchedule <no-reply@mail.example.org>", to: ["student@example.org"] });
    expect(Object.keys(body).sort()).toEqual(["from", "html", "subject", "text", "to"]);
    expect(JSON.stringify(body)).not.toContain("re_secret_key");
    expect((seen[0]!.init.headers as Record<string, string>)["Idempotency-Key"]).toBe("delivery-3");
  });

  it("reports a rejected request, a dropped connection and a timeout as short codes", async () => {
    const make = (impl: () => Promise<Response>) => createResendProvider({ apiKey: "re_secret_key_000000000", from: "a@example.org" }, (async () => impl()) as unknown as typeof fetch);
    const send = (provider: EmailProvider) => sendEmail({ to: "student@example.org", payload: suspension, idempotencyKey: "k", provider, supportContact: CONTACT });
    expect(await send(make(async () => new Response("student@example.org is invalid", { status: 422 })))).toEqual({ ok: false, error: "HTTP_422" });
    expect(await send(make(async () => new Response("slow down", { status: 429 })))).toEqual({ ok: false, error: "HTTP_429" });
    expect(await send(make(async () => { throw new TypeError("fetch failed: secret-host"); }))).toEqual({ ok: false, error: "NETWORK" });
    expect(
      await send(
        make(async () => {
          const error = new Error("aborted");
          error.name = "AbortError";
          throw error;
        }),
      ),
    ).toEqual({ ok: false, error: "TIMEOUT" });
  });

  it("gives up after its time limit when the service never answers", async () => {
    vi.useFakeTimers();
    try {
      const hanging = createResendProvider({ apiKey: "re_secret_key_000000000", from: "a@example.org" }, ((_url: unknown, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal!.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
        })) as unknown as typeof fetch);
      const pending = sendEmail({ to: "student@example.org", payload: suspension, idempotencyKey: "k", provider: hanging, supportContact: CONTACT });
      await vi.advanceTimersByTimeAsync(10_001);
      expect(await pending).toEqual({ ok: false, error: "TIMEOUT" });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("the email status and the start-up report", () => {
  it("says whether email can be sent, and why not", () => {
    expect(emailStatusOf({ EMAIL_PROVIDER: "resend" })).toMatchObject({ sends: true, issue: null });
    expect(emailStatusOf({ EMAIL_PROVIDER: "none" })).toMatchObject({ sends: false, intentional: true, issue: "DISABLED_ON_PURPOSE" });
    expect(emailStatusOf({ EMAIL_PROVIDER: undefined })).toMatchObject({ sends: false, intentional: false, issue: "NOT_SET" });
  });

  it("logs a warning when email is off, and says what that means", () => {
    const log = { info: vi.fn(), warn: vi.fn() };
    const status = reportEmailConfiguration(log);
    expect(status.sends).toBe(false);
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(log.info).not.toHaveBeenCalled();
    expect(String(log.warn.mock.calls[0]![0])).toMatch(/\[email\] WARNING: .*NOT delivered/);
  });
});
