import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { ADMIN_EMAIL, createStudent, firstLogin, msg, openAdmin, signOut, watchConsole, type CreatedStudent } from "./support/flows";

// The top bar: the breadcrumbs, and the profile menu (the person's own page, the language, Sign out).

test.describe.configure({ mode: "serial" });

let adminContext: BrowserContext;
let admin: Page;
let student: CreatedStudent;

test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000);
  ({ context: adminContext, page: admin } = await openAdmin(browser));
  student = await createStudent(admin, { name: "Bar Bopha", email: "bar-bopha@example.com", type: "EXTERNAL" });
});

test.afterAll(async () => {
  await adminContext?.close();
});

test("breadcrumbs name the way to the page and lead back up; a phone has them above the title", async () => {
  await admin.goto(`/en/admin/students/${student.id}/edit`);
  const bar = admin.getByTestId("breadcrumbs-bar");
  await expect(bar.getByRole("listitem")).toHaveText(["Dashboard", "Students", "Student profile", "Edit student"]);
  await expect(bar.locator("[aria-current=page]")).toHaveText("Edit student");
  await expect(admin.getByTestId("breadcrumbs-page")).toBeHidden();
  await bar.getByRole("link", { name: "Students" }).click();
  await expect(admin).toHaveURL(/\/en\/admin\/students$/);
  await expect(bar.getByRole("listitem")).toHaveText(["Dashboard", "Students"]);

  await admin.setViewportSize({ width: 390, height: 844 });
  await expect(bar).toBeHidden();
  await admin.getByTestId("breadcrumbs-page").getByRole("link", { name: "Dashboard" }).click();
  await expect(admin).toHaveURL(/\/en\/admin$/);
  await expect(admin.getByTestId("breadcrumbs-page")).toHaveCount(0); // the home needs none
  await admin.setViewportSize({ width: 1280, height: 720 });
});

test("the profile menu opens and closes, by pointer and by keyboard", async () => {
  await admin.goto("/en/admin");
  const button = admin.getByRole("button", { name: /^Profile menu, / });
  const menu = admin.getByTestId("profile-menu");
  await expect(menu).toBeHidden();
  await button.click();
  await expect(button).toHaveAttribute("aria-expanded", "true");
  await expect(menu).toContainText(ADMIN_EMAIL);
  await admin.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(button).toBeFocused();

  await button.click();
  await admin.getByRole("heading", { level: 1 }).click();
  await expect(menu).toBeHidden();

  await button.press("Enter");
  await admin.keyboard.press("Tab");
  await expect(menu.getByRole("link", { name: "My account" })).toBeFocused();
  await admin.keyboard.press("Enter");
  await expect(admin).toHaveURL(/\/en\/account$/);
  await expect(menu).toBeHidden();
});

test("a student changes the language, opens their profile and signs out from the menu, on a phone", async ({ browser }) => {
  const { context, page } = await firstLogin(browser, student);
  const errors = watchConsole(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/en/timetable");
  await page.getByTestId("topbar-avatar").click();
  await page.getByTestId("profile-menu").getByRole("button", { name: "ខ្មែរ" }).click();
  await expect(page).toHaveURL(/\/km\/timetable$/);
  await expect(page.getByTestId("breadcrumbs-page").locator("[aria-current=page]")).toHaveText(msg("km", "studentNav.timetable"));

  if (await page.getByTestId("profile-menu").isHidden()) await page.getByTestId("topbar-avatar").click();
  await page.getByTestId("profile-menu-profile").click();
  await expect(page).toHaveURL(/\/km\/profile$/);
  expect(errors).toEqual([]);
  await signOut(page, "km");
  await context.close();
});
