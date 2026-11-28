import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import {
  ADMIN_NAME,
  ADMIN_PASSWORD,
  contentOverflow,
  createDepartment,
  createStudent,
  db,
  dbWrite,
  firstLogin,
  msg,
  NEW_PASSWORD,
  openAdmin,
  pageOverflow,
  sessionCount,
  shot,
  signIn,
  squash,
  userByEmail,
  UUID_PATTERN,
  watchConsole,
  type CreatedStudent,
  type Locale,
} from "./support/flows";

// Student Management, email integration: what an administrator sees about the emails sent to a student, the Retry button and
// its cooldown, that a reset and a suspension work with email switched off, and that no secret reaches an email record, an
// activity record or a notification. Runs against the disposable "_e2e" database.
//
// The E2E server always has EMAIL_PROVIDER=none (see playwright.config.ts), so NO real email is ever sent: every attempt fails
// honestly with "Email sending is not set up on the server". The success path (SENT) is covered by the integration tests, with a
// mocked provider. The scheduler is not running here, so the one test that needs an email whose automatic attempts are used up
// puts it in that state directly in the E2E database (dbWrite) and says so.

const DEPT = "E2E Email Dept";
const PERSON = { name: "Email Sophea", email: "email-sophea@example.com", bbuId: "BBU-EM-0001" };
const NOT_CONFIGURED = "students.email.errors.EMAIL_NOT_CONFIGURED";

test.describe.configure({ mode: "serial" });

let adminContext: BrowserContext;
let admin: Page;
let studentContext: BrowserContext | undefined;
let student: Page;
let sophea: CreatedStudent;
/** Every password this spec saw (the temporary ones), to prove none of them is kept or shown anywhere. */
const seenPasswords: string[] = [];
let resetPassword = "";
let suspensionEmailId = "";
let resetEmailId = "";

const kind = (key: "ACCOUNT_SUSPENDED" | "PASSWORD_RESET", locale: Locale = "en") => msg(locale, `students.email.kinds.${key}`);
/** One email on the Security tab, found by its type label. */
const emailCard = (page: Page, key: "ACCOUNT_SUSPENDED" | "PASSWORD_RESET", locale: Locale = "en") =>
  page.getByTestId("email-deliveries").locator(":scope > li").filter({ hasText: kind(key, locale) });

const securityTab = (page: Page, locale: Locale = "en") => page.goto(`/${locale}/admin/students/${sophea.id}?tab=security`);
const activityTab = (page: Page, locale: Locale = "en") => page.goto(`/${locale}/admin/students/${sophea.id}?tab=activity`);

const deliveryOf = (kindName: string) =>
  db(async (c) => (await c.query<{ id: string; status: string; attempts: number; last_error: string | null }>(`SELECT id, status::text AS status, attempts, last_error FROM email_delivery WHERE student_id = $1 AND payload->>'kind' = $2`, [sophea.id, kindName])).rows[0]!);

async function withScreen(browser: Browser, width: number, locale: Locale) {
  const context = await browser.newContext({ storageState: await adminContext.storageState(), viewport: { width, height: 900 }, locale: locale === "km" ? "km-KH" : "en-US" });
  const page = await context.newPage();
  return { context, page, errors: watchConsole(page) };
}

test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000);
  ({ context: adminContext, page: admin } = await openAdmin(browser));
  await createDepartment(admin, DEPT);
  sophea = await createStudent(admin, { ...PERSON, department: DEPT });
  seenPasswords.push(sophea.temporaryPassword);
});

test.afterAll(async () => {
  await studentContext?.close();
  await adminContext?.close();
});

test("with email switched off, a password reset still works, and its email is recorded as failed, honestly", async ({ browser }) => {
  await admin.goto(`/en/admin/students/${sophea.id}`);
  await admin.getByTestId(`reset-${sophea.id}`).click();
  await admin.getByTestId("reset-confirm").click();
  const output = admin.getByTestId("temporary-password");
  await expect(output).toBeVisible();
  resetPassword = ((await output.textContent()) ?? "").trim();
  seenPasswords.push(resetPassword);
  await admin.getByTestId("reset-done").click();

  // The reset itself is exactly as before: the new password works once and forces a change, the old one is dead.
  expect((await userByEmail(PERSON.email)).must_change_password).toBe(true);
  const context = await browser.newContext({ locale: "en-US" });
  const old = await context.newPage();
  await signIn(old, PERSON.email, sophea.temporaryPassword);
  await expect(old.getByRole("alert").filter({ hasText: "Incorrect email or password." })).toBeVisible();
  await context.close();
  ({ context: studentContext, page: student } = await firstLogin(browser, { ...sophea, temporaryPassword: resetPassword }));

  // The email: queued by the reset, tried once after the reply, failed because nothing can be sent.
  await expect.poll(async () => (await deliveryOf("PASSWORD_RESET")).status).toBe("RETRYING");
  resetEmailId = (await deliveryOf("PASSWORD_RESET")).id;
  await securityTab(admin);
  const card = emailCard(admin, "PASSWORD_RESET");
  await expect(card).toHaveCount(1);
  await expect(card).toContainText(msg("en", "students.email.status.RETRYING"));
  await expect(card).toContainText(`${msg("en", "students.email.to")}: ${PERSON.email}`);
  await expect(card).toContainText(msg("en", "students.email.attempts", { count: 1 }));
  await expect(card.getByTestId("email-last-attempt")).toContainText(msg("en", "students.email.lastAttempt", { date: "" }).trim());
  await expect(card).toContainText(msg("en", "students.email.nextAttempt", { date: "" }).trim());
  await expect(card).toContainText(msg("en", NOT_CONFIGURED));
  await expect(card).not.toContainText(msg("en", "students.email.status.SENT")); // never reported as sent
  await expect(card.getByRole("button", { name: msg("en", "students.email.retry") })).toHaveCount(0); // not failed yet: nothing to retry

  // The student was told in the app, and the notice holds no password.
  await student.goto("/en/notifications");
  const notice = student.getByTestId("notification-list").locator("li").filter({ hasText: "Your password was reset" });
  await expect(notice).toHaveCount(1);
  expect(await student.getByRole("main").innerText()).not.toContain(resetPassword);
});

test("the Security tab warns that email is off, and says what that means", async () => {
  await securityTab(admin);
  const banner = admin.getByTestId("email-off-banner");
  await expect(banner).toBeVisible();
  await expect(banner).toHaveAttribute("data-issue", "DISABLED_ON_PURPOSE");
  await expect(banner).toContainText(msg("en", "students.email.off.title"));
  await expect(banner).toContainText(msg("en", "students.email.off.onPurpose"));
  await expect(banner).toContainText("EMAIL_PROVIDER=none");
  await expect(banner).toContainText("will not receive these emails");
  await shot(admin, "80-email-off-banner");
});

test("with email switched off, a suspension still works, and its email is recorded as failed too", async ({ browser }) => {
  await admin.goto(`/en/admin/students/${sophea.id}`);
  await admin.getByTestId(`suspend-${sophea.id}`).click();
  await admin.getByTestId("suspend-reason").selectOption({ label: "Policy violation" });
  await admin.getByTestId("suspend-confirm").click();
  await expect(admin.getByText("This account is suspended", { exact: true })).toBeVisible();

  // Exactly as before: locked out at once, every session gone, the account suspended.
  expect((await userByEmail(PERSON.email)).account_status).toBe("SUSPENDED");
  expect(await sessionCount(sophea.id)).toBe(0);
  await student.goto("/en/account");
  await expect(student).toHaveURL(/\/en\/login$/);
  const context = await browser.newContext({ locale: "en-US" });
  const fresh = await context.newPage();
  await signIn(fresh, PERSON.email, NEW_PASSWORD);
  await expect(fresh.getByRole("alert").filter({ hasText: "This account is suspended. Please contact the administration." })).toBeVisible();
  await context.close();

  // The email, failed honestly.
  await expect.poll(async () => (await deliveryOf("ACCOUNT_SUSPENDED")).status).toBe("RETRYING");
  suspensionEmailId = (await deliveryOf("ACCOUNT_SUSPENDED")).id;
  await securityTab(admin);
  await expect(admin.getByTestId("email-kind")).toHaveCount(2);
  const card = emailCard(admin, "ACCOUNT_SUSPENDED");
  await expect(card).toContainText(msg("en", "students.email.status.RETRYING"));
  await expect(card).toContainText(msg("en", NOT_CONFIGURED));
  await expect(card).not.toContainText(msg("en", "students.email.status.SENT"));
});

test("the Activity tab names each email and shows how it is doing", async () => {
  await activityTab(admin);
  const lines = admin.getByTestId("activity-email");
  await expect(lines).toHaveCount(2);
  const suspended = lines.filter({ hasText: msg("en", "students.email.inActivity", { kind: kind("ACCOUNT_SUSPENDED") }) });
  const reset = lines.filter({ hasText: msg("en", "students.email.inActivity", { kind: kind("PASSWORD_RESET") }) });
  await expect(suspended).toHaveCount(1);
  await expect(reset).toHaveCount(1);
  for (const line of [suspended, reset]) await expect(line).toContainText(msg("en", "students.email.status.RETRYING"));

  // The email's status sits on the record that caused it, and nowhere raw: no code and no ID is shown.
  const row = admin.getByTestId("activity-table").getByRole("row").filter({ hasText: msg("en", "students.email.inActivity", { kind: kind("PASSWORD_RESET") }) });
  await expect(row).toContainText("Password reset");
  const text = squash(await admin.getByTestId("activity-table").innerText());
  expect(text).not.toMatch(/EMAIL_NOT_CONFIGURED|HTTP_\d{3}/);
  expect(text).not.toMatch(UUID_PATTERN);
  await shot(admin, "81-email-activity");
});

test("an administrator can retry a failed email: the cooldown is enforced, and a retry updates the status and the history", async () => {
  // The scheduler is not running here, so put the suspension email where its automatic attempts are used up: FAILED, with a
  // last attempt 30 seconds ago (inside the one-minute cooldown). Done in the E2E database only.
  await dbWrite(`UPDATE email_delivery SET status = 'FAILED', next_attempt_at = NULL, last_error = 'HTTP_503', last_attempt_at = (now() AT TIME ZONE 'UTC') - interval '30 seconds' WHERE id = $1`, [suspensionEmailId]);
  const attemptsBefore = (await deliveryOf("ACCOUNT_SUSPENDED")).attempts;

  await securityTab(admin);
  let card = emailCard(admin, "ACCOUNT_SUSPENDED");
  await expect(card).toContainText(msg("en", "students.email.status.FAILED"));
  await expect(card).toContainText(msg("en", "students.email.errors.HTTP", { status: 503 }));
  await expect(card).toContainText(msg("en", "students.email.retryFrom", { date: "" }).slice(0, 10));
  const retry = admin.getByTestId(`retry-email-${suspensionEmailId}`);
  await expect(retry).toBeVisible();
  await expect(emailCard(admin, "PASSWORD_RESET").getByRole("button", { name: msg("en", "students.email.retry") })).toHaveCount(0);

  // Inside the cooldown: refused in plain words, nothing is sent or recorded.
  await retry.click();
  await expect(card.getByRole("alert")).toHaveText(msg("en", "errors.EMAIL_COOLDOWN"));
  const refused = await deliveryOf("ACCOUNT_SUSPENDED");
  expect(refused).toMatchObject({ status: "FAILED", attempts: attemptsBefore });

  // Ten minutes later (the cooldown is long over): the retry is made. Nothing can be sent, so it fails again, honestly, and the page shows it.
  await dbWrite(`UPDATE email_delivery SET last_attempt_at = (now() AT TIME ZONE 'UTC') - interval '10 minutes' WHERE id = $1`, [suspensionEmailId]);
  await securityTab(admin);
  card = emailCard(admin, "ACCOUNT_SUSPENDED");
  const lastAttemptBefore = squash(await card.getByTestId("email-last-attempt").innerText());
  await admin.getByTestId(`retry-email-${suspensionEmailId}`).click();
  await expect(card).toContainText(msg("en", "students.email.attempts", { count: attemptsBefore + 1 }));
  await expect(card).toContainText(msg("en", "students.email.status.FAILED"));
  await expect(card).toContainText(`${msg("en", "students.email.lastError")}: ${msg("en", NOT_CONFIGURED)}`); // the HTTP problem is replaced by the real one
  await expect(card).not.toContainText(msg("en", "students.email.errors.HTTP", { status: 503 }));
  expect(squash(await card.getByTestId("email-last-attempt").innerText())).not.toBe(lastAttemptBefore);

  // The history says it was started by an administrator, and the database agrees.
  await expect(card.locator("ol li").last()).toContainText(`#${attemptsBefore + 1}`);
  await expect(card.locator("ol li").last()).toContainText(msg("en", "students.email.manual", { name: ADMIN_NAME }));
  await expect(card.locator("ol li").last()).toContainText(msg("en", "students.email.attemptFailed"));
  const attempt = await db(async (c) => (await c.query<{ attempt_no: number; manual: boolean; error: string | null; actor: string | null; success: boolean }>(`SELECT a.attempt_no, a.manual, a.error, a.success, u.name AS actor FROM email_attempt a LEFT JOIN "user" u ON u.id = a.actor_id WHERE a.delivery_id = $1 ORDER BY a.attempt_no DESC LIMIT 1`, [suspensionEmailId])).rows[0]!);
  expect(attempt).toEqual({ attempt_no: attemptsBefore + 1, manual: true, error: "EMAIL_NOT_CONFIGURED", actor: ADMIN_NAME, success: false });

  // The cooldown starts again after a retry: an immediate second click is refused.
  await admin.getByTestId(`retry-email-${suspensionEmailId}`).click();
  await expect(emailCard(admin, "ACCOUNT_SUSPENDED").getByRole("alert")).toHaveText(msg("en", "errors.EMAIL_COOLDOWN"));
  expect((await deliveryOf("ACCOUNT_SUSPENDED")).attempts).toBe(attemptsBefore + 1);
  await shot(admin, "82-email-retry");

  // The activity tab follows: the suspension email is Failed now.
  await activityTab(admin);
  await expect(admin.getByTestId("activity-email").filter({ hasText: kind("ACCOUNT_SUSPENDED") })).toContainText(msg("en", "students.email.status.FAILED"));
});

test("no password, token, hash or key is in any email record, activity record, notification or page", async () => {
  const secrets = await db(async (c) => {
    const hashes = (await c.query<{ p: string }>(`SELECT password AS p FROM account WHERE password IS NOT NULL`)).rows.map((r) => r.p);
    const tokens = (await c.query<{ t: string }>(`SELECT token AS t FROM session`)).rows.map((r) => r.t);
    return [...hashes, ...tokens];
  });
  const forbidden = [...secrets, ...seenPasswords, NEW_PASSWORD, ADMIN_PASSWORD].filter((s) => s.length >= 10);
  expect(seenPasswords.every((p) => p.length >= 16)).toBe(true);
  expect(seenPasswords).toHaveLength(2);

  // The stored records: every email's payload and attempts, every activity record, every notification.
  const records = await db(async (c) => ({
    deliveries: (await c.query(`SELECT id, to_email, payload, status::text, last_error FROM email_delivery`)).rows,
    attempts: (await c.query(`SELECT delivery_id, attempt_no, success, error, manual FROM email_attempt`)).rows,
    activities: (await c.query(`SELECT type::text, reason, details FROM student_activity`)).rows,
    notifications: (await c.query(`SELECT title_en, title_km, message_en, message_km, snapshot FROM notification`)).rows,
  }));
  const stored = JSON.stringify(records);
  for (const secret of forbidden) expect(stored, "the stored records").not.toContain(secret);
  expect(records.deliveries.length).toBeGreaterThanOrEqual(2);

  // Every payload is fixed fields only: no field that could carry a credential.
  const allowed: Record<string, string[]> = {
    ACCOUNT_SUSPENDED: ["kind", "reason", "studentName", "suspendedAt", "systemStudentId"],
    PASSWORD_RESET: ["kind", "resetAt", "studentName", "systemStudentId"],
  };
  for (const delivery of records.deliveries as { payload: Record<string, unknown> }[]) {
    expect(Object.keys(delivery.payload).sort(), JSON.stringify(Object.keys(delivery.payload))).toEqual(allowed[String(delivery.payload.kind)]);
  }
  // Every error that was stored is a plain code.
  for (const row of [...records.deliveries, ...records.attempts] as { last_error?: string | null; error?: string | null }[]) {
    for (const code of [row.last_error, row.error]) if (code) expect(code).toMatch(/^(EMAIL_NOT_CONFIGURED|INVALID_PAYLOAD|INVALID_RECIPIENT|INTERRUPTED|TIMEOUT|NETWORK|ERROR|HTTP_[1-5][0-9]{2})$/);
  }

  // What is shown: the Security tab, the Activity tab, the whole activity log, its CSV file, and the student's own notifications.
  const pages: [string, string][] = [];
  for (const [name, open] of [["security tab", () => securityTab(admin)], ["activity tab", () => activityTab(admin)], ["activity log", () => admin.goto("/en/admin/activity")]] as const) {
    await open();
    await expect(admin.getByRole("main")).toBeVisible();
    pages.push([name, await admin.content()]);
  }
  const csv = await admin.request.get(`/api/admin/activity/export?student=${sophea.id}`);
  expect(csv.status()).toBe(200);
  pages.push(["CSV export", await csv.text()]);
  // (The student is suspended by now, so their own notification page was checked in the first test, right after the reset; the
  // stored notification text is in the records above.)
  for (const [name, html] of pages) for (const secret of forbidden) expect(html, `the ${name}`).not.toContain(secret);

  // Nothing shaped like an API key or an authorization header, in the records or on any page.
  const keyShaped = /\bre_[A-Za-z0-9_]{16,}|Bearer\s+\S{8,}|api[-_ ]?key\s*[:=]/i;
  expect(stored).not.toMatch(keyShaped);
  for (const [name, html] of pages) expect(html, `the ${name}`).not.toMatch(keyShaped);
});

for (const [width, locale] of [[1280, "en"], [390, "en"], [1280, "km"], [390, "km"]] as [number, Locale][]) {
  test(`${width}px, ${locale === "km" ? "Khmer" : "English"}: the Security and Activity tabs show the email information without overflow or errors`, async ({ browser }) => {
    const { context, page, errors } = await withScreen(browser, width, locale);

    await securityTab(page, locale);
    const banner = page.getByTestId("email-off-banner");
    await expect(banner).toBeVisible();
    await expect(banner).toContainText(msg(locale, "students.email.off.title"));
    await expect(banner).toContainText(msg(locale, "students.email.off.onPurpose"));
    const labels = (await page.getByTestId("email-kind").allTextContents()).sort();
    expect(labels).toEqual([kind("ACCOUNT_SUSPENDED", locale), kind("PASSWORD_RESET", locale)].sort());
    const failed = emailCard(page, "ACCOUNT_SUSPENDED", locale);
    await expect(failed).toContainText(msg(locale, "students.email.status.FAILED"));
    await expect(failed.getByTestId("email-last-attempt")).toContainText(msg(locale, "students.email.lastAttempt", { date: "" }).trim());
    await expect(failed.getByTestId(`retry-email-${suspensionEmailId}`)).toBeVisible();
    const retryBox = (await failed.getByTestId(`retry-email-${suspensionEmailId}`).boundingBox())!;
    expect(retryBox.x).toBeGreaterThanOrEqual(0);
    expect(retryBox.x + retryBox.width).toBeLessThanOrEqual(width);
    expect(retryBox.height).toBeGreaterThanOrEqual(32);
    await expect(emailCard(page, "PASSWORD_RESET", locale)).toContainText(msg(locale, "students.email.status.RETRYING"));
    expect(await pageOverflow(page), "security: the page scrolls sideways").toBeLessThanOrEqual(0);
    expect(await contentOverflow(page), "security: the content sticks out").toBeLessThanOrEqual(0);

    await activityTab(page, locale);
    const lines = page.getByTestId("activity-email");
    await expect(lines).toHaveCount(2);
    await expect(lines.filter({ hasText: msg(locale, "students.email.inActivity", { kind: kind("ACCOUNT_SUSPENDED", locale) }) })).toContainText(msg(locale, "students.email.status.FAILED"));
    await expect(lines.filter({ hasText: msg(locale, "students.email.inActivity", { kind: kind("PASSWORD_RESET", locale) }) })).toContainText(msg(locale, "students.email.status.RETRYING"));
    expect(await pageOverflow(page), "activity: the page scrolls sideways").toBeLessThanOrEqual(0);
    expect(await contentOverflow(page), "activity: the content sticks out").toBeLessThanOrEqual(0);

    expect(errors, "browser console errors").toEqual([]);
    await context.close();
  });
}

test("the reset email stays untouched by the retry of the suspension email", async () => {
  // A retry is per email: the reset email's own state is exactly what its first attempt left.
  expect(resetEmailId).not.toBe("");
  expect(await deliveryOf("PASSWORD_RESET")).toMatchObject({ id: resetEmailId, status: "RETRYING", attempts: 1, last_error: "EMAIL_NOT_CONFIGURED" });
  expect(await db(async (c) => (await c.query(`SELECT 1 FROM email_attempt WHERE delivery_id = $1 AND manual`, [resetEmailId])).rowCount)).toBe(0);
});
