import { describe, expect, it, vi } from "vitest";
import { isDeliverableRecipient, parseEmailSender, validateEmailConfig, type EmailConfigInput } from "@/server/email/config";
import { parseEnv } from "@/lib/env";
import { emailStatusOf } from "@/server/email/status";

vi.mock("server-only", () => ({}));

const KEY = "re_test_0123456789abcdefghijklmnop";
const BASE_ENV = {
  DATABASE_URL: "postgresql://user:pw@localhost:5432/db",
  BETTER_AUTH_SECRET: "x".repeat(40),
  BETTER_AUTH_URL: "http://localhost:3000",
};
const RESEND_ENV = { EMAIL_PROVIDER: "resend", EMAIL_FROM: "EduSchedule <no-reply@mail.example.org>", RESEND_API_KEY: KEY, SUPPORT_CONTACT: "office@example.org" };

const input = (over: Partial<EmailConfigInput> = {}): EmailConfigInput => ({
  provider: undefined,
  from: undefined,
  apiKey: undefined,
  supportContact: undefined,
  production: false,
  building: false,
  ...over,
});

describe("the sender setting", () => {
  it("reads a plain address and a display name with an address", () => {
    expect(parseEmailSender("no-reply@mail.example.org")).toEqual({ name: null, address: "no-reply@mail.example.org" });
    expect(parseEmailSender("  EduSchedule <no-reply@mail.example.org> ")).toEqual({ name: "EduSchedule", address: "no-reply@mail.example.org" });
  });

  it("refuses anything that is not one address", () => {
    for (const bad of ["", "no-reply", "no-reply@", "@example.org", "a@b", "a b@example.org", "Name <a@example.org> <b@example.org>", "a@example.org, b@example.org", "<a@example.org", 'Na"me <a@example.org>', "a@example.org\nBcc: x@example.org", "Name\r\n <a@example.org>"]) {
      expect(parseEmailSender(bad), JSON.stringify(bad)).toBeNull();
    }
  });

  it("only treats one plain address with nothing extra as a recipient", () => {
    expect(isDeliverableRecipient("student@example.org")).toBe(true);
    for (const bad of ["", "student", "a@example.org\nBcc: x@example.org", "a@example.org,b@example.org", "Name <a@example.org>", "a b@example.org"]) expect(isDeliverableRecipient(bad), JSON.stringify(bad)).toBe(false);
  });
});

describe("the email settings", () => {
  it("development may leave EMAIL_PROVIDER unset; production must choose", () => {
    expect(validateEmailConfig(input())).toEqual([]);
    const problems = validateEmailConfig(input({ production: true }));
    expect(problems.map((p) => p.setting)).toEqual(["EMAIL_PROVIDER"]);
    expect(problems[0]!.message).toMatch(/none/);
  });

  it("the production rule is applied when the server starts, not while it is being built", () => {
    expect(validateEmailConfig(input({ production: true, building: true }))).toEqual([]);
  });

  it('"none" is a valid choice, in production too', () => {
    expect(validateEmailConfig(input({ provider: "none", production: true }))).toEqual([]);
  });

  it('"resend" needs a sender, a key and a contact, and names each one that is missing', () => {
    const problems = validateEmailConfig(input({ provider: "resend" }));
    expect(problems.map((p) => p.setting).sort()).toEqual(["EMAIL_FROM", "RESEND_API_KEY", "SUPPORT_CONTACT"]);
  });

  it('"resend" with everything valid has no problem', () => {
    expect(validateEmailConfig(input({ provider: "resend", from: "EduSchedule <no-reply@mail.example.org>", apiKey: KEY, supportContact: "office@example.org", production: true }))).toEqual([]);
  });

  it("refuses a malformed sender, a key with spaces and a contact that is not one line", () => {
    const problems = validateEmailConfig(input({ provider: "resend", from: "not an address", apiKey: "has a space in it, so it is wrong", supportContact: "line one\nline two" }));
    expect(problems.map((p) => p.setting).sort()).toEqual(["EMAIL_FROM", "RESEND_API_KEY", "SUPPORT_CONTACT"]);
  });

  it("checks the contact whenever it is set, even with email off", () => {
    expect(validateEmailConfig(input({ provider: "none", supportContact: "x" })).map((p) => p.setting)).toEqual(["SUPPORT_CONTACT"]);
    expect(validateEmailConfig(input({ provider: "none", supportContact: "office@example.org" }))).toEqual([]);
  });

  it("no message ever contains a value from the settings", () => {
    const secret = "SECRET-VALUE-THAT-MUST-NOT-APPEAR with spaces";
    const messages = validateEmailConfig(input({ provider: "resend", from: secret, apiKey: secret, supportContact: `${secret}\n` })).map((p) => p.message).join(" ");
    expect(messages).not.toContain("SECRET-VALUE");
  });
});

describe("reading the whole environment", () => {
  it("accepts a development environment with no email settings, as email off and not set", () => {
    const env = parseEnv({ ...BASE_ENV, NODE_ENV: "development" });
    expect(env.EMAIL_PROVIDER).toBeUndefined();
    expect(emailStatusOf(env)).toMatchObject({ sends: false, provider: "none", intentional: false, issue: "NOT_SET" });
  });

  it("refuses a production environment that does not choose, and names the setting", () => {
    expect(() => parseEnv({ ...BASE_ENV, NODE_ENV: "production" })).toThrow(/EMAIL_PROVIDER: must be set in production/);
  });

  it("accepts production with email switched off on purpose, and says so in the status", () => {
    const env = parseEnv({ ...BASE_ENV, NODE_ENV: "production", EMAIL_PROVIDER: "none" });
    const status = emailStatusOf(env);
    expect(status).toMatchObject({ sends: false, provider: "none", intentional: true, issue: "DISABLED_ON_PURPOSE" });
    expect(status.message).toMatch(/OFF on purpose/);
    expect(status.message).toMatch(/NOT delivered/);
  });

  it("accepts production with Resend fully configured, as email on", () => {
    const env = parseEnv({ ...BASE_ENV, NODE_ENV: "production", ...RESEND_ENV });
    expect(env.EMAIL_PROVIDER).toBe("resend");
    expect(emailStatusOf(env)).toMatchObject({ sends: true, provider: "resend", issue: null });
  });

  it("refuses an incomplete Resend setup in any environment, naming every missing setting and no value", () => {
    let message = "";
    try {
      parseEnv({ ...BASE_ENV, EMAIL_PROVIDER: "resend", RESEND_API_KEY: "short-but-secret-key-1234" });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/EMAIL_FROM: is required/);
    expect(message).toMatch(/SUPPORT_CONTACT: is required/);
    expect(message).not.toContain("short-but-secret-key");
  });

  it("refuses a provider name it does not know, in any letter case it does", () => {
    expect(() => parseEnv({ ...BASE_ENV, EMAIL_PROVIDER: "sendgrid" })).toThrow(/EMAIL_PROVIDER must be "none" or "resend"/);
    expect(parseEnv({ ...BASE_ENV, ...RESEND_ENV, EMAIL_PROVIDER: " RESEND " }).EMAIL_PROVIDER).toBe("resend");
  });

  it("does not demand the production choice while building", () => {
    expect(() => parseEnv({ ...BASE_ENV, NODE_ENV: "production", NEXT_PHASE: "phase-production-build" })).not.toThrow();
  });
});
