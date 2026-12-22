import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { cambodiaInput, contentOverflow, createCourse, createTerm, dateInput, msg, openAdmin, pageOverflow, shot, watchConsole } from "./support/flows";

// Instructors: the list, choosing one for a section, and the refusal of two classes at once (in English and Khmer).
// Runs against the disposable "_e2e" database, with its own course and term.

const COURSE = { code: "TEACH101", titleEn: "Instructor Course" };
const TERM = { code: "TEACH-T1", nameEn: "Instructor Term" };
const PERSON = "Dr. Teach Tola";

test.describe.configure({ mode: "serial" });

let context: BrowserContext;
let page: Page;

test.beforeAll(async ({ browser }) => {
  test.setTimeout(180_000);
  ({ context, page } = await openAdmin(browser));
  await createCourse(page, COURSE);
  await createTerm(page, { ...TERM, start: dateInput(40), end: dateInput(120), opens: cambodiaInput(-2), closes: cambodiaInput(30) });
});

test.afterAll(async () => {
  await context?.close();
});

/** Fills the form of a new section that meets once, on a Tuesday, in no particular place. */
async function fillSection(code: string, start: string, end: string) {
  await page.goto("/en/admin/sections/new");
  await page.getByLabel("Course", { exact: true }).selectOption({ label: `${COURSE.code} — ${COURSE.titleEn}` });
  await page.getByLabel("Term", { exact: true }).selectOption({ label: `${TERM.code} — ${TERM.nameEn}` });
  await page.getByLabel("Section code").fill(code);
  await page.getByLabel("Capacity").fill("30");
  await page.getByTestId("meeting-add").click();
  await page.getByLabel("Day", { exact: true }).selectOption("2");
  await page.getByLabel("Start time").fill(start);
  await page.getByLabel("End time").fill(end);
}

test("the list starts empty, the form validates, and an instructor can be added", async () => {
  await page.getByTestId("admin-nav-instructors").click();
  await expect(page).toHaveURL(/\/en\/admin\/instructors$/);
  await expect(page.getByTestId("instructors-empty")).toBeVisible();
  await page.getByRole("link", { name: "New instructor" }).click();

  await page.getByLabel("Email").fill("not-an-address");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByText("This field is required.")).toHaveCount(1);
  await expect(page.getByText("Enter a valid email address.")).toBeVisible();
  await page.getByLabel("Name", { exact: true }).fill(PERSON);
  await page.getByLabel("Email").fill("Tola@Example.com");
  await page.getByRole("button", { name: "Create" }).click();

  await expect(page).toHaveURL(/\/en\/admin\/instructors$/);
  const row = page.getByRole("row").filter({ has: page.getByRole("link", { name: `Edit ${PERSON}` }) });
  await expect(row).toContainText("tola@example.com");
  await expect(row).toContainText("Active");
  await shot(page, "instructors-list");
});

test("the same person twice is refused", async () => {
  await page.goto("/en/admin/instructors/new");
  await page.getByLabel("Name", { exact: true }).fill("Someone Else");
  await page.getByLabel("Email").fill("tola@example.com");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByText(msg("en", "errors.INSTRUCTOR_TAKEN"))).toBeVisible();
  await expect(page).toHaveURL(/\/en\/admin\/instructors\/new$/);
});

test("a section gets an instructor from the list, and a second class at that time is refused until it moves", async () => {
  await fillSection("A", "09:00", "10:30");
  await expect(page.getByLabel("Instructor name")).toBeVisible(); // nobody chosen yet: a name can be typed
  await page.getByLabel("Instructor", { exact: true }).selectOption({ label: PERSON });
  await expect(page.getByLabel("Instructor name")).toHaveCount(0);
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page).toHaveURL(/\/en\/admin\/sections$/);
  await expect(page.getByTestId("sections-table").getByRole("row").filter({ hasText: COURSE.code })).toContainText(`Instructor: ${PERSON}`);

  await fillSection("B", "10:00", "11:30");
  await page.getByLabel("Instructor", { exact: true }).selectOption({ label: PERSON });
  await page.getByRole("button", { name: "Create" }).click();
  const values = { instructor: PERSON, course: `${COURSE.code} ${COURSE.titleEn}`, section: "A", term: TERM.code, day: "Tuesday", start: "09:00", end: "10:30" };
  await expect(page.getByText(msg("en", "errors.INSTRUCTOR_CONFLICT", values))).toBeInViewport();
  await expect(page).toHaveURL(/\/en\/admin\/sections\/new$/);
  await shot(page, "instructors-conflict");

  await page.getByLabel("Start time").fill("10:30"); // back to back is fine
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page).toHaveURL(/\/en\/admin\/sections$/);
});

test("an inactive instructor is no longer offered, but the section that has them keeps them", async () => {
  await page.goto("/en/admin/instructors");
  await page.getByRole("link", { name: `Edit ${PERSON}` }).click();
  await page.getByLabel("Can be chosen for sections").uncheck();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("row").filter({ has: page.getByRole("link", { name: `Edit ${PERSON}` }) })).toContainText("Inactive");

  await fillSection("C", "15:00", "16:00");
  await expect(page.getByRole("option", { name: PERSON })).toHaveCount(0);

  await page.goto("/en/admin/sections");
  await page.getByRole("link", { name: `Edit ${COURSE.code} A ${TERM.code}` }).click();
  await expect(page.getByLabel("Instructor", { exact: true }).locator("option:checked")).toHaveText(`${PERSON} (Inactive)`);
  await expect(page.getByLabel("Capacity")).toHaveValue("30");
  await page.getByLabel("Capacity").fill("25");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page).toHaveURL(/\/en\/admin\/sections$/);
});

test("in Khmer and on a phone the pages read well and do not scroll sideways", async () => {
  const problems = watchConsole(page);
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ["/km/admin/instructors", "/km/admin/instructors/new"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(msg("km", path.endsWith("new") ? "instructors.createTitle" : "instructors.title"));
    expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
    expect(await contentOverflow(page)).toBeLessThanOrEqual(0);
  }
  expect(problems).toEqual([]);
  await shot(page, "instructors-km-form");
});

test("an unknown instructor is a real 404", async () => {
  const response = await page.goto("/en/admin/instructors/no-such-instructor");
  expect(response?.status()).toBe(404);
});
