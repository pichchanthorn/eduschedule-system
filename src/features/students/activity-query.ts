// Reading the activity log's search and filters from a page address, and the text/CSV helpers around them. Pure (no
// database, no framework), so every rule here is tested on its own.

export const ACTIVITY_TYPES = [
  "STUDENT_CREATED",
  "PROFILE_UPDATED",
  "DEPARTMENT_CHANGED",
  "PASSWORD_RESET",
  "SESSION_REVOKED",
  "ACCOUNT_SUSPENDED",
  "ACCOUNT_REACTIVATED",
  "REGISTRATION_ADDED",
  "REGISTRATION_CANCELLED",
  "SECTION_CHANGED",
] as const;
export type ActivityTypeName = (typeof ACTIVITY_TYPES)[number];

export const ACTIVITY_PAGE_SIZES = [10, 25, 50] as const;
export const ACTIVITY_DEFAULT_PAGE_SIZE = 25;
export const ACTIVITY_SEARCH_MAX = 100;

export interface ActivityQuery {
  /** Searches the student's name, student ID and email, the name of who did it, and the reason. */
  q: string;
  type: ActivityTypeName | null;
  /** The user id of who did it: an administrator, or a student for their own registrations. */
  admin: string | null;
  /** A student's user id. */
  student: string | null;
  /** Dates (YYYY-MM-DD) in Cambodia time, both ends included. */
  from: string | null;
  to: string | null;
  page: number;
  pageSize: number;
}

type Raw = Record<string, string | string[] | undefined>;

const first = (value: string | string[] | undefined): string => (Array.isArray(value) ? (value[0] ?? "") : (value ?? "")).trim();

/** A real calendar date written as YYYY-MM-DD, or null. */
export function parseDay(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : null;
}

const ID = /^[A-Za-z0-9_-]{1,100}$/;

/** Anything unknown or invalid falls back to a safe default: a hand-edited address never causes an error. */
export function parseActivityQuery(raw: Raw): ActivityQuery {
  const type = first(raw.type);
  const size = Number(first(raw.pageSize));
  const page = Number.parseInt(first(raw.page), 10);
  let from = parseDay(first(raw.from));
  let to = parseDay(first(raw.to));
  if (from && to && from > to) [from, to] = [to, from];
  const admin = first(raw.admin);
  const student = first(raw.student);
  return {
    q: first(raw.q).slice(0, ACTIVITY_SEARCH_MAX),
    type: (ACTIVITY_TYPES as readonly string[]).includes(type) ? (type as ActivityTypeName) : null,
    admin: ID.test(admin) ? admin : null,
    student: ID.test(student) ? student : null,
    from,
    to,
    page: Number.isInteger(page) && page >= 1 ? Math.min(page, 100_000) : 1,
    pageSize: (ACTIVITY_PAGE_SIZES as readonly number[]).includes(size) ? size : ACTIVITY_DEFAULT_PAGE_SIZE,
  };
}

/** The same filters as address text (for the Export link and for paging), without the page itself. */
export function activityQueryToParams(query: ActivityQuery): URLSearchParams {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.type) params.set("type", query.type);
  if (query.admin) params.set("admin", query.admin);
  if (query.student) params.set("student", query.student);
  if (query.from) params.set("from", query.from);
  if (query.to) params.set("to", query.to);
  return params;
}

const CAMBODIA_OFFSET = "+07:00";
const DAY_MS = 86_400_000;

/** The moments a date range covers in Cambodia time: from the start of `from` up to (not including) the day after `to`. */
export function dayRange(from: string | null, to: string | null): { gte?: Date; lt?: Date } {
  const range: { gte?: Date; lt?: Date } = {};
  if (from) range.gte = new Date(`${from}T00:00:00${CAMBODIA_OFFSET}`);
  if (to) range.lt = new Date(new Date(`${to}T00:00:00${CAMBODIA_OFFSET}`).getTime() + DAY_MS);
  return range;
}

// --- Text -----------------------------------------------------------------------------------------------------

/** What happened, in plain English (the CSV and the default text). The screens translate by type. */
export const ACTION_TEXT: Record<ActivityTypeName, string> = {
  STUDENT_CREATED: "Student account created",
  PROFILE_UPDATED: "Profile updated",
  DEPARTMENT_CHANGED: "Department changed",
  PASSWORD_RESET: "Password reset",
  SESSION_REVOKED: "Sessions revoked",
  ACCOUNT_SUSPENDED: "Account suspended",
  ACCOUNT_REACTIVATED: "Account reactivated",
  REGISTRATION_ADDED: "Registration added",
  REGISTRATION_CANCELLED: "Registration cancelled",
  SECTION_CHANGED: "Section changed",
};

/** Keys that must never be shown or exported, whatever a record holds. Also enforced when a record is written. */
const SECRET_KEY = /pass(word|phrase)?|secret|token|hash|credential|cookie|session[-_]?id|api[-_]?key/i;

/** Removes any secret-looking key at every level. A defence on the way out, in addition to the check on the way in. */
export function withoutSecrets(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutSecrets);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([key]) => !SECRET_KEY.test(key))
        .map(([key, inner]) => [key, withoutSecrets(inner)]),
    );
  }
  return value;
}

/** A record's details as one readable line: "note: x; before.sectionCode: A; after.sectionCode: B". */
export function describeDetails(details: unknown): string {
  const parts: string[] = [];
  const walk = (value: unknown, path: string) => {
    if (value === null || value === undefined) return;
    if (Array.isArray(value)) {
      parts.push(`${path}: ${value.map((v) => (typeof v === "object" ? JSON.stringify(v) : String(v))).join(", ")}`);
    } else if (typeof value === "object") {
      for (const [key, inner] of Object.entries(value as Record<string, unknown>)) walk(inner, path ? `${path}.${key}` : key);
    } else {
      parts.push(`${path}: ${String(value)}`);
    }
  };
  walk(withoutSecrets(details), "");
  return parts.join("; ");
}

// --- CSV ------------------------------------------------------------------------------------------------------

/**
 * One CSV cell. Quotes are doubled and the cell is quoted when it needs to be. A cell that a spreadsheet would run as a
 * formula (it starts with =, +, - or @, or a tab or carriage return) is made harmless with a leading apostrophe.
 */
export function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export const csvRow = (cells: readonly unknown[]): string => `${cells.map(csvCell).join(",")}\r\n`;

/** UTF-8 byte order mark, so Excel reads Khmer text correctly. */
export const CSV_BOM = "\uFEFF";

export const CSV_HEADER = ["Date/Time", "Performed By", "Role", "Student Name", "Student ID", "Activity Type", "Action", "Reason", "Details", "Legacy ID"] as const;

/** Cambodia time as "YYYY-MM-DD HH:mm:ss". */
export function formatCsvTime(date: Date): string {
  const shifted = new Date(date.getTime() + 7 * 3_600_000);
  return shifted.toISOString().slice(0, 19).replace("T", " ");
}

// --- Details a person can read ------------------------------------------------------------------------------------

/**
 * One line of an activity record's details: what it is about (`field`, a key the screen translates) and its value, or the
 * value before and after a change. Database IDs are never an item: they mean nothing to a reader.
 */
export interface DetailItem {
  field: string;
  value?: string | null;
  from?: string | null;
  to?: string | null;
}

/** The English name of each detail field (the CSV, and the screens' fallback). */
export const DETAIL_FIELD_EN: Record<string, string> = {
  department: "Department",
  studentId: "Student ID",
  studentType: "Type",
  name: "Name",
  email: "Email",
  phone: "Phone",
  gender: "Gender",
  dateOfBirth: "Date of birth",
  address: "Address",
  bbuStudentId: "BBU student ID",
  universityStudentId: "University student ID",
  course: "Course",
  section: "Section",
  term: "Term",
  source: "Made by",
  cancelledBy: "Cancelled by",
  note: "Note",
  sessions: "Sessions revoked",
  detail: "Detail",
};

type Bag = Record<string, unknown>;
const bag = (value: unknown): Bag => (value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Bag) : {});
const text = (value: unknown): string | null => {
  if (typeof value === "string") return value.trim() === "" ? null : value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return null;
};

/** Anything that is a database key, at any depth: never shown as a detail. */
const ID_KEY = /(^|\.)(id|[A-Za-z]+Id)$/;

/**
 * Turns a record's details into readable items, by what kind of record it is. For a department change that is the
 * department names as they were when it happened, so a later rename does not rewrite history. Unknown shapes fall back to
 * a plain "key: value" list, still without any ID.
 */
export function activityDetailItems(type: ActivityTypeName, details: unknown): DetailItem[] {
  const clean = bag(withoutSecrets(details));
  const items: DetailItem[] = [];
  const add = (item: DetailItem) => {
    const has = item.value != null || item.from != null || item.to != null;
    if (has) items.push(item);
  };

  switch (type) {
    case "DEPARTMENT_CHANGED":
      add({ field: "department", from: text(bag(clean.from).name), to: text(bag(clean.to).name) });
      if (items.length === 0 && (clean.from !== undefined || clean.to !== undefined)) items.push({ field: "department", from: null, to: null });
      return items;
    case "PROFILE_UPDATED": {
      for (const [field, change] of Object.entries(bag(clean.changes))) {
        const c = bag(change);
        items.push({ field, from: text(c.from), to: text(c.to) });
      }
      return items;
    }
    case "STUDENT_CREATED":
      // Records made before system IDs existed hold the ID the student had then (studentCode).
      add({ field: "studentId", value: text(clean.systemStudentId ?? clean.studentCode) });
      add({ field: "universityStudentId", value: text(clean.universityStudentId) });
      add({ field: "studentType", value: text(clean.studentType) });
      add({ field: "department", value: text(clean.departmentName) });
      return items;
    case "REGISTRATION_ADDED":
    case "REGISTRATION_CANCELLED":
      add({ field: "course", value: text(clean.courseCode) });
      add({ field: "section", value: text(clean.sectionCode) });
      add({ field: "term", value: text(clean.termCode) });
      add({ field: type === "REGISTRATION_ADDED" ? "source" : "cancelledBy", value: text(type === "REGISTRATION_ADDED" ? clean.source : clean.cancelledBy) });
      return items;
    case "SECTION_CHANGED": {
      const before = bag(clean.before);
      const after = bag(clean.after);
      add({ field: "course", value: text(after.courseCode) ?? text(before.courseCode) });
      add({ field: "section", from: text(before.sectionCode), to: text(after.sectionCode) });
      add({ field: "term", value: text(after.termCode) ?? text(before.termCode) });
      add({ field: "note", value: text(clean.note) });
      return items;
    }
    case "ACCOUNT_SUSPENDED":
    case "ACCOUNT_REACTIVATED":
      add({ field: "note", value: text(clean.note) });
      if (type === "ACCOUNT_SUSPENDED") add({ field: "sessions", value: text(clean.sessionsRevoked) });
      return items;
    case "SESSION_REVOKED":
      add({ field: "sessions", value: text(clean.sessionsRevoked) });
      return items;
    default:
      break;
  }

  // PASSWORD_RESET and any shape not known above: a plain list of what is there, minus database keys.
  const walk = (value: unknown, path: string) => {
    if (value === null || value === undefined) return;
    if (typeof value === "object" && !Array.isArray(value)) {
      for (const [key, inner] of Object.entries(value as Bag)) walk(inner, path ? `${path}.${key}` : key);
      return;
    }
    if (ID_KEY.test(path)) return;
    const shown = Array.isArray(value) ? value.map(String).join(", ") : text(value);
    if (shown) items.push({ field: "detail", value: `${path}: ${shown}` });
  };
  walk(clean, "");
  return items;
}

/** The items as one line of English text: "Department: A → B; Phone: x → y". Used by the CSV. */
export function describeItems(items: readonly DetailItem[]): string {
  return items
    .map((i) => {
      if (i.field === "detail") return i.value ?? "";
      const label = DETAIL_FIELD_EN[i.field] ?? i.field;
      if (i.from !== undefined || i.to !== undefined) return `${label}: ${i.from ?? "(none)"} → ${i.to ?? "(none)"}`;
      return `${label}: ${i.value ?? ""}`;
    })
    .filter(Boolean)
    .join("; ");
}
