import { expect, test, type Page } from "@playwright/test";
import { signOut } from "./support/flows";

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL!;
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD!;
const SHOTS = process.env.E2E_SCREENSHOT_DIR;

const EXTERNAL_PASSWORD = process.env.E2E_EXTERNAL_PASSWORD!;
const NEW_BBU_PASSWORD = process.env.E2E_BBU_NEW_PASSWORD!;
const WRONG_PASSWORD = process.env.E2E_WRONG_PASSWORD!;
let temporaryPassword = "";

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
}

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/en/login");
  const panel = page.getByRole("tabpanel");
  await panel.getByLabel("Email").fill(email);
  await panel.getByLabel("Password", { exact: true }).fill(password);
  await panel.getByRole("button", { name: "Sign in" }).click();
}

test.describe.configure({ mode: "serial" });

test("login page offers two clear paths and switches language", async ({ page }) => {
  await page.goto("/en/login");
  await expect(page.getByRole("heading", { level: 1, name: "Welcome to EduSchedule" })).toBeVisible();
  // One light look: a phone browser in dark mode is told not to repaint the pages.
  await expect(page.locator('meta[name="color-scheme"]')).toHaveAttribute("content", "only light");
  const tabs = page.getByRole("tablist", { name: "Account access options" });
  await expect(tabs.getByRole("tab", { name: "Sign in" })).toHaveAttribute("aria-selected", "true");
  await expect(tabs.getByRole("tab", { name: "New external learner" })).toBeVisible();
  await expect(page.getByText("BBU students cannot create their own account")).toBeVisible();
  // There is no self-service reset: the page says who can help.
  await expect(page.getByTestId("forgot-password")).toContainText("Please contact an administrator");
  await shot(page, "01-login-signin-en");

  await tabs.getByRole("tab", { name: "New external learner" }).click();
  await expect(page.getByRole("button", { name: "Create account" })).toBeVisible();
  await expect(page.getByText("You cannot sign up here")).toBeVisible();
  await shot(page, "02-login-signup-en");

  await page.getByRole("button", { name: "ខ្មែរ" }).click();
  await expect(page).toHaveURL(/\/km\/login/);
  await expect(page.locator("html")).toHaveAttribute("lang", "km");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("សូមស្វាគមន៍មកកាន់ EduSchedule");
  await shot(page, "03-login-km");
});

test("signed-out visitors are sent to the login page", async ({ page }) => {
  for (const path of ["/en/account", "/en/change-password", "/en/notifications", "/en/admin/students", "/en/admin/students/new", "/en/admin/departments", "/en/admin/activity", "/en/admin/announcements"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/en\/login$/);
  }
});

test("an external learner can sign up, is NOT a BBU student, and cannot reach admin pages", async ({ page }) => {
  await page.goto("/en/login?mode=signup");
  const panel = page.getByRole("tabpanel");
  await panel.getByLabel("Full name").fill("Vann Ratha");
  await panel.getByLabel("Email").fill("ratha@example.com");
  await panel.getByLabel("Password", { exact: true }).fill(EXTERNAL_PASSWORD);
  await panel.getByLabel("Confirm password").fill(EXTERNAL_PASSWORD);
  await panel.getByRole("button", { name: "Create account" }).click();

  await expect(page).toHaveURL(/\/en\/account$/);
  await page.goto("/en/profile");
  await expect(page.getByTestId("account-kind")).toHaveText("External learner");
  await expect(page.getByTestId("bbu-status")).toHaveText("Not a BBU student account");
  await expect(page.getByTestId("discount-eligibility")).toContainText("Not eligible");
  await expect(page.getByRole("link", { name: "Add a BBU student" })).toHaveCount(0);
  await shot(page, "04-account-external");

  await page.goto("/en/admin/students/new");
  await expect(page).toHaveURL(/\/en\/account$/);

  await signOut(page);
});

test("a BBU-looking email at external sign-up still gets no BBU status or discount", async ({ page }) => {
  await page.goto("/en/login?mode=signup");
  const panel = page.getByRole("tabpanel");
  await panel.getByLabel("Full name").fill("Looks Like BBU");
  await panel.getByLabel("Email").fill("student@bbu.edu.kh");
  await panel.getByLabel("Password", { exact: true }).fill(EXTERNAL_PASSWORD);
  await panel.getByLabel("Confirm password").fill(EXTERNAL_PASSWORD);
  await panel.getByRole("button", { name: "Create account" }).click();

  await expect(page).toHaveURL(/\/en\/account$/);
  await page.goto("/en/profile");
  await expect(page.getByTestId("account-kind")).toHaveText("External learner");
  await expect(page.getByTestId("discount-eligibility")).toContainText("Not eligible");
  await signOut(page);
});

test("sign-in shows a generic error for wrong credentials, and sign-up validates input", async ({ page }) => {
  await signIn(page, "ratha@example.com", WRONG_PASSWORD);
  await expect(page.getByRole("alert").filter({ hasText: "Incorrect email or password." })).toBeVisible();
  await expect(page).toHaveURL(/\/en\/login/);

  await page.goto("/en/login?mode=signup");
  const panel = page.getByRole("tabpanel");
  await panel.getByLabel("Full name").fill("X");
  await panel.getByLabel("Email").fill("not-an-email");
  await panel.getByLabel("Password", { exact: true }).fill("short");
  await panel.getByLabel("Confirm password").fill("different");
  await panel.getByRole("button", { name: "Create account" }).click();
  await expect(panel.getByText("Enter a valid email address.")).toBeVisible();
  await expect(panel.getByText("Use at least 12 characters.")).toBeVisible();
  await expect(panel.getByText("The passwords do not match.")).toBeVisible();
  await shot(page, "05-signup-validation");
});

test("an admin provisions a BBU student and sees the temporary password once", async ({ page }) => {
  await signIn(page, ADMIN_EMAIL, ADMIN_PASSWORD);
  // An administrator lands on the dashboard; the personal account page stays reachable.
  await expect(page).toHaveURL(/\/en\/admin$/);
  await page.goto("/en/account");
  await expect(page).toHaveURL(/\/en\/account$/);
  await expect(page.getByTestId("account-kind")).toHaveText("Administrator");
  // BBU verification and the student discount are about students, so an administrator's page does not mention them.
  await expect(page.getByTestId("bbu-status")).toHaveCount(0);
  await expect(page.getByTestId("discount-eligibility")).toHaveCount(0);

  // A BBU student needs a department, so one is created first (the e2e database starts without any).
  await page.goto("/en/admin/departments");
  await page.getByTestId("add-department").click();
  await page.getByLabel("Department name").fill("Computer Science");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("cell", { name: "Computer Science", exact: true })).toBeVisible();

  await page.goto("/en/account");
  await page.getByRole("link", { name: "Add a BBU student" }).click();
  await expect(page).toHaveURL(/\/en\/admin\/students\/new$/);
  await page.getByLabel("Full name").fill("Chan Sophea");
  await page.getByLabel("Email").fill("sophea@example.com");
  await page.getByLabel("University student ID (optional)").fill("BBU-2026-0042");
  await page.getByLabel("Department", { exact: true }).selectOption({ label: "Computer Science" });
  await page.getByRole("button", { name: "Create student" }).click();

  // The success dialog shows the new student and the one-time temporary password.
  const output = page.getByTestId("temporary-password");
  await expect(output).toBeVisible();
  temporaryPassword = (await output.textContent())?.trim() ?? "";
  expect(temporaryPassword.length).toBeGreaterThanOrEqual(16);
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Chan Sophea");
  await expect(dialog).toContainText(/EDU-BBU-\d{4}-\d{6}/); // the EduSchedule ID the system assigned
  await expect(dialog).toContainText("sophea@example.com");
  await expect(dialog.getByText("shown only once")).toBeVisible();
  await shot(page, "06-admin-provisioned");

  // The student's profile opens, and the password is no longer anywhere on it.
  await page.getByTestId("created-done").click();
  await expect(page).toHaveURL(/\/en\/admin\/students\/[^/]+$/);
  await expect(page.getByTestId("profile-student-code")).toHaveText(/^EDU-BBU-\d{4}-\d{6}$/);
  await expect(page.getByTestId("temporary-password")).toHaveCount(0);

  // Duplicate email is reported on the field.
  await page.goto("/en/admin/students/new");
  await expect(page.getByTestId("temporary-password")).toHaveCount(0);
  await page.getByLabel("Full name").fill("Someone Else");
  await page.getByLabel("Email").fill("SOPHEA@example.com");
  await page.getByLabel("University student ID (optional)").fill("BBU-2026-0099");
  await page.getByLabel("Department", { exact: true }).selectOption({ label: "Computer Science" });
  await page.getByRole("button", { name: "Create student" }).click();
  await expect(page.getByText("An account with this email already exists.")).toBeVisible();

  await page.goto("/en/account");
  await signOut(page);
});

test("the BBU student must change the temporary password, then is verified and eligible", async ({ page }) => {
  await signIn(page, "sophea@example.com", temporaryPassword);
  await expect(page).toHaveURL(/\/en\/change-password$/);
  await expect(page.getByText("Choose your own password to continue.")).toBeVisible();

  // Cannot skip the change by navigating elsewhere.
  await page.goto("/en/account");
  await expect(page).toHaveURL(/\/en\/change-password$/);
  await shot(page, "07-change-password");

  await page.getByLabel("Current (temporary) password").fill(WRONG_PASSWORD);
  await page.getByLabel("New password", { exact: true }).fill(NEW_BBU_PASSWORD);
  await page.getByLabel("Confirm new password").fill(NEW_BBU_PASSWORD);
  await page.getByRole("button", { name: "Save new password" }).click();
  await expect(page.getByText("The current password is incorrect.").first()).toBeVisible();

  await page.getByLabel("Current (temporary) password").fill(temporaryPassword);
  await page.getByRole("button", { name: "Save new password" }).click();
  await expect(page).toHaveURL(/\/en\/account$/);

  await page.goto("/en/profile");
  await expect(page.getByTestId("account-kind")).toHaveText("BBU student");
  await expect(page.getByTestId("bbu-status")).toContainText("Verified by an administrator");
  await expect(page.getByTestId("discount-eligibility")).toContainText("Eligible");
  await expect(page.getByTestId("discount-eligibility")).not.toContainText("Not eligible");
  await shot(page, "08-account-bbu");

  await page.goto("/en/admin/students/new");
  await expect(page).toHaveURL(/\/en\/account$/);
  await signOut(page);

  // The temporary password no longer works; the new one does.
  await signIn(page, "sophea@example.com", temporaryPassword);
  await expect(page.getByRole("alert").filter({ hasText: "Incorrect email or password." })).toBeVisible();
  await signIn(page, "sophea@example.com", NEW_BBU_PASSWORD);
  await expect(page).toHaveURL(/\/en\/account$/);
});

test("a BBU student cannot sign up again through the external learner path", async ({ page }) => {
  await page.goto("/en/login?mode=signup");
  const panel = page.getByRole("tabpanel");
  await panel.getByLabel("Full name").fill("Chan Sophea");
  await panel.getByLabel("Email").fill("sophea@example.com");
  await panel.getByLabel("Password", { exact: true }).fill(EXTERNAL_PASSWORD);
  await panel.getByLabel("Confirm password").fill(EXTERNAL_PASSWORD);
  await panel.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "An account with this email already exists." })).toBeVisible();
  await expect(page).toHaveURL(/\/en\/login/);
});

test("login page fits a phone screen without sideways scrolling (Khmer)", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 375, height: 800 }, locale: "km-KH" });
  const page = await context.newPage();
  await page.goto("/km/login");
  await expect(page.locator("html")).toHaveAttribute("lang", "km");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await shot(page, "09-login-km-mobile");
  await page.getByRole("tab").nth(1).click();
  const overflow2 = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow2).toBeLessThanOrEqual(0);
  await shot(page, "10-signup-km-mobile");
  await context.close();
});

test("Khmer is the default for every visitor whatever their browser language, and English stays available", async ({ browser }) => {
  for (const locale of ["en-US", "fr-FR", "km-KH"]) {
    const context = await browser.newContext({ locale, extraHTTPHeaders: { "Accept-Language": locale } });
    const page = await context.newPage();
    await page.goto("/");
    await expect(page).toHaveURL(/\/km\/login$/);
    await expect(page.locator("html")).toHaveAttribute("lang", "km");

    // English is still one click away.
    await page.getByRole("button", { name: "English" }).click();
    await expect(page).toHaveURL(/\/en\/login/);
    await expect(page.getByRole("heading", { level: 1, name: "Welcome to EduSchedule" })).toBeVisible();
    await context.close();
  }
});
