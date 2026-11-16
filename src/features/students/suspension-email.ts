import type { Prisma } from "@/generated/prisma/client";
import type { SUSPEND_REASONS } from "./schemas";

// The suspension email: what it says (Khmer and English together), built from a small stored payload. Pure (no
// database, no framework, no environment), so the wording is easy to test. The payload and the message never contain a
// password, a token or any other secret, and never the administrator's private note.

export type SuspendReason = (typeof SUSPEND_REASONS)[number];

const REASON_LABELS: Record<SuspendReason, { en: string; km: string }> = {
  STUDENT_REQUEST: { en: "Student request", km: "សំណើរបស់និស្សិត" },
  POLICY_VIOLATION: { en: "Policy violation", km: "ការរំលោភគោលការណ៍" },
  DISCIPLINARY_ACTION: { en: "Disciplinary action", km: "វិធានការវិន័យ" },
  ADMINISTRATIVE_ISSUE: { en: "Administrative issue", km: "បញ្ហារដ្ឋបាល" },
  OTHER: { en: "Other", km: "ផ្សេងៗ" },
};

export interface SuspensionPayload {
  kind: "ACCOUNT_SUSPENDED";
  studentName: string;
  studentCode: string | null;
  reason: string;
  /** ISO text of the moment the account was suspended. */
  suspendedAt: string;
}

export function buildSuspensionPayload(input: { name: string; studentCode: string | null; reason: string; suspendedAt: Date }): Prisma.InputJsonObject {
  const payload: SuspensionPayload = {
    kind: "ACCOUNT_SUSPENDED",
    studentName: input.name,
    studentCode: input.studentCode,
    reason: input.reason,
    suspendedAt: input.suspendedAt.toISOString(),
  };
  return { ...payload };
}

/** Reads a stored payload back, refusing anything that is not a suspension payload. */
export function parseSuspensionPayload(value: unknown): SuspensionPayload {
  const v = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  if (v.kind !== "ACCOUNT_SUSPENDED" || typeof v.studentName !== "string" || typeof v.reason !== "string" || typeof v.suspendedAt !== "string") {
    throw new Error("not a suspension email payload");
  }
  return {
    kind: "ACCOUNT_SUSPENDED",
    studentName: v.studentName,
    studentCode: typeof v.studentCode === "string" ? v.studentCode : null,
    reason: v.reason,
    suspendedAt: v.suspendedAt,
  };
}

/** The reason as text; an unknown stored key is shown as it is, never hidden. */
export function reasonLabel(reason: string): { en: string; km: string } {
  return REASON_LABELS[reason as SuspendReason] ?? { en: reason, km: reason };
}

const TIME_ZONE = "Asia/Phnom_Penh";

/** The date and time in Cambodia time, in the given language. */
export function formatSuspensionTime(iso: string, language: "en" | "km"): string {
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

export interface RenderedEmail {
  subject: string;
  text: string;
  html: string;
}

const escapeHtml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** The bilingual suspension email. `contact` is the administration's contact text (an address, a phone, an office). */
export function renderSuspensionEmail(payload: SuspensionPayload, contact: string): RenderedEmail {
  const reason = reasonLabel(payload.reason);
  const id = payload.studentCode ?? "-";
  const subject = "Your EduSchedule account was suspended | គណនី EduSchedule របស់អ្នកត្រូវបានផ្អាក";

  const km = [
    `សួស្តី ${payload.studentName}`,
    "",
    "គណនី EduSchedule របស់អ្នកត្រូវបានផ្អាក។",
    `លេខសម្គាល់និស្សិត៖ ${id}`,
    "ស្ថានភាព៖ ត្រូវបានផ្អាក",
    `មូលហេតុ៖ ${reason.km}`,
    `កាលបរិច្ឆេទ និងម៉ោង៖ ${formatSuspensionTime(payload.suspendedAt, "km")}`,
    `បើមានសំណួរ សូមទាក់ទង៖ ${contact}`,
  ];
  const en = [
    `Hello ${payload.studentName},`,
    "",
    "Your EduSchedule account has been suspended.",
    `Student ID: ${id}`,
    "Status: Suspended",
    `Reason: ${reason.en}`,
    `Date and time: ${formatSuspensionTime(payload.suspendedAt, "en")}`,
    `If you have questions, please contact: ${contact}`,
  ];

  const text = [...km, "", "----------------", "", ...en, ""].join("\n");
  const block = (lines: string[]) => lines.map((line) => (line === "" ? "<br>" : `<p style="margin:0 0 6px">${escapeHtml(line)}</p>`)).join("");
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#111">${block(km)}<hr style="margin:16px 0;border:0;border-top:1px solid #ccc">${block(en)}</div>`;
  return { subject, text, html };
}
