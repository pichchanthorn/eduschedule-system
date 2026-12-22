import { createHmac } from "node:crypto";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { createDepartment, createStudent, dbWrite, firstLogin, msg, openAdmin, shot, type CreatedStudent } from "./support/flows";

// Verifying a BBU student by school email. The E2E server has BBU_EMAIL_DOMAINS="school.example" and no email service, so a code only
// reaches the server's log. The test replaces the stored hash with that of a code it knows; everything else is done on the page.

const ADDRESS = "e2e-learner@school.example";
const CODE = "482913";

test.describe.configure({ mode: "serial" });

let adminContext: BrowserContext;
let admin: Page;
let learner: CreatedStudent;
let bbu: CreatedStudent;

test.beforeAll(async ({ browser }) => {
  ({ context: adminContext, page: admin } = await openAdmin(browser));
  await createDepartment(admin, "E2E School Email Dept");
  learner = await createStudent(admin, { name: "School Learner", email: "school-learner@example.com", type: "EXTERNAL" });
  bbu = await createStudent(admin, { name: "School Bbu", email: "school-bbu@example.com", department: "E2E School Email Dept" });
});

test.afterAll(async () => {
  await adminContext.close();
});

test("an external learner verifies a school address with a code, and the administrator sees it", async ({ browser }) => {
  const { context, page } = await firstLogin(browser, learner);
  await page.goto("/en/profile");
  const card = page.getByTestId("school-email-card");
  await expect(page.getByTestId("discount-eligibility")).toContainText("Not eligible");
  await expect(card).toContainText("@school.example");
  await shot(page, "school-email-1-address");

  await card.getByLabel(msg("en", "schoolEmail.email")).fill("me@gmail.example");
  await card.getByRole("button", { name: "Send code" }).click();
  await expect(card.getByRole("alert")).toHaveText(msg("en", "errors.BBU_EMAIL_NOT_SCHOOL"));

  await card.getByLabel(msg("en", "schoolEmail.email")).fill(ADDRESS);
  await card.getByRole("button", { name: "Send code" }).click();
  const codeField = card.getByLabel(msg("en", "schoolEmail.code"));
  await expect(codeField).toBeFocused();
  await expect(card).toContainText(ADDRESS);

  const hash = createHmac("sha256", process.env.E2E_AUTH_SECRET!).update(`bbu-email\u0000${learner.id}\u0000${ADDRESS}\u0000${CODE}`).digest("hex");
  await dbWrite('UPDATE "bbu_email_verification" SET "code_hash" = $2 WHERE "user_id" = $1', [learner.id, hash]);

  await codeField.fill("12");
  await card.getByRole("button", { name: "Verify" }).click();
  await expect(card).toContainText(msg("en", "validation.invalidVerificationCode"));
  await codeField.fill("000000");
  await card.getByRole("button", { name: "Verify" }).click();
  await expect(card.getByRole("alert")).toHaveText(msg("en", "errors.BBU_CODE_WRONG"));
  await card.getByRole("button", { name: "Send a new code" }).click();
  await expect(card.getByRole("alert")).toHaveText(msg("en", "errors.BBU_EMAIL_WAIT"));

  // The waiting code survives a reload, in Khmer too, and may be typed in Khmer digits.
  await page.goto("/km/profile");
  await expect(card.getByLabel(msg("km", "schoolEmail.code"))).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await shot(page, "school-email-2-code-km");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await card.getByLabel(msg("km", "schoolEmail.code")).fill("៤៨២៩១៣");
  await card.getByRole("button", { name: msg("km", "schoolEmail.confirm"), exact: true }).click();
  await expect(page.getByTestId("school-email-verified")).toContainText(ADDRESS);
  await shot(page, "school-email-3-verified-km");

  await page.goto("/en/profile");
  await expect(page.getByText("BBU student, verified")).toBeVisible();
  await expect(page.getByTestId("account-kind")).toHaveText("External learner");
  await expect(page.getByTestId("bbu-status")).toContainText("Verified by school email on");
  await expect(page.getByTestId("discount-eligibility")).toContainText("Eligible");
  await expect(page.getByTestId("school-email-form")).toHaveCount(0);
  await context.close();

  await admin.goto(`/en/admin/students/${learner.id}?tab=academic`);
  await expect(admin.getByTestId("academic-school-email")).toContainText(ADDRESS);
});

test("a BBU student added by an administrator is not asked", async ({ browser }) => {
  const { context, page } = await firstLogin(browser, bbu);
  await page.goto("/en/profile");
  await expect(page.getByTestId("contact-card")).toBeVisible();
  await expect(page.getByTestId("school-email-card")).toHaveCount(0);
  await context.close();
});
