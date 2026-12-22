import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import {
  cambodiaInput,
  cambodiaMoment,
  chooseOptionContaining,
  contentOverflow,
  createCourse,
  createDepartment,
  createPublishedSection,
  createStudent,
  createTerm,
  dateInput,
  db,
  firstLogin,
  msg,
  NEW_PASSWORD,
  openAdmin,
  pageOverflow,
  shot,
  signIn,
  squash,
  watchConsole,
  type CreatedStudent,
  type Locale,
} from "./support/flows";

// Student Management, part G: the main workflows in Khmer, and the Student Directory, Student Profile, Activity log and
// Notification Center at phone width (390px) and on desktop, in both languages. Runs against the disposable "_e2e" database.
//
// The Khmer text always comes from messages/km.json (the very strings the pages use), so these checks cannot go stale.

const DEPT = "E2E Khmer Dept";
const COURSE = { code: "KMR101", titleEn: "Khmer Workflow Course" };
const TERM = { code: "KMR-OPEN", nameEn: "Khmer Open Term" };
const STUDENT = { name: "សុខ ចាន់ថា", email: "khmer-chantha@example.com", bbuId: "BBU-E2E-0501" };

test.describe.configure({ mode: "serial" });

let adminContext: BrowserContext;
let admin: Page; // signed in, working in Khmer
let studentContext: BrowserContext;
let student: Page;
let chantha: CreatedStudent;
let sectionId = "";

const km = (key: string, values?: Record<string, string | number>) => msg("km", key, values);

test.beforeAll(async ({ browser }) => {
  test.setTimeout(240_000);
  // The catalog is set up in English (it is not what is being tested here); everything after that is in Khmer.
  const setup = await openAdmin(browser, "en");
  await createDepartment(setup.page, DEPT);
  await createCourse(setup.page, COURSE);
  await createTerm(setup.page, { ...TERM, start: dateInput(40), end: dateInput(120), opens: cambodiaInput(-2), closes: cambodiaInput(30) });
  await createPublishedSection(setup.page, { course: COURSE, term: TERM, code: "A", capacity: 3 });
  sectionId = await db(async (c) => (await c.query<{ id: string }>(`SELECT s.id FROM section s JOIN course c ON c.id = s.course_id WHERE c.code = $1`, [COURSE.code])).rows[0]!.id);
  await setup.context.close();
  ({ context: adminContext, page: admin } = await openAdmin(browser, "km"));
});

test.afterAll(async () => {
  await studentContext?.close();
  await adminContext?.close();
});

// --- Khmer workflows -------------------------------------------------------------------------------------------------

test("Khmer: an administrator creates a student, and the student signs in and changes the temporary password", async ({ browser }) => {
  await admin.goto("/km/admin/students/new");
  await expect(admin.locator("html")).toHaveAttribute("lang", "km");
  await expect(admin.getByRole("heading", { level: 1, name: km("students.form.createTitle") })).toBeVisible();
  chantha = await createStudent(admin, { ...STUDENT, department: DEPT, locale: "km" });
  expect(chantha.code).toMatch(/^EDU-BBU-\d{4}-\d{6}$/); // the EduSchedule ID the system assigned; the typed official ID is the University ID

  // The profile is in Khmer: the six tabs, the name in Khmer script, no English labels.
  await expect(admin.getByRole("heading", { level: 1, name: STUDENT.name })).toBeVisible();
  for (const key of ["overview", "personal", "academic", "registrations", "security", "activity"]) {
    await expect(admin.getByTestId(`tab-${key}`)).toHaveText(km(`students.profile.tabs.${key}`));
  }
  await expect(admin.getByRole("button", { name: km("students.actions.suspend") })).toBeVisible();
  expect(await admin.getByRole("main").innerText()).not.toContain("Suspend");
  await shot(admin, "70-khmer-profile");

  // First sign-in, in Khmer: the change-password page, then the student's own profile card.
  ({ context: studentContext, page: student } = await firstLogin(browser, chantha, "km"));
  await student.goto("/km/profile");
  await expect(student.getByTestId("my-profile")).toContainText(km("studentProfile.title"));
  await expect(student.getByTestId("my-profile")).toContainText(STUDENT.name);
  await expect(student.getByTestId("my-profile")).toContainText(km("studentProfile.readOnly"));
  await expect(student.getByTestId("my-student-id")).toHaveText(chantha.code);
  await expect(student.getByTestId("my-university-id")).toHaveText(STUDENT.bbuId);
  await shot(student, "71-khmer-my-profile");
});

test("Khmer: registration, suspension and reactivation, with the right messages for the student", async ({ browser }) => {
  // Add a registration (Khmer dialog).
  await admin.goto(`/km/admin/students/${chantha.id}?tab=registrations`);
  await admin.getByTestId("add-registration").click();
  await expect(admin.getByRole("dialog")).toContainText(km("students.registrations.addDialog.title"));
  await chooseOptionContaining(admin.getByTestId("add-section"), `${COURSE.code} ${COURSE.titleEn}`);
  await admin.getByTestId("add-confirm").click();
  await expect(admin.getByRole("dialog")).toBeHidden();
  const card = admin.getByTestId("registrations-table").locator("li").filter({ hasText: COURSE.code });
  await expect(card).toContainText(km("students.registrations.status.ACTIVE"));
  await expect(card).toContainText(km("students.registrations.source.ADMIN"));

  // The student sees it in Khmer too.
  await student.goto("/km/registrations");
  await expect(student.getByTestId("registration-card")).toContainText(COURSE.code);
  await expect(student.getByTestId("registration-status")).toHaveText(km("myRegistrations.status.ACTIVE"));

  // Suspend, in Khmer: the reason is required (Khmer message), then the chosen reason is shown in Khmer.
  await admin.goto(`/km/admin/students/${chantha.id}`);
  await admin.getByTestId(`suspend-${chantha.id}`).click();
  const dialog = admin.getByRole("dialog");
  await expect(dialog).toContainText(km("students.suspendDialog.title", { name: STUDENT.name }));
  await admin.getByTestId("suspend-confirm").click();
  await expect(dialog).toContainText(km("validation.required"));
  await admin.getByTestId("suspend-reason").selectOption({ label: km("students.reasons.suspend.POLICY_VIOLATION") });
  await shot(admin, "72-khmer-suspend-dialog");
  await admin.getByTestId("suspend-confirm").click();
  await expect(dialog).toBeHidden();
  await expect(admin.getByText(km("students.profile.suspendedTitle"), { exact: true })).toBeVisible();

  // The student is refused, in Khmer.
  await student.goto("/km/account");
  await expect(student).toHaveURL(/\/km\/login$/);
  const fresh = await browser.newContext({ locale: "km-KH" });
  const page = await fresh.newPage();
  await signIn(page, chantha.email, NEW_PASSWORD, "km");
  await expect(page.getByRole("alert").filter({ hasText: km("errors.ACCOUNT_SUSPENDED") })).toBeVisible();
  await shot(page, "73-khmer-suspended-sign-in");
  await fresh.close();

  // Reactivate, in Khmer.
  await admin.goto(`/km/admin/students/${chantha.id}`);
  await admin.getByTestId(`reactivate-${chantha.id}`).click();
  await expect(dialog).toContainText(km("students.reactivateDialog.title", { name: STUDENT.name }));
  await admin.getByTestId("reactivate-reason").selectOption({ label: km("students.reasons.reactivate.ISSUE_RESOLVED") });
  await admin.getByTestId("reactivate-confirm").click();
  await expect(dialog).toBeHidden();
  await expect(admin.getByText(km("students.profile.suspendedTitle"), { exact: true })).toHaveCount(0);

  await signIn(student, chantha.email, NEW_PASSWORD, "km");
  await expect(student).toHaveURL(/\/km\/account$/);
});

test("Khmer: the student's Notification Center and the administrators' activity log", async () => {
  await student.goto("/km/notifications");
  await expect(student.getByRole("heading", { level: 1, name: km("notifications.title") })).toBeVisible();
  const unread = await db(async (c) => (await c.query<{ n: number }>(`SELECT count(*)::int AS n FROM notification WHERE student_id = $1 AND read_at IS NULL`, [chantha.id])).rows[0]!.n);
  await expect(student.getByTestId("notification-bell")).toHaveAttribute("aria-label", km("notifications.bellUnread", { count: unread }));

  await student.getByLabel(km("notifications.filters.category"), { exact: true }).selectOption({ label: km("notifications.category.ACCOUNT") });
  await student.getByRole("button", { name: km("notifications.filters.apply"), exact: true }).click();
  const items = student.getByTestId("notification-list").locator("li");
  await expect(items).toHaveCount(2);
  await expect(items.nth(0)).toContainText("គណនីរបស់អ្នកត្រូវបានដំណើរការឡើងវិញ"); // reactivated
  await expect(items.nth(1)).toContainText("គណនីរបស់អ្នកត្រូវបានផ្អាក"); // suspended
  await expect(items.nth(1)).toContainText(km("notifications.priority.HIGH"));
  await expect(items.nth(1)).toContainText(km("notifications.unread"));
  await shot(student, "74-khmer-notifications");

  // Open one (still unread), then mark it as read with the Khmer button.
  await items.nth(1).getByRole("link").first().click();
  await expect(student.getByTestId("notification-read-state")).toHaveText(km("notifications.stateUnread"));
  await student.getByRole("button", { name: km("notifications.markRead") }).click();
  // "Marked as read on {date}": the fixed words of the Khmer sentence, around the date.
  const readState = student.getByTestId("notification-read-state");
  await expect(readState).not.toHaveText(km("notifications.stateUnread"));
  for (const words of km("notifications.stateRead").split("{date}").map((w) => w.trim()).filter(Boolean)) await expect(readState).toContainText(words);
  expect(await student.getByRole("main").innerText()).not.toContain("Marked as read");

  // The activity log, in Khmer, with the Khmer reasons, the administrator and the time in Cambodia time (24-hour clock).
  await admin.goto(`/km/admin/activity?student=${chantha.id}`);
  const log = admin.getByTestId("activity-table");
  const suspended = log.getByRole("row").filter({ hasText: km("activityLog.types.ACCOUNT_SUSPENDED") });
  const reactivated = log.getByRole("row").filter({ hasText: km("activityLog.types.ACCOUNT_REACTIVATED") });
  await expect(suspended).toHaveCount(1);
  await expect(suspended).toContainText(km("activityLog.reasons.POLICY_VIOLATION"));
  await expect(suspended).toContainText("E2E Admin");
  await expect(reactivated).toContainText(km("activityLog.reasons.ISSUE_RESOLVED"));
  const at = await db(async (c) => (await c.query<{ at: Date }>(`SELECT (created_at AT TIME ZONE 'UTC') AS at FROM student_activity WHERE student_id = $1 AND type = 'ACCOUNT_SUSPENDED'`, [chantha.id])).rows[0]!.at);
  expect(squash(await suspended.innerText())).toContain(cambodiaMoment(at, "km"));
  expect(await log.innerText()).not.toContain("Account suspended");
});

// --- Responsive: phone width and desktop, Khmer and English ----------------------------------------------------------

interface Screen {
  name: string;
  width: number;
  height: number;
}
const PHONE: Screen = { name: "phone 390px", width: 390, height: 844 };
const DESKTOP: Screen = { name: "desktop 1280px", width: 1280, height: 800 };

/** A browser context with the same sign-in as `from`, but a screen of its own. */
async function withScreen(browser: Browser, from: BrowserContext, screen: Screen, locale: Locale) {
  const context = await browser.newContext({ storageState: await from.storageState(), viewport: { width: screen.width, height: screen.height }, locale: locale === "km" ? "km-KH" : "en-US" });
  const page = await context.newPage();
  return { context, page, errors: watchConsole(page) };
}

/** What a person would complain about: sideways scrolling, controls off the screen, buttons too small to press. */
async function expectComfortable(page: Page, label: string) {
  // Streaming first shows a loading screen (with its own <main>) while the real page arrives in a hidden copy: wait until
  // the swap is done, so exactly one <main> is left, and only then measure.
  await page.waitForLoadState("networkidle");
  await expect(page.locator("main")).toHaveCount(1);
  await expect(page.locator("main")).toBeVisible();
  expect(await pageOverflow(page), `${label}: the page scrolls sideways`).toBeLessThanOrEqual(0);
  expect(await contentOverflow(page), `${label}: the content sticks out sideways`).toBeLessThanOrEqual(0);
  const problems = await page.evaluate(() => {
    const out: string[] = [];
    const width = window.innerWidth;
    for (const el of document.querySelectorAll<HTMLElement>("main a, main button, main input:not([type=radio]):not([type=checkbox]):not([type=file]), main select, main textarea")) {
      const style = getComputedStyle(el);
      const box = el.getBoundingClientRect();
      if (style.display === "none" || style.visibility === "hidden" || box.width <= 1 || box.height <= 1) continue; // not shown (or screen-reader only)
      const name = (el.getAttribute("aria-label") || el.textContent || el.getAttribute("name") || el.tagName).replace(/\s+/g, " ").trim().slice(0, 40);
      if (box.left < -1 || box.right > width + 1) out.push(`"${name}" is off the screen (${Math.round(box.left)}..${Math.round(box.right)} of ${width}px)`);
      const isButton = el.tagName === "BUTTON" || el.getAttribute("data-slot") === "button";
      if (isButton && (box.height < 32 || box.width < 32)) out.push(`"${name}" is too small to press (${Math.round(box.width)}x${Math.round(box.height)}px)`);
    }
    return out;
  });
  expect(problems, `${label}`).toEqual([]);
}

const SCREENS: [Screen, Locale][] = [
  [PHONE, "en"],
  [PHONE, "km"],
  [DESKTOP, "en"],
  [DESKTOP, "km"],
];

for (const [screen, locale] of SCREENS) {
  test(`${screen.name}, ${locale === "km" ? "Khmer" : "English"}: Student Directory, Student Profile and Activity log`, async ({ browser }) => {
    const { context, page, errors } = await withScreen(browser, adminContext, screen, locale);
    const phone = screen.width < 768;

    // Student Directory: cards on a phone, a table from 768px, every action reachable, nothing sideways.
    // (searched for: by the time this runs the directory holds more than one page of students)
    await page.goto(`/${locale}/admin/students?q=${encodeURIComponent(chantha.email)}`);
    await expect(page.getByTestId("student-total")).toHaveText(msg(locale, "students.total", { count: 1 }));
    await expect(page.getByTestId("students-table")).toBeVisible();
    const row = page.getByTestId(`student-row-${chantha.id}`);
    await expect(row).toBeVisible();
    await expectComfortable(page, `${screen.name} ${locale}: directory`);
    const display = await row.evaluate((tr) => getComputedStyle(tr).display);
    if (phone) expect(["grid", "block", "flex"]).toContain(display);
    else expect(display).toBe("table-row");
    // View, Edit, Reset password and Suspend are all there, fully on the screen.
    for (const action of ["students.actions.view", "students.actions.edit", "students.actions.resetPassword", "students.actions.suspend"]) {
      const target = row.getByRole(action.endsWith("view") || action.endsWith("edit") ? "link" : "button", { name: new RegExp(msg(locale, action)) }).first();
      await expect(target, action).toBeVisible();
      const box = (await target.boundingBox())!;
      expect(box.x, `${action} left edge`).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, `${action} right edge`).toBeLessThanOrEqual(screen.width);
    }
    await shot(page, `75-directory-${screen.width}-${locale}`);

    // A dialog opened from the directory fits the screen and can be dismissed.
    await row.getByRole("button", { name: new RegExp(msg(locale, "students.actions.resetPassword")) }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    const dialogBox = (await dialog.boundingBox())!;
    expect(dialogBox.x).toBeGreaterThanOrEqual(0);
    expect(dialogBox.x + dialogBox.width).toBeLessThanOrEqual(screen.width);
    expect(dialogBox.y).toBeGreaterThanOrEqual(0);
    await expect(dialog.getByRole("button", { name: msg(locale, "students.dialog.cancel") })).toBeVisible();
    await dialog.getByRole("button", { name: msg(locale, "students.dialog.cancel") }).click();
    await expect(dialog).toBeHidden();

    // Student Profile: every tab.
    for (const tab of ["overview", "personal", "academic", "registrations", "security", "activity"]) {
      await page.goto(`/${locale}/admin/students/${chantha.id}?tab=${tab}`);
      await expect(page.getByTestId(`tab-${tab}`)).toHaveAttribute("aria-current", "page");
      await expectComfortable(page, `${screen.name} ${locale}: profile ${tab}`);
      if (tab === "registrations" || tab === "activity") await shot(page, `76-profile-${tab}-${screen.width}-${locale}`);
    }

    // Activity log (all students).
    await page.goto(`/${locale}/admin/activity`);
    await expect(page.getByTestId("activity-table")).toBeVisible();
    await expectComfortable(page, `${screen.name} ${locale}: activity log`);

    expect(errors, `${screen.name} ${locale}: browser console errors`).toEqual([]);
    await context.close();
  });

  test(`${screen.name}, ${locale === "km" ? "Khmer" : "English"}: Notification Center, registrations and the student's own profile`, async ({ browser }) => {
    const { context, page, errors } = await withScreen(browser, studentContext, screen, locale);

    await page.goto(`/${locale}/notifications`);
    await expect(page.getByTestId("notification-filters")).toBeVisible();
    await expect(page.getByTestId("notification-list")).toBeVisible();
    await expectComfortable(page, `${screen.name} ${locale}: notification center`);
    // The notification bell and the "mark as read" buttons are reachable.
    await expect(page.getByTestId("notification-bell")).toBeVisible();
    await shot(page, `77-notifications-${screen.width}-${locale}`);

    // One notification, opened.
    await page.getByTestId("notification-list").locator("li").first().getByRole("link").first().click();
    await expect(page.getByTestId("notification-message")).toBeVisible();
    await expectComfortable(page, `${screen.name} ${locale}: one notification`);

    for (const path of ["account", "registrations", `sections/${sectionId}`, "profile"]) {
      await page.goto(`/${locale}/${path}`);
      await expectComfortable(page, `${screen.name} ${locale}: ${path.split("/")[0]}`);
    }
    await shot(page, `78-my-profile-${screen.width}-${locale}`);

    expect(errors, `${screen.name} ${locale}: browser console errors`).toEqual([]);
    await context.close();
  });
}

test("a wide desktop (1600px) shows the Type and Department columns in the directory without sideways scrolling", async ({ browser }) => {
  const { context, page, errors } = await withScreen(browser, adminContext, { name: "wide", width: 1600, height: 900 }, "en");
  await page.goto("/en/admin/students");
  const table = page.getByTestId("students-table");
  for (const heading of ["Name", "Student ID", "Email", "Type", "Department", "Status"]) {
    await expect(table.getByRole("columnheader", { name: heading, exact: true })).toBeVisible();
  }
  await expectComfortable(page, "wide desktop: directory");
  expect(errors).toEqual([]);
  await context.close();
});
