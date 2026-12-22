import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import {
  createDepartment,
  createStudent,
  db,
  firstLogin,
  NEW_PASSWORD,
  openAdmin,
  shot,
  signIn,
  userByEmail,
  sessionCount,
  WRONG_PASSWORD,
  type CreatedStudent,
} from "./support/flows";

// Student Management, part A: how students are created and how they first sign in.
// Covers what account-access.spec.ts does not: external learners and their generated IDs, duplicate BBU IDs,
// form validation, and resetting a password. (Creating one BBU student, a duplicate email and the forced password
// change for a BBU student are already covered there.) Runs against the disposable "_e2e" database.

const DEPARTMENT = "E2E Creation Dept";
const BBU = { name: "Creation Bunna", email: "creation-bunna@example.com", bbuId: "BBU-E2E-0101" };
const EXT_1 = { name: "Creation Sreyneang", email: "creation-sreyneang@example.com" };
const EXT_2 = { name: "Creation Vireak", email: "creation-vireak@example.com" };

test.describe.configure({ mode: "serial" });

let adminContext: BrowserContext;
let admin: Page;
let bbu: CreatedStudent;
let ext1: CreatedStudent;
let ext2: CreatedStudent;

test.beforeAll(async ({ browser }) => {
  ({ context: adminContext, page: admin } = await openAdmin(browser));
  await createDepartment(admin, DEPARTMENT);
});

test.afterAll(async () => {
  await adminContext.close();
});

test("the add-student form validates before anything is created", async () => {
  await admin.goto("/en/admin/students/new");
  await expect(admin.getByRole("heading", { level: 1, name: "Add a student" })).toBeVisible();

  // Nothing filled in: the required fields are named, and no account appears.
  await admin.getByTestId("student-submit").click();
  await expect(admin.getByText("This field is required.").first()).toBeVisible();
  expect(await admin.getByText("This field is required.").count()).toBeGreaterThanOrEqual(2);
  await expect(admin.getByTestId("temporary-password")).toHaveCount(0);

  // A BBU student needs a department and a well-formed email.
  await admin.getByLabel("Full name").fill("Creation Invalid");
  await admin.getByLabel("Email").fill("not-an-email");
  await admin.getByLabel("University student ID (optional)").fill("BBU-E2E-0000");
  await admin.getByTestId("student-submit").click();
  await expect(admin.getByText("Enter a valid email address.")).toBeVisible();
  await admin.getByLabel("Email").fill("creation-invalid@example.com");
  await admin.getByTestId("student-submit").click();
  await expect(admin.locator("#student-department")).toHaveAttribute("aria-invalid", "true");
  await expect(admin.getByText("This field is required.")).toHaveCount(1); // only the department is left
  await expect(admin.getByTestId("temporary-password")).toHaveCount(0);
  await shot(admin, "50-student-form-validation");

  // Database-backed: nothing was created by the refused attempts.
  const created = await db(async (c) => (await c.query(`SELECT 1 FROM "user" WHERE email IN ('creation-invalid@example.com','not-an-email')`)).rowCount);
  expect(created).toBe(0);
});

test("admin creates a BBU student: the system assigns the ID, the typed University ID is kept, and the temporary password is shown once", async () => {
  // The form says the ID is created automatically and offers no field for it.
  await admin.goto("/en/admin/students/new");
  await expect(admin.getByTestId("system-id-auto")).toContainText("Created automatically when you save");
  await expect(admin.getByLabel("Student ID", { exact: true })).toHaveCount(0);
  await expect(admin.getByLabel("University student ID (optional)")).toBeVisible();

  bbu = await createStudent(admin, { ...BBU, department: DEPARTMENT });
  expect(bbu.code).toMatch(/^EDU-BBU-\d{4}-\d{6}$/);
  await admin.goto(`/en/admin/students/${bbu.id}?tab=academic`);
  await expect(admin.getByTestId("academic-student-id")).toHaveText(bbu.code);
  await expect(admin.getByTestId("academic-university-id")).toHaveText(BBU.bbuId);
  await admin.goto(`/en/admin/students/${bbu.id}`);

  // The password was in the success dialog only: it is nowhere on the profile, even in the page source.
  await expect(admin.getByTestId("temporary-password")).toHaveCount(0);
  expect(await admin.content()).not.toContain(bbu.temporaryPassword);
  await admin.reload();
  expect(await admin.content()).not.toContain(bbu.temporaryPassword);
  await expect(admin.getByRole("heading", { level: 1, name: BBU.name })).toBeVisible();
  await expect(admin.getByText("BBU student", { exact: true }).first()).toBeVisible();
  await expect(admin.getByText("Active", { exact: true }).first()).toBeVisible();

  // And the form does not keep it either.
  await admin.goto("/en/admin/students/new");
  expect(await admin.content()).not.toContain(bbu.temporaryPassword);

  // Database-backed: the account is a BBU student, must change the password, and only a hash is stored.
  const row = await userByEmail(BBU.email);
  expect(row).toMatchObject({ role: "STUDENT", student_type: "BBU", university_student_id: BBU.bbuId, system_student_id: bbu.code, student_code: null, external_student_id: null, account_status: "ACTIVE", must_change_password: true });
  expect(row.department_id).not.toBeNull();
  const stored = await db(async (c) => (await c.query<{ password: string | null }>(`SELECT password FROM account WHERE user_id = $1`, [row.id])).rows.map((r) => r.password ?? ""));
  expect(stored.length).toBeGreaterThan(0);
  for (const value of stored) expect(value).not.toContain(bbu.temporaryPassword);
});

test("a duplicate University ID is refused, and so is a duplicate email in any letter case", async () => {
  // Same BBU ID, new email.
  await admin.goto("/en/admin/students/new");
  await admin.getByLabel("Full name").fill("Creation Duplicate Id");
  await admin.getByLabel("Email").fill("creation-duplicate-id@example.com");
  await admin.getByLabel("University student ID (optional)").fill(BBU.bbuId);
  await admin.locator("#student-department").selectOption({ label: DEPARTMENT });
  await admin.getByTestId("student-submit").click();
  await expect(admin.getByText("This university student ID is already in use.")).toBeVisible();
  await expect(admin.getByTestId("temporary-password")).toHaveCount(0);

  // Same email in capitals, as an external learner (a different type does not make it a different person).
  await admin.goto("/en/admin/students/new");
  await admin.getByTestId("type-EXTERNAL").check();
  await admin.getByLabel("Full name").fill("Creation Duplicate Email");
  await admin.getByLabel("Email").fill(BBU.email.toUpperCase());
  await admin.getByTestId("student-submit").click();
  await expect(admin.getByText("An account with this email already exists.")).toBeVisible();
  await expect(admin.getByTestId("temporary-password")).toHaveCount(0);
  await shot(admin, "51-student-duplicate-refused");

  // Database-backed: still exactly one account for each.
  const counts = await db(async (c) => ({
    byId: (await c.query(`SELECT 1 FROM "user" WHERE university_student_id = $1`, [BBU.bbuId])).rowCount,
    byEmail: (await c.query(`SELECT 1 FROM "user" WHERE lower(email) = $1`, [BBU.email])).rowCount,
    refused: (await c.query(`SELECT 1 FROM "user" WHERE email IN ('creation-duplicate-id@example.com','creation-duplicate-email@example.com')`)).rowCount,
  }));
  expect(counts).toEqual({ byId: 1, byEmail: 1, refused: 0 });
});

test("a BBU student can be created without a University ID, and still gets a system ID", async () => {
  const none = await createStudent(admin, { name: "Creation No Uni", email: "creation-no-uni@example.com", department: DEPARTMENT });
  expect(none.code).toMatch(/^EDU-BBU-\d{4}-\d{6}$/);
  expect(none.code).not.toBe(bbu.code);
  const row = await userByEmail("creation-no-uni@example.com");
  expect(row).toMatchObject({ student_type: "BBU", university_student_id: null, student_code: null, system_student_id: none.code });
  expect(row.department_id).not.toBeNull();
  await admin.goto(`/en/admin/students/${none.id}?tab=academic`);
  await expect(admin.getByTestId("academic-university-id")).toHaveText("Not entered");
});

test("editing a BBU student: the University ID can be changed and cleared, the system ID is read-only and never changes", async () => {
  const before = await userByEmail(BBU.email);
  await admin.goto(`/en/admin/students/${bbu.id}/edit`);
  await expect(admin.getByTestId("student-code")).toHaveText(bbu.code);
  const university = admin.getByLabel("University student ID (optional)");
  await expect(university).toHaveValue(BBU.bbuId);

  await university.fill("");
  await admin.getByTestId("student-submit").click();
  await expect(admin).toHaveURL(new RegExp(`/en/admin/students/${bbu.id}$`));
  const cleared = await userByEmail(BBU.email);
  expect([cleared.university_student_id, cleared.system_student_id, cleared.student_code]).toEqual([null, before.system_student_id, null]);

  await admin.goto(`/en/admin/students/${bbu.id}/edit`);
  await admin.getByLabel("University student ID (optional)").fill(BBU.bbuId);
  await admin.getByTestId("student-submit").click();
  await expect(admin).toHaveURL(new RegExp(`/en/admin/students/${bbu.id}$`));
  const restored = await userByEmail(BBU.email);
  expect([restored.university_student_id, restored.system_student_id]).toEqual([BBU.bbuId, before.system_student_id]);
});

test("admin creates external learners: the system generates each ID (EDU-EXT-year-number)", async () => {
  // The form says so before saving, and offers no field for it.
  await admin.goto("/en/admin/students/new");
  await admin.getByTestId("type-EXTERNAL").check();
  await expect(admin.getByTestId("system-id-auto")).toContainText("Created automatically when you save");
  await expect(admin.getByLabel("University student ID (optional)")).toHaveCount(0);
  await expect(admin.getByLabel("Department (optional)")).toBeVisible();

  ext1 = await createStudent(admin, { ...EXT_1, type: "EXTERNAL" });
  ext2 = await createStudent(admin, { ...EXT_2, type: "EXTERNAL" });

  const pattern = /^EDU-EXT-(\d{4})-(\d{6})$/;
  expect(ext1.code).toMatch(pattern);
  expect(ext2.code).toMatch(pattern);
  // The year is the current year in Cambodia.
  const cambodiaYear = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Phnom_Penh", year: "numeric" }).format(new Date());
  expect(ext1.code.match(pattern)![1]).toBe(cambodiaYear);
  // Never reused, and counting up one at a time.
  expect(ext2.code).not.toBe(ext1.code);
  expect(Number(ext2.code.slice(-6))).toBe(Number(ext1.code.slice(-6)) + 1);

  // The profile says so: external learner, no department, the generated ID on the Academic tab.
  await admin.goto(`/en/admin/students/${ext1.id}?tab=academic`);
  await expect(admin.getByTestId("academic-student-id")).toHaveText(ext1.code);
  await expect(admin.getByText("External learner", { exact: true }).first()).toBeVisible();
  await expect(admin.getByText("No department").first()).toBeVisible();
  await shot(admin, "52-external-academic");

  // Database-backed: the ID is the system ID; there is no legacy ID, no University ID and no department.
  const row = await userByEmail(EXT_1.email);
  expect(row).toMatchObject({ student_type: "EXTERNAL", system_student_id: ext1.code, external_student_id: null, student_code: null, university_student_id: null, department_id: null, must_change_password: true });

  // The directory finds them by type and by search, and shows their IDs.
  await admin.goto("/en/admin/students?q=Creation&type=EXTERNAL");
  await expect(admin.getByTestId("student-total")).toHaveText("Students found: 2");
  const table = admin.getByTestId("students-table");
  await expect(table).toContainText(EXT_1.name);
  await expect(table).toContainText(EXT_2.name);
  await expect(table).not.toContainText(BBU.name);
  await expect(table.getByRole("cell", { name: ext1.code, exact: true })).toBeVisible();
});

test("an external learner is forced to choose a new password, and only the new one works afterwards", async ({ browser }) => {
  const context = await browser.newContext({ locale: "en-US" });
  const page = await context.newPage();
  await signIn(page, ext1.email, ext1.temporaryPassword);
  await expect(page).toHaveURL(/\/en\/change-password$/);
  await expect(page.getByText("Choose your own password to continue.")).toBeVisible();

  // No other student page can be reached first.
  for (const path of ["/en/account", "/en/sections", "/en/registrations", "/en/notifications"]) {
    await page.goto(path);
    await expect(page, `${path} must wait for the password change`).toHaveURL(/\/en\/change-password$/);
  }

  await page.getByLabel("Current (temporary) password").fill(WRONG_PASSWORD);
  await page.getByLabel("New password", { exact: true }).fill(NEW_PASSWORD);
  await page.getByLabel("Confirm new password").fill(NEW_PASSWORD);
  await page.getByRole("button", { name: "Save new password" }).click();
  await expect(page.getByText("The current password is incorrect.").first()).toBeVisible();
  expect((await userByEmail(ext1.email)).must_change_password).toBe(true);

  await page.getByLabel("Current (temporary) password").fill(ext1.temporaryPassword);
  await page.getByRole("button", { name: "Save new password" }).click();
  await expect(page).toHaveURL(/\/en\/account$/);
  await page.goto("/en/profile");
  await expect(page.getByTestId("account-kind")).toHaveText("External learner");
  await expect(page.getByTestId("my-student-id")).toHaveText(ext1.code);
  expect((await userByEmail(ext1.email)).must_change_password).toBe(false);

  // Signed out, the temporary password is dead and the new one works.
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/en\/login$/);
  await signIn(page, ext1.email, ext1.temporaryPassword);
  await expect(page.getByRole("alert").filter({ hasText: "Incorrect email or password." })).toBeVisible();
  await signIn(page, ext1.email, NEW_PASSWORD);
  await expect(page).toHaveURL(/\/en\/account$/);
  await context.close();
});

test("resetting a password shows the new temporary password once, signs the student out, and forces a change", async ({ browser }) => {
  const student = await firstLogin(browser, ext2);
  await student.page.goto("/en/registrations");
  await expect(student.page.getByRole("heading", { level: 1, name: "My registrations" })).toBeVisible();
  expect(await sessionCount(ext2.id)).toBeGreaterThan(0);

  await admin.goto(`/en/admin/students/${ext2.id}?tab=security`);
  await expect(admin.getByTestId("active-sessions")).not.toHaveText("0");
  await admin.getByTestId(`reset-${ext2.id}`).click();
  const dialog = admin.getByRole("dialog");
  await expect(dialog).toContainText(`Reset the password of ${ext2.name}?`);
  await admin.getByTestId("reset-confirm").click();
  const output = admin.getByTestId("temporary-password");
  await expect(output).toBeVisible();
  const resetPassword = ((await output.textContent()) ?? "").trim();
  expect(resetPassword.length).toBeGreaterThanOrEqual(16);
  expect(resetPassword).not.toBe(ext2.temporaryPassword);
  await expect(dialog.getByText("shown only once")).toBeVisible();
  await shot(admin, "53-reset-password-once");

  // Shown once: after Done it is gone from the page, the page source and a reload.
  await admin.getByTestId("reset-done").click();
  await expect(admin.getByTestId("temporary-password")).toHaveCount(0);
  await expect(admin.getByTestId("active-sessions")).toHaveText("0");
  expect(await admin.content()).not.toContain(resetPassword);
  await admin.reload();
  expect(await admin.content()).not.toContain(resetPassword);

  // The student's open session is gone at once, in the browser and in the database.
  await student.page.goto("/en/registrations");
  await expect(student.page).toHaveURL(/\/en\/login$/);
  expect(await sessionCount(ext2.id)).toBe(0);
  expect((await userByEmail(ext2.email)).must_change_password).toBe(true);

  // The new temporary password works once, and forces a change.
  await signIn(student.page, ext2.email, resetPassword);
  await expect(student.page).toHaveURL(/\/en\/change-password$/);
  await student.page.getByLabel("Current (temporary) password").fill(resetPassword);
  await student.page.getByLabel("New password", { exact: true }).fill(NEW_PASSWORD);
  await student.page.getByLabel("Confirm new password").fill(NEW_PASSWORD);
  await student.page.getByRole("button", { name: "Save new password" }).click();
  await expect(student.page).toHaveURL(/\/en\/account$/);
  await student.context.close();

  // The reset is in the activity log, without the password.
  await admin.goto(`/en/admin/students/${ext2.id}?tab=activity`);
  const activity = admin.getByTestId("activity-table");
  await expect(activity).toContainText("Password reset");
  await expect(activity).toContainText("E2E Admin");
  expect(await activity.innerText()).not.toContain(resetPassword);
  expect(await activity.innerText()).not.toContain(ext2.temporaryPassword);
});
