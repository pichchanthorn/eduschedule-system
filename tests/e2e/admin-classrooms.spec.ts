import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { cambodiaInput, contentOverflow, createCourse, createTerm, dateInput, msg, openAdmin, pageOverflow, shot, watchConsole } from "./support/flows";

// Classrooms: the list, choosing one in a section's schedule, and the refusal of a double booking (in English and Khmer).
// Runs against the disposable "_e2e" database, with its own course and term.

const COURSE = { code: "ROOM101", titleEn: "Classroom Course" };
const TERM = { code: "ROOM-T1", nameEn: "Classroom Term" };
const ROOM = "Building North, Room 201 (40 seats)";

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

/** Fills the form of a new section that meets once, on a Monday, in the chosen classroom. */
async function fillSection(code: string, start: string, end: string) {
  await page.goto("/en/admin/sections/new");
  await page.getByLabel("Course", { exact: true }).selectOption({ label: `${COURSE.code} — ${COURSE.titleEn}` });
  await page.getByLabel("Term", { exact: true }).selectOption({ label: `${TERM.code} — ${TERM.nameEn}` });
  await page.getByLabel("Section code").fill(code);
  await page.getByLabel("Capacity").fill("30");
  await page.getByTestId("meeting-add").click();
  await page.getByLabel("Day", { exact: true }).selectOption("1");
  await page.getByLabel("Start time").fill(start);
  await page.getByLabel("End time").fill(end);
}

test("the list starts empty, the form validates, and a classroom can be added", async () => {
  await page.getByTestId("admin-nav-classrooms").click();
  await expect(page).toHaveURL(/\/en\/admin\/classrooms$/);
  await expect(page.getByTestId("classrooms-empty")).toBeVisible();
  await page.getByRole("link", { name: "New classroom" }).click();

  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByText("This field is required.")).toHaveCount(1);
  await page.getByLabel("Room name or number").fill("201");
  await page.getByLabel("Building").fill("North");
  await page.getByLabel("Seats").fill("0");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByText("Enter a whole number of at least 1.")).toBeVisible();
  await page.getByLabel("Seats").fill("40");
  await page.getByRole("button", { name: "Create" }).click();

  await expect(page).toHaveURL(/\/en\/admin\/classrooms$/);
  const row = page.getByRole("row").filter({ has: page.getByRole("link", { name: "Edit North 201" }) });
  await expect(row).toContainText("40");
  await expect(row).toContainText("Active");
  await shot(page, "classrooms-list");
});

test("the same room in the same building is refused; seats may be left empty", async () => {
  await page.goto("/en/admin/classrooms/new");
  await page.getByLabel("Room name or number").fill("201");
  await page.getByLabel("Building").fill("north");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByText(msg("en", "errors.CLASSROOM_TAKEN"))).toBeVisible();
  await page.getByLabel("Room name or number").fill("202");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page).toHaveURL(/\/en\/admin\/classrooms$/);
  await expect(page.getByRole("link", { name: "Edit north 202" })).toBeVisible();
});

test("a section uses a classroom from the list, and a second class at that time is refused until it moves", async () => {
  await fillSection("A", "09:00", "10:30");
  await expect(page.getByLabel("Room", { exact: true })).toBeVisible(); // no classroom yet: a place can be typed
  await page.getByLabel("Classroom", { exact: true }).selectOption({ label: ROOM });
  await expect(page.getByLabel("Room", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page).toHaveURL(/\/en\/admin\/sections$/);
  await expect(page.getByTestId("sections-table").getByRole("row").filter({ hasText: COURSE.code })).toContainText("Building North, Room 201");

  await fillSection("B", "10:00", "11:30");
  await page.getByLabel("Classroom", { exact: true }).selectOption({ label: ROOM });
  await page.getByRole("button", { name: "Create" }).click();
  const values = { classroom: "Building North, Room 201", course: `${COURSE.code} ${COURSE.titleEn}`, section: "A", term: TERM.code, day: "Monday", start: "09:00", end: "10:30" };
  await expect(page.getByText(msg("en", "errors.CLASSROOM_CONFLICT", values))).toBeInViewport(); // brought into view from the button at the bottom
  await expect(page).toHaveURL(/\/en\/admin\/sections\/new$/);
  await shot(page, "classrooms-conflict");

  await page.getByLabel("Start time").fill("10:30"); // back to back is fine
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page).toHaveURL(/\/en\/admin\/sections$/);
});

test("an inactive classroom is no longer offered, but the section that has it keeps it", async () => {
  await page.goto("/en/admin/classrooms");
  await page.getByRole("link", { name: "Edit North 201" }).click();
  await page.getByLabel("Can be chosen for classes").uncheck();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("row").filter({ has: page.getByRole("link", { name: "Edit North 201" }) })).toContainText("Inactive");

  await fillSection("C", "15:00", "16:00");
  await expect(page.getByLabel("Classroom", { exact: true }).locator("option")).toHaveText(["Not in the list (type the place)", "Building north, Room 202"]);

  await page.goto("/en/admin/sections");
  await page.getByRole("link", { name: `Edit ${COURSE.code} A ${TERM.code}` }).click();
  await expect(page.getByLabel("Classroom", { exact: true }).locator("option:checked")).toHaveText("Building North, Room 201 (40 seats, Inactive)");
  await page.getByLabel("Capacity").fill("25");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page).toHaveURL(/\/en\/admin\/sections$/);
});

test("in Khmer and on a phone the pages read well and do not scroll sideways", async () => {
  const problems = watchConsole(page);
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ["/km/admin/classrooms", "/km/admin/classrooms/new"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(msg("km", path.endsWith("new") ? "classrooms.createTitle" : "classrooms.title"));
    expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
    expect(await contentOverflow(page)).toBeLessThanOrEqual(0);
  }
  expect(problems).toEqual([]);
  await shot(page, "classrooms-km-form");
});

test("an unknown classroom is a real 404", async () => {
  const response = await page.goto("/en/admin/classrooms/no-such-classroom");
  expect(response?.status()).toBe(404);
});
