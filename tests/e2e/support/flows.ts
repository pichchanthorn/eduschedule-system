import fs from "node:fs";
import path from "node:path";
import { expect, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import pg from "pg";
import sharp from "sharp";
import { keepKhmerWordsIn } from "../../../src/i18n/khmer-words";

// Shared helpers for the Student Management browser specs (student-*.spec.ts). Nothing here is a test.
// Everything goes through the real pages; the database is only READ, to check what the pages claim, and only the
// disposable "_e2e" database is ever opened (see `db`).

export const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL!;
export const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD!;
export const ADMIN_NAME = "E2E Admin";
/** The password every test student chooses at the first sign-in (generated per run, never hard-coded). */
export const NEW_PASSWORD = process.env.E2E_BBU_NEW_PASSWORD!;
export const WRONG_PASSWORD = process.env.E2E_WRONG_PASSWORD!;
const SHOTS = process.env.E2E_SCREENSHOT_DIR;

export type Locale = "en" | "km";

// --- Messages: the same strings the pages use, so the Khmer checks never go stale ------------------------------

const messages: Record<Locale, unknown> = {
  en: JSON.parse(fs.readFileSync(path.join(process.cwd(), "messages", "en.json"), "utf8")),
  km: keepKhmerWordsIn(JSON.parse(fs.readFileSync(path.join(process.cwd(), "messages", "km.json"), "utf8"))),
};

/** `msg("km", "students.form.create")`. `{name}`-style placeholders are filled from `values`. */
export function msg(locale: Locale, key: string, values?: Record<string, string | number>): string {
  const found = key.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), messages[locale]);
  if (typeof found !== "string") throw new Error(`Missing ${locale} message "${key}"`);
  return values ? found.replace(/\{(\w+)\}/g, (_, k: string) => String(values[k])) : found;
}

export async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
}

// --- Database (read-only checks, E2E database only) -------------------------------------------------------------

/**
 * Runs `work` on a connection to the E2E database. The name must end in "_e2e" and the SERVER must report that same
 * name: a mistaken URL fails here, before any query. The session is read-only, so a check can never change data.
 */
export async function db<T>(work: (client: pg.Client) => Promise<T>): Promise<T> {
  const url = process.env.E2E_DATABASE_URL;
  if (!url) throw new Error("E2E_DATABASE_URL is not set.");
  const name = new URL(url).pathname.replace(/^\//, "");
  if (!name.endsWith("_e2e")) throw new Error(`Refusing to open "${name}": the name must end in "_e2e".`);
  const client = new pg.Client({ connectionString: url, options: "-c default_transaction_read_only=on" });
  await client.connect();
  try {
    const { rows } = await client.query<{ n: string }>("SELECT current_database() AS n");
    if (rows[0]?.n !== name) throw new Error(`Refusing to continue: the server reports "${rows[0]?.n}", not "${name}".`);
    return await work(client);
  } finally {
    await client.end();
  }
}

/**
 * Changes data in the E2E database, for a test that needs a state it cannot reach in real time (an email whose automatic
 * attempts are used up, a last attempt a minute ago). Same guards as `db`: the name must end in "_e2e" and the SERVER must
 * report it; this is never used on another database, and only by tests that say why.
 */
export async function dbWrite(sql: string, params: unknown[] = []): Promise<void> {
  const url = process.env.E2E_DATABASE_URL;
  if (!url) throw new Error("E2E_DATABASE_URL is not set.");
  const name = new URL(url).pathname.replace(/^\//, "");
  if (!name.endsWith("_e2e")) throw new Error(`Refusing to write to "${name}": the name must end in "_e2e".`);
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const { rows } = await client.query<{ n: string }>("SELECT current_database() AS n");
    if (rows[0]?.n !== name) throw new Error(`Refusing to continue: the server reports "${rows[0]?.n}", not "${name}".`);
    await client.query(sql, params);
  } finally {
    await client.end();
  }
}

export async function userByEmail(email: string) {
  return db(async (c) => {
    const { rows } = await c.query(
      `SELECT id, name, email, role::text AS role, student_type::text AS student_type, student_code, external_student_id, university_student_id, system_student_id,
              account_status::text AS account_status, must_change_password, suspension_reason, suspended_at, reactivated_at, photo_file,
              phone, gender::text AS gender, date_of_birth::text AS date_of_birth, address, department_id
         FROM "user" WHERE email = $1`,
      [email.toLowerCase()],
    );
    if (rows.length !== 1) throw new Error(`Expected one user with email ${email}, found ${rows.length}`);
    return rows[0] as {
      id: string;
      name: string;
      email: string;
      role: string;
      student_type: string | null;
      student_code: string | null;
      external_student_id: string | null;
      university_student_id: string | null;
      system_student_id: string | null;
      account_status: string;
      must_change_password: boolean;
      suspension_reason: string | null;
      suspended_at: Date | null;
      reactivated_at: Date | null;
      photo_file: string | null;
      phone: string | null;
      gender: string | null;
      date_of_birth: string | null;
      address: string | null;
      department_id: string | null;
    };
  });
}

export const sessionCount = (userId: string) =>
  db(async (c) => (await c.query<{ n: number }>(`SELECT count(*)::int AS n FROM session WHERE user_id = $1`, [userId])).rows[0]!.n);

export const sectionIdOf = (courseCode: string, sectionCode: string, termCode: string) =>
  db(async (c) => {
    const { rows } = await c.query<{ id: string }>(
      `SELECT s.id FROM section s JOIN course c ON c.id = s.course_id JOIN term t ON t.id = s.term_id WHERE c.code = $1 AND s.section_code = $2 AND t.code = $3`,
      [courseCode, sectionCode, termCode],
    );
    if (rows.length !== 1) throw new Error(`Section ${courseCode} ${sectionCode} ${termCode} not found`);
    return rows[0]!.id;
  });

export const activeRegistrations = (sectionId: string) =>
  db(async (c) => (await c.query<{ n: number }>(`SELECT count(*)::int AS n FROM registration WHERE section_id = $1 AND status = 'ACTIVE'`, [sectionId])).rows[0]!.n);

// --- Dates for the term form (Cambodia wall-clock time, "YYYY-MM-DDTHH:mm") ---------------------------------------

/** Cambodia local date-time `days` from now, in the format of the term form's date-time fields. */
export function cambodiaInput(days: number): string {
  return new Date(Date.now() + 7 * 3_600_000 + days * 86_400_000).toISOString().slice(0, 16);
}
/** Cambodia local date `days` from now, "YYYY-MM-DD". */
export const dateInput = (days: number) => cambodiaInput(days).slice(0, 10);

/** A moment written the way the pages write it (Cambodia time, medium date, short time), for comparing with the page. */
export function cambodiaMoment(date: Date, locale: Locale = "en"): string {
  const text = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Phnom_Penh", ...(locale === "km" ? { hourCycle: "h23" as const } : {}) }).format(date);
  return text.replace(/ /g, " ");
}
export const squash = (text: string | null | undefined) => (text ?? "").replace(/[  ]/g, " ").replace(/\s+/g, " ").trim();

// --- Signing in -----------------------------------------------------------------------------------------------

export async function signIn(page: Page, email: string, password: string, locale: Locale = "en") {
  await page.goto(`/${locale}/login`);
  const panel = page.getByRole("tabpanel");
  await panel.getByLabel(msg(locale, "signIn.email")).fill(email);
  await panel.getByLabel(msg(locale, "signIn.password"), { exact: true }).fill(password);
  await panel.getByRole("button", { name: msg(locale, "signIn.submit"), exact: true }).click();
}

/** Signs out from the profile menu in the top bar. */
export async function signOut(page: Page, locale: Locale = "en") {
  await page.getByTestId("topbar-avatar").click();
  await page.getByTestId("profile-menu").getByRole("button", { name: msg(locale, "common.signOut") }).click();
  await expect(page).toHaveURL(new RegExp(`/${locale}/login$`));
}

/** A new browser context signed in as the E2E administrator. The caller closes the context. */
export async function openAdmin(browser: Browser, locale: Locale = "en"): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ locale: locale === "km" ? "km-KH" : "en-US" });
  const page = await context.newPage();
  await signIn(page, ADMIN_EMAIL, ADMIN_PASSWORD, locale);
  // Often the first pages of a run: the dev server compiles them now, which takes longer than the usual timeout on a cold cache.
  await expect(page).toHaveURL(new RegExp(`/${locale}/admin$`), { timeout: 60_000 });
  return { context, page };
}

// --- Setting data up through the pages -------------------------------------------------------------------------

export async function createDepartment(page: Page, name: string) {
  await page.goto("/en/admin/departments");
  await page.getByTestId("add-department").click();
  await page.getByLabel("Department name").fill(name);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("cell", { name, exact: true })).toBeVisible();
}

export async function createCourse(page: Page, c: { code: string; titleEn: string; credits?: string }) {
  await page.goto("/en/admin/courses/new");
  await page.getByLabel("Code", { exact: true }).fill(c.code);
  await page.getByLabel("Title (English)").fill(c.titleEn);
  await page.getByLabel("Credits").fill(c.credits ?? "3");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page).toHaveURL(/\/en\/admin\/courses$/);
}

export async function createTerm(page: Page, t: { code: string; nameEn: string; start: string; end: string; opens: string; closes: string }) {
  await page.goto("/en/admin/terms/new");
  await page.getByLabel("Code", { exact: true }).fill(t.code);
  await page.getByLabel("Name (English)").fill(t.nameEn);
  await page.getByLabel("Start date").fill(t.start);
  await page.getByLabel("End date").fill(t.end);
  await page.getByLabel("Registration opens").fill(t.opens);
  await page.getByLabel("Registration closes").fill(t.closes);
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page).toHaveURL(/\/en\/admin\/terms$/);
}

/** Creates a section and, unless `publish` is false, publishes it (the registration pages only offer published sections). */
export async function createPublishedSection(
  page: Page,
  s: { course: { code: string; titleEn: string }; term: { code: string; nameEn: string }; code: string; capacity: number; publish?: boolean },
) {
  await page.goto("/en/admin/sections/new");
  await page.getByLabel("Course", { exact: true }).selectOption({ label: `${s.course.code} — ${s.course.titleEn}` });
  await page.getByLabel("Term", { exact: true }).selectOption({ label: `${s.term.code} — ${s.term.nameEn}` });
  await page.getByLabel("Section code").fill(s.code);
  await page.getByLabel("Capacity").fill(String(s.capacity));
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page).toHaveURL(/\/en\/admin\/sections$/);
  if (s.publish === false) return;
  await page.getByRole("link", { name: `Edit ${s.course.code} ${s.code} ${s.term.code}` }).click();
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await page.getByTestId("section-confirm-yes").click();
  await expect(page.getByTestId("section-status")).toHaveText("Published");
}

export interface CreatedStudent {
  id: string;
  name: string;
  email: string;
  code: string;
  type: "BBU" | "EXTERNAL";
  temporaryPassword: string;
}

/** Adds a student through the form and returns what the success dialog showed. Ends on the new student's profile. */
export async function createStudent(
  page: Page,
  s: { name: string; email: string; type?: "BBU" | "EXTERNAL"; bbuId?: string; department?: string; locale?: Locale },
): Promise<CreatedStudent> {
  const locale = s.locale ?? "en";
  const type = s.type ?? "BBU";
  await page.goto(`/${locale}/admin/students/new`);
  if (type === "EXTERNAL") await page.getByTestId("type-EXTERNAL").check();
  await page.getByLabel(msg(locale, "students.form.name")).fill(s.name);
  await page.getByLabel(msg(locale, "students.form.email")).fill(s.email);
  // The official university ID is optional; the EduSchedule ID is never typed (the database assigns it).
  if (type === "BBU" && s.bbuId) await page.getByLabel(msg(locale, "students.form.universityStudentId")).fill(s.bbuId);
  if (s.department) await page.locator("#student-department").selectOption({ label: s.department });
  await page.getByTestId("student-submit").click();

  const output = page.getByTestId("temporary-password");
  await expect(output).toBeVisible();
  const temporaryPassword = ((await output.textContent()) ?? "").trim();
  expect(temporaryPassword.length).toBeGreaterThanOrEqual(16);
  await page.getByTestId("created-done").click();
  // (not ".../students/new": the form's own address also ends in one segment)
  await expect(page).toHaveURL(new RegExp(`/${locale}/admin/students/(?!new$)[^/?]+$`));
  const id = new URL(page.url()).pathname.split("/").pop()!;
  const code = ((await page.getByTestId("profile-student-code").textContent()) ?? "").trim();
  return { id, name: s.name, email: s.email.toLowerCase(), code, type, temporaryPassword };
}

/** Signs a new student in with the temporary password, chooses the real one, and returns the signed-in context. */
export async function firstLogin(browser: Browser, s: CreatedStudent, locale: Locale = "en"): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ locale: locale === "km" ? "km-KH" : "en-US" });
  const page = await context.newPage();
  await signIn(page, s.email, s.temporaryPassword, locale);
  await expect(page).toHaveURL(new RegExp(`/${locale}/change-password$`));
  await page.getByLabel(msg(locale, "changePassword.currentTemporary")).fill(s.temporaryPassword);
  await page.getByLabel(msg(locale, "changePassword.new"), { exact: true }).fill(NEW_PASSWORD);
  await page.getByLabel(msg(locale, "changePassword.confirm")).fill(NEW_PASSWORD);
  await page.getByRole("button", { name: msg(locale, "changePassword.submit") }).click();
  await expect(page).toHaveURL(new RegExp(`/${locale}/account$`));
  return { context, page };
}

// --- Small page helpers ---------------------------------------------------------------------------------------

/** Picks the <option> whose text contains `text` (a native select cannot be chosen by part of its label). */
export async function chooseOptionContaining(select: Locator, text: string) {
  const options = select.locator("option");
  const labels = await options.allTextContents();
  const index = labels.findIndex((label) => label.includes(text));
  if (index < 0) throw new Error(`No option contains "${text}". Options: ${labels.join(" | ")}`);
  await select.selectOption((await options.nth(index).getAttribute("value"))!);
}

/** How far the whole page is wider than the screen. */
export const pageOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

/** How far the page's own content (<main>) sticks out sideways; wide tables scroll inside their own box and do not count. */
export const contentOverflow = (page: Page) =>
  page.evaluate(() => {
    const main = document.querySelector("main");
    return main ? main.scrollWidth - main.clientWidth : Number.POSITIVE_INFINITY;
  });

/** Collects what the browser would show in its console as errors, and uncaught page errors. */
export function watchConsole(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`console: ${m.text()}`);
  });
  return errors;
}

/** A real PNG (a plain coloured square) for the photo upload. */
export const pngFixture = (size = 320) => sharp({ create: { width: size, height: size, channels: 3, background: { r: 30, g: 90, b: 160 } } }).png().toBuffer();

/** A string of this shape is a database ID; none may ever be shown to a person. */
export const UUID_PATTERN = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
