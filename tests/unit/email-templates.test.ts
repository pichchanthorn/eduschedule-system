import { describe, expect, it } from "vitest";
import { SUSPEND_REASONS } from "@/features/students/schemas";
import {
  buildPasswordResetPayload,
  buildSuspensionPayload,
  EMAIL_KINDS,
  emailKindOf,
  parseEmailPayload,
  type EmailPayload,
  type PasswordResetEmailPayload,
  type SuspensionEmailPayload,
} from "@/server/email/payloads";
import { formatEmailTime, KNOWN_SUSPENSION_REASONS, reasonLabel, renderEmail } from "@/server/email/templates";

const T = new Date("2026-11-20T03:00:00.000Z"); // 10:00 in Phnom Penh
const CONTACT = "admin@example.com";

const suspension = parseEmailPayload(buildSuspensionPayload({ name: "Sok Dara", systemStudentId: "EDU-BBU-2026-000001", reason: "POLICY_VIOLATION", suspendedAt: T })) as SuspensionEmailPayload;
const reset = parseEmailPayload(buildPasswordResetPayload({ name: "Sok Dara", systemStudentId: "EDU-BBU-2026-000001", resetAt: T })) as PasswordResetEmailPayload;
const render = (payload: EmailPayload, contact = CONTACT) => renderEmail(payload, { supportContact: contact });

const KHMER = /[ក-៿]/;

describe("every kind of email", () => {
  it("has a template, in Khmer and English, as text and as HTML", () => {
    expect(EMAIL_KINDS).toEqual(["ACCOUNT_SUSPENDED", "PASSWORD_RESET"]);
    for (const payload of [suspension, reset]) {
      const email = render(payload);
      expect(email.subject, payload.kind).toMatch(KHMER);
      expect(email.subject, payload.kind).toMatch(/[A-Za-z]/);
      for (const part of [email.text, email.html]) {
        expect(part).toMatch(KHMER);
        expect(part).toContain("Sok Dara");
        expect(part).toContain("EDU-BBU-2026-000001");
        expect(part).toContain(CONTACT);
        expect(part).toContain("10:00"); // 03:00 UTC is 10:00 in Phnom Penh
        expect(part).toContain("2026");
      }
      // Khmer first, then English, in the text; each part is marked with its language in the HTML.
      expect(email.text.indexOf("សួស្តី")).toBeLessThan(email.text.indexOf("Hello"));
      expect(email.html).toContain('lang="km"');
      expect(email.html).toContain('lang="en"');
      expect(email.html.indexOf('lang="km"')).toBeLessThan(email.html.indexOf('lang="en"'));
    }
  });

  it("writes a subject on one line, whatever the data", () => {
    for (const payload of [suspension, reset]) expect(render(payload, "a\nb\r\nc").subject).not.toMatch(/[\r\n]/);
  });

  it("escapes everything it puts in the HTML part", () => {
    for (const payload of [suspension, reset]) {
      const hostile = render({ ...payload, studentName: '<script>alert("x")</script>' }, "a&b <i>");
      expect(hostile.html).not.toContain("<script>");
      expect(hostile.html).not.toContain("<i>");
      expect(hostile.html).toContain("&lt;script&gt;");
      expect(hostile.html).toContain("a&amp;b &lt;i&gt;");
    }
  });

  it("shows an unknown student ID as a dash, never as 'null'", () => {
    for (const payload of [suspension, reset]) {
      const email = render({ ...payload, systemStudentId: null, studentCode: null } as EmailPayload);
      expect(email.text).not.toContain("null");
      expect(email.text).toContain("-");
    }
  });
});

describe("the student ID in an email", () => {
  it("shows the EduSchedule ID of the student, in both emails and both languages", () => {
    for (const payload of [suspension, reset]) {
      const email = render(payload);
      expect(email.text).toContain("EDU-BBU-2026-000001");
      expect(email.html).toContain("EDU-BBU-2026-000001");
    }
  });

  it("still shows the ID an older, already queued email was made with, and prefers the EduSchedule ID when both exist", () => {
    const old = parseEmailPayload({ kind: "PASSWORD_RESET", studentName: "Sok Dara", studentCode: "EXT-2025-0042", resetAt: T.toISOString() }) as PasswordResetEmailPayload;
    expect(render(old).text).toContain("EXT-2025-0042");
    const both = parseEmailPayload({ kind: "PASSWORD_RESET", studentName: "Sok Dara", studentCode: "EXT-2025-0042", systemStudentId: "EDU-EXT-2025-000007", resetAt: T.toISOString() }) as PasswordResetEmailPayload;
    expect(render(both).text).toContain("EDU-EXT-2025-000007");
    expect(render(both).text).not.toContain("EXT-2025-0042");
  });

  it("never writes the old field again: new payloads carry only the EduSchedule ID", () => {
    expect(Object.keys(buildSuspensionPayload({ name: "A", systemStudentId: "EDU-EXT-2026-000001", reason: "OTHER", suspendedAt: T }))).not.toContain("studentCode");
  });
});

describe("the suspension email", () => {
  const email = render(suspension);

  it("carries the name, student ID, status, reason, date and time, the contact and what to do", () => {
    for (const part of ["Sok Dara", "EDU-BBU-2026-000001", "Status: Suspended", "Reason: Policy violation", "Date and time:", "admin@example.com", "contact the university administration office", "ត្រូវបានផ្អាក", "ការរំលោភគោលការណ៍", "ការិយាល័យរដ្ឋបាល"]) {
      expect(email.text, part).toContain(part);
    }
    expect(email.subject).toMatch(/suspended/i);
  });

  it("words every reason an administrator can choose, in both languages", () => {
    expect([...KNOWN_SUSPENSION_REASONS].sort()).toEqual([...SUSPEND_REASONS].sort());
    for (const reason of SUSPEND_REASONS) {
      const label = reasonLabel(reason);
      expect(label.en, reason).not.toBe(reason);
      expect(label.km, reason).toMatch(KHMER);
    }
  });

  it("shows a reason it does not know as it is, and never hides it", () => {
    expect(reasonLabel("SOMETHING_NEW")).toEqual({ en: "SOMETHING_NEW", km: "SOMETHING_NEW" });
    expect(render({ ...suspension, reason: "SOMETHING_NEW" }).text).toContain("Reason: SOMETHING_NEW");
  });

  it("never carries the administrator's private note, a password, a token or a hash", () => {
    const stored = JSON.stringify(buildSuspensionPayload({ name: "A", systemStudentId: null, reason: "OTHER", suspendedAt: T }));
    expect(stored).not.toMatch(/pass(word)?|secret|token|hash|note/i);
    expect(email.text + email.html).not.toMatch(/password|secret|token|hash|note/i);
  });
});

describe("the password-reset email", () => {
  const email = render(reset);

  it("says what happened, what to do, and whom to contact, in both languages", () => {
    for (const part of [
      "An administrator has reset the password",
      "All your devices were signed out.",
      "temporary password that the administrator gave you in person",
      "choose a new password",
      "did not expect this change",
      "admin@example.com",
      "អ្នកគ្រប់គ្រងបានកំណត់ពាក្យសម្ងាត់",
      "ឧបករណ៍ទាំងអស់របស់អ្នកត្រូវបានចាកចេញពីគណនី",
      "ពាក្យសម្ងាត់បណ្តោះអាសន្ន",
    ]) {
      expect(email.text, part).toContain(part);
    }
    expect(email.subject).toMatch(/password was reset/i);
  });

  it("never contains a password, a sign-in link or any URL, and the payload has no field for one", () => {
    const stored = JSON.stringify(buildPasswordResetPayload({ name: "A", systemStudentId: null, resetAt: T }));
    expect(Object.keys(JSON.parse(stored)).sort()).toEqual(["kind", "resetAt", "studentName", "systemStudentId"]);
    const everything = email.text + email.html;
    expect(everything).not.toMatch(/https?:|www\.|href|<a /i);
    // The only mentions of a password are the sentences that say none is sent.
    expect(everything).toContain("never sends a password or a sign-in link by email");
  });
});

describe("reading a stored payload back", () => {
  it("keeps only the known fields, so a stray secret in a stored payload can never be rendered", () => {
    const sneaky = { ...buildPasswordResetPayload({ name: "Sok Dara", systemStudentId: null, resetAt: T }), temporaryPassword: "Tr0ub4dor&3-SECRET", password: "SECRET2", token: "SECRET3" };
    const parsed = parseEmailPayload(sneaky);
    expect(JSON.stringify(parsed)).not.toContain("SECRET");
    const email = render(parsed);
    expect(email.text + email.html).not.toContain("SECRET");
  });

  it("refuses an unknown kind, a missing field, a bad time and something that is not an object", () => {
    for (const bad of [null, undefined, "x", 3, [], {}, { kind: "OTHER" }, { kind: "ACCOUNT_SUSPENDED", studentName: "A" }, { kind: "PASSWORD_RESET", studentName: "A", studentCode: null, resetAt: "not a time" }, { kind: "PASSWORD_RESET", studentName: "", studentCode: null, resetAt: T.toISOString() }]) {
      expect(() => parseEmailPayload(bad), JSON.stringify(bad)).toThrow("not a valid email payload");
    }
  });

  it("the refusal never repeats the data", () => {
    try {
      parseEmailPayload({ kind: "PASSWORD_RESET", studentName: "Private Person", studentCode: null, resetAt: "private-garbage" });
    } catch (error) {
      expect((error as Error).message).not.toContain("Private");
      expect((error as Error).message).not.toContain("garbage");
    }
  });

  it("names the kind of a stored payload, and UNKNOWN for one it cannot read", () => {
    expect(emailKindOf(suspension)).toBe("ACCOUNT_SUSPENDED");
    expect(emailKindOf(reset)).toBe("PASSWORD_RESET");
    for (const bad of [null, undefined, {}, { kind: "NEW_THING" }, "x"]) expect(emailKindOf(bad)).toBe("UNKNOWN");
  });
});

describe("the time in an email", () => {
  it("is written in Cambodia time, in both languages, and a bad time is shown as it is", () => {
    expect(formatEmailTime(T.toISOString(), "en")).toContain("Phnom Penh time");
    expect(formatEmailTime(T.toISOString(), "en")).toContain("10:00");
    expect(formatEmailTime(T.toISOString(), "km")).toMatch(KHMER);
    expect(formatEmailTime("not a date", "en")).toBe("not a date");
  });
});
