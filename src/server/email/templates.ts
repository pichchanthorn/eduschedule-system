import type { EmailPayload, PasswordResetEmailPayload, SuspensionEmailPayload } from "./payloads";

// The words of each email, in Khmer and English together (Khmer first, then English), as plain text AND as HTML. Pure (no
// database, no framework, no environment), so the wording is tested without any of them. Nothing here can print a
// password, a token or an administrator's private note: a template only receives what its payload holds.

export interface RenderedEmail {
  subject: string;
  text: string;
  html: string;
}

export interface TemplateContext {
  /** The administration's contact text (an address, a phone number, an office). */
  supportContact: string;
}

type Language = "km" | "en";
/** A sentence, a "Label: value" line, or a blank line. */
type Line = { text: string } | { label: string; value: string } | "gap";

const sentence = (text: string): Line => ({ text });
const fact = (label: string, value: string): Line => ({ label, value });
const GAP: Line = "gap";

const SUSPENSION_REASONS: Record<string, { en: string; km: string }> = {
  STUDENT_REQUEST: { en: "Student request", km: "សំណើរបស់និស្សិត" },
  POLICY_VIOLATION: { en: "Policy violation", km: "ការរំលោភគោលការណ៍" },
  DISCIPLINARY_ACTION: { en: "Disciplinary action", km: "វិធានការវិន័យ" },
  ADMINISTRATIVE_ISSUE: { en: "Administrative issue", km: "បញ្ហារដ្ឋបាល" },
  OTHER: { en: "Other", km: "ផ្សេងៗ" },
};

/** The suspension reason as words. An unknown stored key is shown as it is, never hidden. */
export function reasonLabel(reason: string): { en: string; km: string } {
  return SUSPENSION_REASONS[reason] ?? { en: reason, km: reason };
}

/** Every suspension reason key the templates can word (a test keeps this in step with the reasons an administrator can choose). */
export const KNOWN_SUSPENSION_REASONS = Object.keys(SUSPENSION_REASONS);

const TIME_ZONE = "Asia/Phnom_Penh";

/** The date and time in Cambodia time, in the given language. */
export function formatEmailTime(iso: string, language: Language): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const formatted = new Intl.DateTimeFormat(language === "km" ? "km-KH" : "en-GB", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
  return language === "km" ? `${formatted} (ម៉ោងនៅភ្នំពេញ)` : `${formatted} (Phnom Penh time)`;
}

const escapeHtml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const COLON: Record<Language, string> = { km: "៖ ", en: ": " };

function toText(lines: Line[], language: Language): string[] {
  return lines.map((line) => (line === "gap" ? "" : "text" in line ? line.text : `${line.label}${COLON[language]}${line.value}`));
}

function toHtml(lines: Line[], language: Language): string {
  const body = lines
    .map((line) => {
      if (line === "gap") return '<div style="height:8px"></div>';
      const inner = "text" in line ? escapeHtml(line.text) : `<strong>${escapeHtml(line.label)}${COLON[language].trimEnd()}</strong> ${escapeHtml(line.value)}`;
      return `<p style="margin:0 0 6px">${inner}</p>`;
    })
    .join("");
  return `<div lang="${language}">${body}</div>`;
}

/** Joins the Khmer and the English message into one email: the subject, a plain-text body and an HTML body. */
function compose(subject: string, km: Line[], en: Line[]): RenderedEmail {
  // A subject is one line, whatever it is made of.
  const oneLine = subject.replace(/[\r\n]+/g, " ").trim();
  const text = [...toText(km, "km"), "", "----------------", "", ...toText(en, "en"), ""].join("\n");
  const html =
    '<div style="font-family:\'Noto Sans Khmer\',\'Khmer OS\',Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#111">' +
    toHtml(km, "km") +
    '<hr style="margin:16px 0;border:0;border-top:1px solid #ccc">' +
    toHtml(en, "en") +
    "</div>";
  return { subject: oneLine, text, html };
}

function suspensionEmail(payload: SuspensionEmailPayload, ctx: TemplateContext): RenderedEmail {
  const reason = reasonLabel(payload.reason);
  // The system ID; an email queued before system IDs existed still shows the ID the student had then.
  const id = payload.systemStudentId ?? payload.studentCode ?? "-";
  return compose(
    "Your EduSchedule account was suspended | គណនី EduSchedule របស់អ្នកត្រូវបានផ្អាក",
    [
      sentence(`សួស្តី ${payload.studentName}`),
      GAP,
      sentence("គណនី EduSchedule របស់អ្នកត្រូវបានផ្អាក។"),
      fact("លេខសម្គាល់និស្សិត", id),
      fact("ស្ថានភាព", "ត្រូវបានផ្អាក"),
      fact("មូលហេតុ", reason.km),
      fact("កាលបរិច្ឆេទ និងម៉ោង", formatEmailTime(payload.suspendedAt, "km")),
      GAP,
      sentence("សូមទាក់ទងការិយាល័យរដ្ឋបាលរបស់សាកលវិទ្យាល័យ ហើយប្រាប់លេខសម្គាល់និស្សិតរបស់អ្នក ដើម្បីឱ្យយើងអាចជួយអ្នកបាន។"),
      fact("បើមានសំណួរ សូមទាក់ទង", ctx.supportContact),
    ],
    [
      sentence(`Hello ${payload.studentName},`),
      GAP,
      sentence("Your EduSchedule account has been suspended."),
      fact("Student ID", id),
      fact("Status", "Suspended"),
      fact("Reason", reason.en),
      fact("Date and time", formatEmailTime(payload.suspendedAt, "en")),
      GAP,
      sentence("Please contact the university administration office and quote your Student ID, so that we can help you."),
      fact("If you have questions, please contact", ctx.supportContact),
    ],
  );
}

/**
 * The password-reset notice. It deliberately does NOT contain the new password, or any link: the temporary password is
 * shown once to the administrator, who gives it to the student directly, and it is never stored, so it cannot be sent from
 * here. The email tells the student what happened, what to do, and whom to contact if it was not expected.
 */
function passwordResetEmail(payload: PasswordResetEmailPayload, ctx: TemplateContext): RenderedEmail {
  // The system ID; an email queued before system IDs existed still shows the ID the student had then.
  const id = payload.systemStudentId ?? payload.studentCode ?? "-";
  return compose(
    "Your EduSchedule password was reset | ពាក្យសម្ងាត់ EduSchedule របស់អ្នកត្រូវបានកំណត់ឡើងវិញ",
    [
      sentence(`សួស្តី ${payload.studentName}`),
      GAP,
      sentence("អ្នកគ្រប់គ្រងបានកំណត់ពាក្យសម្ងាត់គណនី EduSchedule របស់អ្នកឡើងវិញ។"),
      fact("លេខសម្គាល់និស្សិត", id),
      fact("កាលបរិច្ឆេទ និងម៉ោង", formatEmailTime(payload.resetAt, "km")),
      GAP,
      sentence("ឧបករណ៍ទាំងអស់របស់អ្នកត្រូវបានចាកចេញពីគណនី។"),
      sentence("ដើម្បីចូលគណនី សូមប្រើពាក្យសម្ងាត់បណ្តោះអាសន្នដែលអ្នកគ្រប់គ្រងបានប្រគល់ឱ្យអ្នកដោយផ្ទាល់។ បន្ទាប់មក អ្នកនឹងត្រូវជ្រើសរើសពាក្យសម្ងាត់ថ្មី។"),
      sentence("EduSchedule មិនដែលផ្ញើពាក្យសម្ងាត់ ឬតំណភ្ជាប់ចូលគណនីតាមអ៊ីមែលឡើយ។"),
      GAP,
      fact("បើអ្នកមិនបានរំពឹងទុកការផ្លាស់ប្តូរនេះ សូមទាក់ទងភ្លាមៗ", ctx.supportContact),
    ],
    [
      sentence(`Hello ${payload.studentName},`),
      GAP,
      sentence("An administrator has reset the password of your EduSchedule account."),
      fact("Student ID", id),
      fact("Date and time", formatEmailTime(payload.resetAt, "en")),
      GAP,
      sentence("All your devices were signed out."),
      sentence("To sign in, use the temporary password that the administrator gave you in person. You will then be asked to choose a new password."),
      sentence("EduSchedule never sends a password or a sign-in link by email."),
      GAP,
      fact("If you did not expect this change, please contact us right away", ctx.supportContact),
    ],
  );
}

/**
 * The code that proves a school address. It is written and sent at once and never stored, so it is not one of the stored payloads.
 * It names nobody: the name on an account is typed by its owner, and this goes to a mailbox that may be somebody else's.
 */
export function schoolEmailCode(input: { code: string; minutes: number }, ctx: TemplateContext): RenderedEmail {
  return compose(
    "Your EduSchedule verification code | លេខកូដផ្ទៀងផ្ទាត់ EduSchedule របស់អ្នក",
    [
      sentence("សូមបញ្ចូលលេខកូដនេះក្នុង EduSchedule ដើម្បីផ្ទៀងផ្ទាត់ថាអ្នកជានិស្សិត BBU។"),
      GAP,
      fact("លេខកូដ", input.code),
      GAP,
      sentence(`លេខកូដនេះប្រើបានក្នុងរយៈពេល ${input.minutes} នាទី។ សូមកុំប្រាប់លេខកូដនេះដល់អ្នកណាម្នាក់។`),
      sentence("បើអ្នកមិនបានស្នើសុំលេខកូដនេះទេ សូមកុំអើពើនឹងអ៊ីមែលនេះ។"),
      fact("បើមានសំណួរ សូមទាក់ទង", ctx.supportContact),
    ],
    [
      sentence("Enter this code in EduSchedule to verify that you are a BBU student."),
      GAP,
      fact("Code", input.code),
      GAP,
      sentence(`The code works for ${input.minutes} minutes. Do not share it with anybody.`),
      sentence("If you did not ask for this code, you can ignore this email."),
      fact("If you have questions, please contact", ctx.supportContact),
    ],
  );
}

/** Writes the email for a payload. The switch is exhaustive: a new kind does not compile until it has a template. */
export function renderEmail(payload: EmailPayload, ctx: TemplateContext): RenderedEmail {
  switch (payload.kind) {
    case "ACCOUNT_SUSPENDED":
      return suspensionEmail(payload, ctx);
    case "PASSWORD_RESET":
      return passwordResetEmail(payload, ctx);
  }
}
