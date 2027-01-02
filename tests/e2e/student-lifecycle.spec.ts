import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import {
  ADMIN_PASSWORD,
  ADMIN_NAME,
  activeRegistrations,
  cambodiaInput,
  cambodiaMoment,
  chooseOptionContaining,
  createCourse,
  createDepartment,
  createPublishedSection,
  createStudent,
  createTerm,
  dateInput,
  db,
  firstLogin,
  NEW_PASSWORD,
  openAdmin,
  sectionIdOf,
  sessionCount,
  shot,
  signIn,
  squash,
  userByEmail,
  UUID_PATTERN,
  type CreatedStudent,
} from "./support/flows";

// Student Management, parts C, D and E: registrations (add, duplicates, capacity, outside the window, the student's own
// view and cancellation, section change, history and seat counts), suspension and reactivation, the notifications the
// student gets, and the administrators' activity log. Runs against the disposable "_e2e" database, with its own catalog.
//
// Times are relative to "now" (Cambodia time), so the specs do not go stale: one term is open for registration, one is closed.

const DEPT = "E2E Life Dept";
const C1 = { code: "LIF101", titleEn: "Life Course One" };
const C2 = { code: "LIF102", titleEn: "Life Course Two" };
const C3 = { code: "LIF103", titleEn: "Life Course Three" };
const OPEN = { code: "LIFE-OPEN", nameEn: "Life Open Term" };
const CLOSED = { code: "LIFE-CLOSED", nameEn: "Life Closed Term" };
const NOTE = "E2E private note about this suspension";

test.describe.configure({ mode: "serial" });

let adminContext: BrowserContext;
let admin: Page; // the administrator's main page
let adminB: Page; // a second page of the same administrator, to act while the first page's screen is out of date
let studentContext: BrowserContext;
let student: Page; // Sokha, signed in, in a browser of their own
let sokha: CreatedStudent;
let rina: CreatedStudent;
let tola: CreatedStudent;
const sec: Record<"S1" | "S2" | "S3" | "S6" | "S4" | "DRAFT", string> = { S1: "", S2: "", S3: "", S6: "", S4: "", DRAFT: "" };

// --- helpers ------------------------------------------------------------------------------------------------------

const registrationsTab = (page: Page, s: CreatedStudent) => page.goto(`/en/admin/students/${s.id}?tab=registrations`);
/** The administrator's card for one registration of a student's: found by course code and section code. */
const adminCard = (page: Page, course: string, section: string) =>
  page.getByTestId("registrations-table").locator("li").filter({ hasText: course }).filter({ hasText: `Section: ${section}` });
/** The student's own card for a registration. */
const studentCard = (page: Page, course: string) => page.getByTestId("registration-card").filter({ hasText: course });

async function seatsLeft(page: Page, sectionId: string): Promise<string> {
  await page.goto(`/en/sections/${sectionId}`);
  return squash(await page.getByTestId("seats-left").textContent());
}

const seatsInDatabase = (sectionId: string) =>
  db(
    async (c) =>
      (await c.query<{ n: number }>(`SELECT (s.capacity - count(r.id) FILTER (WHERE r.status = 'ACTIVE'))::int AS n FROM section s LEFT JOIN registration r ON r.section_id = s.id WHERE s.id = $1 GROUP BY s.id`, [sectionId])).rows[0]!.n,
  );

async function adminAddRegistration(page: Page, s: CreatedStudent, optionText: string) {
  await registrationsTab(page, s);
  await page.getByTestId("add-registration").click();
  await chooseOptionContaining(page.getByTestId("add-section"), optionText);
  await page.getByTestId("add-confirm").click();
  await expect(page.getByRole("dialog")).toBeHidden();
}

const unreadInDatabase = (studentId: string) =>
  db(async (c) => (await c.query<{ n: number }>(`SELECT count(*)::int AS n FROM notification WHERE student_id = $1 AND read_at IS NULL`, [studentId])).rows[0]!.n);

async function bellCount(page: Page): Promise<number> {
  const label = (await page.getByTestId("notification-bell").getAttribute("aria-label")) ?? "";
  const match = label.match(/(\d+) unread/);
  return match ? Number(match[1]) : 0;
}

// --- set-up ----------------------------------------------------------------------------------------------------------

test.beforeAll(async ({ browser }) => {
  test.setTimeout(300_000);
  ({ context: adminContext, page: admin } = await openAdmin(browser));
  adminB = await adminContext.newPage();

  await createDepartment(admin, DEPT);
  for (const c of [C1, C2, C3]) await createCourse(admin, c);
  // One term is open for registration right now; the other closed a month ago.
  await createTerm(admin, { ...OPEN, start: dateInput(40), end: dateInput(120), opens: cambodiaInput(-2), closes: cambodiaInput(30) });
  await createTerm(admin, { ...CLOSED, start: dateInput(-20), end: dateInput(60), opens: cambodiaInput(-60), closes: cambodiaInput(-30) });
  await createPublishedSection(admin, { course: C1, term: OPEN, code: "A", capacity: 3 });
  await createPublishedSection(admin, { course: C1, term: OPEN, code: "B", capacity: 1 });
  await createPublishedSection(admin, { course: C2, term: OPEN, code: "A", capacity: 1 });
  await createPublishedSection(admin, { course: C2, term: OPEN, code: "B", capacity: 4 });
  await createPublishedSection(admin, { course: C2, term: OPEN, code: "D", capacity: 5, publish: false }); // a draft: never offered
  await createPublishedSection(admin, { course: C3, term: CLOSED, code: "A", capacity: 5 });
  sec.S1 = await sectionIdOf(C1.code, "A", OPEN.code);
  sec.S2 = await sectionIdOf(C1.code, "B", OPEN.code);
  sec.S3 = await sectionIdOf(C2.code, "A", OPEN.code);
  sec.S6 = await sectionIdOf(C2.code, "B", OPEN.code);
  sec.DRAFT = await sectionIdOf(C2.code, "D", OPEN.code);
  sec.S4 = await sectionIdOf(C3.code, "A", CLOSED.code);

  sokha = await createStudent(admin, { name: "Life Sokha", email: "life-sokha@example.com", bbuId: "BBU-E2E-0301", department: DEPT });
  rina = await createStudent(admin, { name: "Life Rina", email: "life-rina@example.com", type: "EXTERNAL" });
  tola = await createStudent(admin, { name: "Life Tola", email: "life-tola@example.com", type: "EXTERNAL" });
  ({ context: studentContext, page: student } = await firstLogin(browser, sokha));
});

test.afterAll(async () => {
  await studentContext?.close();
  await adminContext?.close();
});

// --- C. Registration ----------------------------------------------------------------------------------------------

test("admin adds a student to a published section; only sections that could work are offered", async () => {
  await registrationsTab(admin, sokha);
  await admin.getByTestId("add-registration").click();
  const dialog = admin.getByRole("dialog");
  await expect(dialog).toContainText("Add a registration");
  await expect(dialog).toContainText("The registration period is not checked, but capacity and duplicates still are.");

  // Published sections with a free seat, in open AND closed terms; the draft is not there.
  const labels = await admin.getByTestId("add-section").locator("option").allTextContents();
  expect(labels).toContain(`${C1.code} ${C1.titleEn} · ${OPEN.code} · A (3 of 3 seats free)`);
  expect(labels.some((l) => l.includes(`${C3.code} ${C3.titleEn} · ${CLOSED.code} · A`))).toBe(true);
  expect(labels.some((l) => l.includes(`${C2.code} ${C2.titleEn} · ${OPEN.code} · D`))).toBe(false);
  await dialog.getByRole("button", { name: "Cancel" }).click();

  await adminAddRegistration(admin, sokha, `${C1.code} ${C1.titleEn} · ${OPEN.code} · A (`);
  const card = adminCard(admin, C1.code, "A");
  await expect(card).toHaveCount(1);
  await expect(card).toContainText("Active");
  await expect(card).toContainText("By an administrator");
  await expect(card).toContainText(ADMIN_NAME);
  await shot(admin, "60-registration-added");

  // Already registered in this course and term: neither section of it is offered again.
  await admin.getByTestId("add-registration").click();
  const again = await admin.getByTestId("add-section").locator("option").allTextContents();
  expect(again.some((l) => l.includes(`${C1.code} ${C1.titleEn}`))).toBe(false);
  await admin.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();

  // The seat is counted: in the database and on the student's section page.
  expect(await activeRegistrations(sec.S1)).toBe(1);
  expect(await seatsLeft(student, sec.S1)).toBe("2 of 3");
});

test("the server still refuses a duplicate registration when the administrator's screen is out of date", async () => {
  // Page A opens the dialog for Rina (nothing registered yet) and picks section A...
  await registrationsTab(admin, rina);
  await admin.getByTestId("add-registration").click();
  await chooseOptionContaining(admin.getByTestId("add-section"), `${C1.code} ${C1.titleEn} · ${OPEN.code} · A (`);
  // ...while page B registers Rina in that very section.
  await adminAddRegistration(adminB, rina, `${C1.code} ${C1.titleEn} · ${OPEN.code} · A (`);

  // Page A's screen is out of date: its choice is refused, in words, and nothing changed.
  await admin.getByTestId("add-confirm").click();
  await expect(admin.getByRole("dialog").getByRole("alert")).toHaveText("Already registered for this section.");
  // The other section of the same course and term is refused too.
  await chooseOptionContaining(admin.getByTestId("add-section"), `${C1.code} ${C1.titleEn} · ${OPEN.code} · B (`);
  await admin.getByTestId("add-confirm").click();
  await expect(admin.getByRole("dialog").getByRole("alert")).toHaveText("Already registered for another section of this course in this term.");
  await shot(admin, "61-duplicate-refused");
  await admin.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();

  expect(await db(async (c) => (await c.query(`SELECT 1 FROM registration WHERE student_id = $1`, [rina.id])).rowCount)).toBe(1);
  expect(await activeRegistrations(sec.S1)).toBe(2);
  expect(await seatsInDatabase(sec.S2)).toBe(1);
});

test("the server still refuses a registration in a full section", async () => {
  // Section LIF102 A has ONE seat. Page A (for Tola) offers it while it is free...
  await registrationsTab(admin, tola);
  await admin.getByTestId("add-registration").click();
  await chooseOptionContaining(admin.getByTestId("add-section"), `${C2.code} ${C2.titleEn} · ${OPEN.code} · A (1 of 1 seats free)`);
  // ...then page B takes the seat for Rina.
  await adminAddRegistration(adminB, rina, `${C2.code} ${C2.titleEn} · ${OPEN.code} · A (`);
  expect(await seatsInDatabase(sec.S3)).toBe(0);

  await admin.getByTestId("add-confirm").click();
  await expect(admin.getByRole("dialog").getByRole("alert")).toHaveText("This section is full.");
  await admin.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();

  // A fresh dialog no longer offers the full section, and Tola has nothing.
  await registrationsTab(admin, tola);
  await admin.getByTestId("add-registration").click();
  const labels = await admin.getByTestId("add-section").locator("option").allTextContents();
  expect(labels.some((l) => l.includes(`${C2.code} ${C2.titleEn} · ${OPEN.code} · A (`))).toBe(false);
  await admin.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  expect(await db(async (c) => (await c.query(`SELECT 1 FROM registration WHERE student_id = $1`, [tola.id])).rowCount)).toBe(0);
  expect(await activeRegistrations(sec.S3)).toBe(1);
});

test("an administrator can register a student after the registration window has closed; the student cannot", async () => {
  // As a student, Sokha cannot register in the closed term.
  await student.goto(`/en/sections/${sec.S4}`);
  await expect(student.getByTestId("window-state")).toHaveAttribute("data-state", "CLOSED");
  await expect(student.getByTestId("availability-note")).toHaveAttribute("data-availability", "CLOSED");
  await expect(student.getByTestId("register-button")).toHaveCount(0);

  // The administrator can.
  await adminAddRegistration(admin, sokha, `${C3.code} ${C3.titleEn} · ${CLOSED.code} · A (`);
  await expect(adminCard(admin, C3.code, "A")).toContainText("Active");
  const row = await db(async (c) => (await c.query<{ source: string; registered_by: string }>(`SELECT source::text AS source, u.name AS registered_by FROM registration r JOIN "user" u ON u.id = r.registered_by_id WHERE r.student_id = $1 AND r.section_id = $2`, [sokha.id, sec.S4])).rows[0]!);
  expect(row).toEqual({ source: "ADMIN", registered_by: ADMIN_NAME });
  expect(await seatsLeft(student, sec.S4)).toBe("4 of 5");
});

test("the student sees their registrations, registers and cancels inside the window, and seat counts follow", async () => {
  await student.goto("/en/registrations");
  await expect(student.getByRole("heading", { level: 1, name: "My registrations" })).toBeVisible();
  await expect(student.getByTestId("registration-card")).toHaveCount(2);

  // Inside the window an administrator's registration can be cancelled by the student; after it, only an administrator can.
  const open = studentCard(student, C1.code);
  await expect(open).toContainText("Active");
  await expect(open).toContainText("An administrator");
  await expect(open.getByTestId("cancel-open")).toBeVisible();
  const closed = studentCard(student, C3.code);
  await expect(closed.getByTestId("cancel-open")).toHaveCount(0);
  await expect(closed.getByTestId("registration-note")).toHaveText("The cancellation period has ended. Please contact an administrator.");
  await shot(student, "62-student-registrations");

  // The student registers themself in an open section.
  await student.goto(`/en/sections/${sec.S6}`);
  await expect(student.getByTestId("seats-left")).toHaveText("4 of 4");
  await expect(student.getByTestId("window-state")).toHaveAttribute("data-state", "OPEN");
  await student.getByTestId("register-button").click();
  await student.getByTestId("register-confirm").click();
  await expect(student.getByTestId("register-status")).toContainText("Registration complete. You are now registered in this section.");
  await expect(student.getByTestId("seats-left")).toHaveText("3 of 4");
  expect(await seatsInDatabase(sec.S6)).toBe(3);

  // Cancelling asks first, and the safe answer has the focus.
  await student.goto("/en/registrations");
  await expect(student.getByTestId("registration-card")).toHaveCount(3);
  const mine = studentCard(student, C2.code);
  await expect(mine).toContainText("You");
  await mine.getByTestId("cancel-open").click();
  await expect(mine.getByTestId("cancel-confirm")).toContainText(`Cancel your registration for`);
  await expect(mine.getByTestId("cancel-keep")).toBeFocused();
  await mine.getByTestId("cancel-keep").click();
  await expect(mine.getByTestId("cancel-confirm")).toHaveCount(0);
  expect(await activeRegistrations(sec.S6)).toBe(1);

  await mine.getByTestId("cancel-open").click();
  await mine.getByTestId("cancel-confirm-yes").click();
  await expect(mine.getByTestId("cancel-status")).toContainText("Your registration has been cancelled.");
  await expect(mine.getByTestId("registration-status")).toHaveText("Cancelled");
  await expect(mine.getByTestId("registration-note")).toContainText("You cancelled this registration on");
  await shot(student, "63-student-cancelled");

  // The seat is back, the row stays as history, and it says who cancelled and why.
  expect(await seatsLeft(student, sec.S6)).toBe("4 of 4");
  const history = await db(async (c) => (await c.query<{ status: string; cancel_reason: string; cancelled_by: string }>(`SELECT status::text AS status, cancel_reason::text AS cancel_reason, cancelled_by_id AS cancelled_by FROM registration WHERE student_id = $1 AND section_id = $2`, [sokha.id, sec.S6])).rows);
  expect(history).toEqual([{ status: "CANCELLED", cancel_reason: "STUDENT", cancelled_by: sokha.id }]);
});

test("an administrator changes a student's section in one step; history and seat counts agree everywhere", async () => {
  await registrationsTab(admin, sokha);
  // The cancelled registration stays as history, with who cancelled it.
  const cancelled = adminCard(admin, C2.code, "B");
  await expect(cancelled).toContainText("Cancelled");
  await expect(cancelled).toContainText("Cancelled by the student");

  const regId = await db(async (c) => (await c.query<{ id: string }>(`SELECT id FROM registration WHERE student_id = $1 AND section_id = $2 AND status = 'ACTIVE'`, [sokha.id, sec.S1])).rows[0]!.id);
  await admin.getByTestId(`change-${regId}`).click();
  const dialog = admin.getByRole("dialog");
  await expect(dialog).toContainText("Change section");
  await admin.getByTestId("change-confirm").click(); // nothing chosen yet
  await expect(dialog.getByText("This field is required.").first()).toBeVisible();
  await chooseOptionContaining(admin.getByTestId("change-target"), "B (1 of 1 seats free)");
  await admin.getByTestId("change-reason").selectOption({ label: "Schedule conflict" });
  await admin.getByTestId("change-confirm").click();
  await expect(dialog).toBeHidden();

  // The old registration is history ("replaced"), the new one says where it came from.
  await expect(adminCard(admin, C1.code, "A")).toContainText("Cancelled");
  await expect(adminCard(admin, C1.code, "A")).toContainText("Replaced by a section change");
  await expect(adminCard(admin, C1.code, "B")).toContainText("Active");
  await expect(adminCard(admin, C1.code, "B")).toContainText("Moved from another section");
  await shot(admin, "64-section-changed");

  // Seat counts: A got a seat back (Rina still holds one), B is now full. Pages and database agree.
  expect(await seatsLeft(student, sec.S1)).toBe("2 of 3");
  expect(await seatsLeft(student, sec.S2)).toBe("0 of 1");
  for (const [id, shown] of [[sec.S1, 2], [sec.S2, 0], [sec.S3, 0], [sec.S6, 4], [sec.S4, 4]] as const) {
    expect(await seatsInDatabase(id), `seats of section ${id}`).toBe(shown);
  }
  const link = await db(async (c) => (await c.query<{ n: number }>(`SELECT count(*)::int AS n FROM registration WHERE student_id = $1 AND previous_registration_id IS NOT NULL`, [sokha.id])).rows[0]!.n);
  expect(link).toBe(1);

  // The student is told, and the activity log reads in words.
  await admin.goto(`/en/admin/students/${sokha.id}?tab=activity`);
  const log = admin.getByTestId("activity-table");
  await expect(log).toContainText("Section changed");
  await expect(log).toContainText("Schedule conflict");
  expect(squash(await log.innerText())).toContain("Section: A → B");
  expect(squash(await log.innerText())).not.toMatch(UUID_PATTERN);
});

// --- D. Suspension and reactivation -------------------------------------------------------------------------------

test("admin suspends a student with a reason: the student is locked out at once and everything is kept", async ({ browser }) => {
  const before = { sessions: await sessionCount(sokha.id), active: await db(async (c) => (await c.query<{ n: number }>(`SELECT count(*)::int AS n FROM registration WHERE student_id = $1 AND status = 'ACTIVE'`, [sokha.id])).rows[0]!.n) };
  expect(before.sessions).toBeGreaterThan(0);
  expect(before.active).toBe(2); // LIF101 B and LIF103 A
  await student.goto("/en/registrations"); // the student is using the system right now
  await expect(student.getByTestId("registration-card").first()).toBeVisible();

  await admin.goto(`/en/admin/students/${sokha.id}`);
  await admin.getByTestId(`suspend-${sokha.id}`).click();
  const dialog = admin.getByRole("dialog");
  await expect(dialog).toContainText(`Suspend ${sokha.name}?`);
  // A reason is required: without one, nothing happens.
  await admin.getByTestId("suspend-confirm").click();
  await expect(dialog.getByText("This field is required.")).toBeVisible();
  expect((await userByEmail(sokha.email)).account_status).toBe("ACTIVE");
  await admin.getByTestId("suspend-reason").selectOption({ label: "Policy violation" });
  await dialog.getByLabel("Note (optional)").fill(NOTE);
  await shot(admin, "65-suspend-dialog");
  await admin.getByTestId("suspend-confirm").click();
  await expect(dialog).toBeHidden();

  // The profile says so.
  await expect(admin.getByText("This account is suspended", { exact: true })).toBeVisible();
  await expect(admin.getByText("Suspended", { exact: true }).first()).toBeVisible();
  const row = await userByEmail(sokha.email);
  expect(row).toMatchObject({ account_status: "SUSPENDED", suspension_reason: "POLICY_VIOLATION" });
  expect(row.suspended_at).not.toBeNull();

  // Security tab: reason and note (administrators only), nobody signed in, and the email is NOT reported as sent.
  await admin.getByTestId("tab-security").click();
  const main = admin.getByRole("main");
  await expect(main).toContainText("Suspension reason");
  await expect(main).toContainText("Policy violation");
  await expect(main).toContainText(NOTE);
  await expect(admin.getByTestId("active-sessions")).toHaveText("0");
  const emails = admin.getByTestId("email-deliveries");
  await expect(emails).toContainText("Account suspended");
  await expect(emails).toContainText(sokha.email);
  await expect(emails).not.toContainText(/\bSent\b/); // no email service is configured here: it must never claim success
  await shot(admin, "66-suspended-security");

  // The student's open session is dead: every protected page sends them to sign in, and the photo route refuses them.
  expect(await sessionCount(sokha.id)).toBe(0);
  for (const path of ["/en/account", "/en/sections", `/en/sections/${sec.S1}`, "/en/registrations", "/en/notifications", "/en/change-password"]) {
    await student.goto(path);
    await expect(student, `${path} must not open for a suspended student`).toHaveURL(/\/en\/login$/);
  }
  expect((await student.request.get(`/api/students/${sokha.id}/photo`)).status()).toBe(401);

  // A fresh sign-in with the right password is refused in plain words, and creates no session.
  const fresh = await browser.newContext({ locale: "en-US" });
  const page = await fresh.newPage();
  await signIn(page, sokha.email, NEW_PASSWORD);
  await expect(page.getByRole("alert").filter({ hasText: "This account is suspended. Please contact the administration." })).toBeVisible();
  await expect(page).toHaveURL(/\/en\/login/);
  await shot(page, "67-suspended-sign-in");
  await fresh.close();
  expect(await sessionCount(sokha.id)).toBe(0);

  // Registrations and seat counts are exactly as before.
  await registrationsTab(admin, sokha);
  await expect(admin.getByText("This account is suspended: registrations can be cancelled, but no new registration or section change can be made.")).toBeVisible();
  await expect(admin.getByTestId("add-registration")).toBeDisabled();
  await expect(adminCard(admin, C1.code, "B")).toContainText("Active");
  await expect(adminCard(admin, C3.code, "A")).toContainText("Active");
  await expect(adminCard(admin, C1.code, "B").getByRole("button", { name: /Change section/ })).toBeDisabled();
  expect(await db(async (c) => (await c.query<{ n: number }>(`SELECT count(*)::int AS n FROM registration WHERE student_id = $1 AND status = 'ACTIVE'`, [sokha.id])).rows[0]!.n)).toBe(before.active);
  expect(await seatsInDatabase(sec.S2)).toBe(0);
  expect(await seatsInDatabase(sec.S4)).toBe(4);
});

test("admin reactivates the student with a reason, and the student can sign in again with everything intact", async () => {
  await admin.goto(`/en/admin/students/${sokha.id}`);
  await admin.getByTestId(`reactivate-${sokha.id}`).click();
  const dialog = admin.getByRole("dialog");
  await expect(dialog).toContainText(`Reactivate ${sokha.name}?`);
  await admin.getByTestId("reactivate-confirm").click(); // no reason yet
  await expect(dialog.getByText("This field is required.")).toBeVisible();
  expect((await userByEmail(sokha.email)).account_status).toBe("SUSPENDED");
  await admin.getByTestId("reactivate-reason").selectOption({ label: "Issue resolved" });
  await admin.getByTestId("reactivate-confirm").click();
  await expect(dialog).toBeHidden();
  await expect(admin.getByText("This account is suspended", { exact: true })).toHaveCount(0);
  expect((await userByEmail(sokha.email)).account_status).toBe("ACTIVE");

  await admin.getByTestId("tab-security").click();
  await expect(admin.getByRole("main")).toContainText("Last reactivation");

  // Signed in again with the same password (no new session existed in between), registrations still there.
  await signIn(student, sokha.email, NEW_PASSWORD);
  await expect(student).toHaveURL(/\/en\/account$/);
  expect(await sessionCount(sokha.id)).toBe(1);
  await student.goto("/en/registrations");
  await expect(studentCard(student, C1.code).filter({ hasText: "Active" })).toHaveCount(1);
  await expect(studentCard(student, C3.code).filter({ hasText: "Active" })).toHaveCount(1);
  await expect(student.getByTestId("registration-card").filter({ has: student.getByTestId("registration-status").filter({ hasText: "Active" }) })).toHaveCount(2);
});

// --- E. Notifications and activity --------------------------------------------------------------------------------

test("the student's Notification Center has the suspension and reactivation notices, with unread counts, filters and manual read state", async () => {
  const unread = await unreadInDatabase(sokha.id);
  expect(unread).toBeGreaterThanOrEqual(2);
  await student.goto("/en/notifications");
  // The bell and the page agree with the database.
  expect(await bellCount(student)).toBe(unread);
  await expect(student.getByTestId("notification-unread-count")).toHaveText(String(unread));
  const total = await db(async (c) => (await c.query<{ n: number }>(`SELECT count(*)::int AS n FROM notification WHERE student_id = $1`, [sokha.id])).rows[0]!.n);
  await expect(student.getByTestId("notification-summary")).toHaveText(`Notifications: ${total} · Unread: ${unread}`);

  // Filter to the account notices: the suspension and the reactivation, newest first, both High and unread.
  await student.getByLabel("Category").selectOption({ label: "Account" });
  await student.getByRole("button", { name: "Apply" }).click();
  const list = student.getByTestId("notification-list");
  const items = list.locator("li");
  await expect(items).toHaveCount(2);
  await expect(items.nth(0)).toContainText("Your account was reactivated");
  await expect(items.nth(1)).toContainText("Your account was suspended");
  for (const i of [0, 1]) {
    await expect(items.nth(i)).toContainText("High");
    await expect(items.nth(i)).toContainText("Unread");
  }
  await shot(student, "68-notifications-account");

  // Opening one does NOT mark it as read.
  await items.nth(1).getByRole("link", { name: "Your account was suspended", exact: true }).click();
  await expect(student.getByRole("heading", { level: 1, name: "Your account was suspended" })).toBeVisible();
  await expect(student.getByTestId("notification-message")).toHaveText("Your account was suspended. Please contact the administration if you have questions.");
  await expect(student.getByTestId("notification-read-state")).toHaveText("This notification is unread. Opening it does not mark it as read.");
  expect(await unreadInDatabase(sokha.id)).toBe(unread);
  expect(await bellCount(student)).toBe(unread);

  // Navigation from the notice: to the account page.
  await student.getByRole("link", { name: "Open my account" }).click();
  await expect(student).toHaveURL(/\/en\/account$/);

  // Marking as read is its own click, and it is remembered.
  await student.goBack();
  await expect(student.getByRole("heading", { level: 1, name: "Your account was suspended" })).toBeVisible();
  await student.getByRole("button", { name: "Mark as read" }).click();
  await expect(student.getByTestId("notification-read-state")).toContainText("Marked as read on");
  await expect(student.getByRole("button", { name: "Mark as read" })).toHaveCount(0);
  expect(await unreadInDatabase(sokha.id)).toBe(unread - 1);
  await expect.poll(() => bellCount(student)).toBe(unread - 1);

  // From the list: one more by its button, then everything at once.
  await student.goto("/en/notifications?category=ACCOUNT");
  const reactivated = student.getByTestId("notification-list").locator("li").filter({ hasText: "Your account was reactivated" });
  await expect(reactivated).toContainText("Unread");
  await reactivated.getByRole("button", { name: "Mark as read" }).click();
  await expect(reactivated).not.toContainText("Unread");
  await expect.poll(() => bellCount(student)).toBe(unread - 2);

  await student.goto("/en/notifications");
  if (unread - 2 > 0) {
    await student.getByTestId("mark-all-read").click();
    await expect(student.getByTestId("notification-summary")).toContainText("Unread: 0");
  }
  await expect(student.getByTestId("mark-all-read")).toBeDisabled();
  expect(await unreadInDatabase(sokha.id)).toBe(0);
  expect(await bellCount(student)).toBe(0);
  await expect(student.getByTestId("notification-unread-count")).toHaveCount(0);
});

test("the notice about a section change leads to the section, and shows how it was", async () => {
  await student.goto("/en/notifications?category=SECTION");
  const item = student.getByTestId("notification-list").locator("li").filter({ hasText: "Your section was changed by an administrator" });
  await expect(item).toHaveCount(1);
  await item.getByRole("link", { name: "Your section was changed by an administrator", exact: true }).click();
  await expect(student.getByTestId("notification-message")).toContainText(`${C1.code} ${C1.titleEn}, section A`);
  await expect(student.getByTestId("notification-message")).toContainText(`${C1.code} ${C1.titleEn}, section B`);
  await expect(student.getByText("What this was about")).toBeVisible();
  await student.getByRole("link", { name: "Open the section" }).click();
  await expect(student).toHaveURL(new RegExp(`/en/sections/${sec.S2}$`));
});

test("the Activity log records who did what, when and why, and never shows anything sensitive", async () => {
  await admin.goto(`/en/admin/activity?student=${sokha.id}`);
  await expect(admin.getByRole("heading", { level: 1, name: "Activity log" })).toBeVisible();
  const log = admin.getByTestId("activity-table");
  // The suspension also writes its own "Sessions revoked" record (reason: Account suspended), so the rows are told apart by
  // the administrator's reason.
  const suspendedRow = log.getByRole("row").filter({ hasText: "Policy violation" });
  const reactivatedRow = log.getByRole("row").filter({ hasText: "Issue resolved" });
  await expect(suspendedRow).toHaveCount(1);
  await expect(reactivatedRow).toHaveCount(1);
  await expect(suspendedRow).toContainText("Account suspended");
  await expect(reactivatedRow).toContainText("Account reactivated");
  const revoked = await db(async (c) => (await c.query<{ reason: string }>(`SELECT reason FROM student_activity WHERE student_id = $1 AND type = 'SESSION_REVOKED'`, [sokha.id])).rows);
  expect(revoked).toEqual([{ reason: "ACCOUNT_SUSPENDED" }]);
  await expect(log.getByRole("row").filter({ hasText: "Sessions revoked" }).filter({ hasText: "Account suspended" })).not.toHaveCount(0);

  // Actor, action, reason and details.
  await expect(suspendedRow).toContainText(ADMIN_NAME);
  await expect(suspendedRow).toContainText("Policy violation");
  await expect(suspendedRow).toContainText(NOTE);
  await expect(suspendedRow).toContainText("Sessions revoked");
  await expect(suspendedRow).toContainText(sokha.name);
  await expect(reactivatedRow).toContainText(ADMIN_NAME);
  await expect(reactivatedRow).toContainText("Issue resolved");

  // Time: the stored moment, written in Cambodia time.
  const at = await db(async (c) => {
    const { rows } = await c.query<{ type: string; at: Date }>(`SELECT type::text AS type, (created_at AT TIME ZONE 'UTC') AS at FROM student_activity WHERE student_id = $1 AND type IN ('ACCOUNT_SUSPENDED','ACCOUNT_REACTIVATED')`, [sokha.id]);
    return Object.fromEntries(rows.map((r) => [r.type, r.at]));
  });
  expect(squash(await suspendedRow.innerText())).toContain(cambodiaMoment(at.ACCOUNT_SUSPENDED!));
  expect(squash(await reactivatedRow.innerText())).toContain(cambodiaMoment(at.ACCOUNT_REACTIVATED!));
  expect(at.ACCOUNT_REACTIVATED!.getTime()).toBeGreaterThan(at.ACCOUNT_SUSPENDED!.getTime());
  await shot(admin, "69-activity-log");

  // Nothing sensitive, in the page or the exported file: no password, no hash, no session token, no database ID.
  const secrets = await db(async (c) => {
    const hashes = (await c.query<{ p: string | null }>(`SELECT password AS p FROM account WHERE password IS NOT NULL`)).rows.map((r) => r.p!);
    const tokens = (await c.query<{ t: string }>(`SELECT token AS t FROM session`)).rows.map((r) => r.t);
    return [...hashes, ...tokens];
  });
  const forbidden = [...secrets, sokha.temporaryPassword, NEW_PASSWORD, ADMIN_PASSWORD, "password_hash", "$argon", "scrypt:"].filter((s) => s.length >= 6);
  const pageText = await admin.getByRole("main").innerText();
  const pageHtml = await admin.content();
  const csv = await admin.request.get(`/api/admin/activity/export?student=${sokha.id}`);
  expect(csv.status()).toBe(200);
  expect(csv.headers()["content-type"]).toContain("text/csv");
  expect(csv.headers()["content-disposition"]).toContain("attachment");
  const csvText = await csv.text();
  // The file is for spreadsheets: English column names, and the reason as its code, with Cambodia time to the second.
  const lines = csvText.replace(/^﻿/, "").trim().split(/\r?\n/);
  expect(lines[0]).toBe("Date/Time,Performed By,Role,Student Name,Student ID,Activity Type,Action,Reason,Details,Legacy ID");
  // (the activity-type column: the automatic "Sessions revoked" line carries ACCOUNT_SUSPENDED as its REASON)
  const suspendedLine = lines.find((l) => l.includes(`,${sokha.code},ACCOUNT_SUSPENDED,`))!;
  expect(suspendedLine).toContain(`,${ADMIN_NAME},ADMIN,${sokha.name},${sokha.code},ACCOUNT_SUSPENDED,Account suspended,POLICY_VIOLATION,`);
  expect(suspendedLine.startsWith(new Date(at.ACCOUNT_SUSPENDED!.getTime() + 7 * 3_600_000).toISOString().slice(0, 19).replace("T", " "))).toBe(true);
  expect(lines.find((l) => l.includes(",ACCOUNT_REACTIVATED,"))).toContain(",Account reactivated,ISSUE_RESOLVED,");
  for (const secret of forbidden) {
    expect(pageHtml, "the activity page").not.toContain(secret);
    expect(csvText, "the CSV export").not.toContain(secret);
  }
  expect(pageText).not.toMatch(UUID_PATTERN);

  // The whole log lists this student too, linked to their profile.
  await admin.goto("/en/admin/activity?q=Life%20Sokha");
  await expect(admin.getByTestId("activity-table").getByRole("link", { name: sokha.name }).first()).toHaveAttribute("href", new RegExp(`/en/admin/students/${sokha.id}$`));
});
