import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import {
  cambodiaInput,
  contentOverflow,
  createCourse,
  createPublishedSection,
  createStudent,
  createTerm,
  dateInput,
  dbWrite,
  firstLogin,
  msg,
  NEW_PASSWORD,
  openAdmin,
  pageOverflow,
  sectionIdOf,
  shot,
  signIn,
  watchConsole,
} from "./support/flows";

// Class materials from all three sides: the instructor and the administrator add links, and only a registered student sees them.
// Runs against the disposable "_e2e" database, with its own course, term and people.

const COURSE = { code: "MATL101", titleEn: "Materials Course" };
const TERM = { code: "MATL-T1", nameEn: "Materials Term" };
const TEACHER = { name: "Dr. Matl Vanna", email: "matl.vanna@example.com" };

test.describe.configure({ mode: "serial" });

const contexts: BrowserContext[] = [];
let admin: Page;
let lecturer: Page;
let student: Page;
let sectionId = "";

test.beforeAll(async ({ browser }) => {
  test.setTimeout(240_000);
  const opened = await openAdmin(browser);
  contexts.push(opened.context);
  admin = opened.page;
  await createCourse(admin, COURSE);
  await createTerm(admin, { ...TERM, start: dateInput(-7), end: dateInput(90), opens: cambodiaInput(-20), closes: cambodiaInput(30) });
  await createPublishedSection(admin, { course: COURSE, term: TERM, code: "A", capacity: 30 });
  sectionId = await sectionIdOf(COURSE.code, "A", TERM.code);

  // The instructor, their account and their section, all through the pages (instructor-account.spec.ts tests those).
  await admin.goto("/en/admin/instructors/new");
  await admin.getByLabel("Name", { exact: true }).fill(TEACHER.name);
  await admin.getByLabel("Email").fill(TEACHER.email);
  await admin.getByRole("button", { name: "Create" }).click();
  await expect(admin).toHaveURL(/\/en\/admin\/instructors$/);
  await admin.getByRole("link", { name: `Edit ${TEACHER.name}` }).click();
  await admin.getByRole("button", { name: "Create account" }).click();
  await admin.getByTestId("instructor-account-confirm").click();
  const temporaryPassword = ((await admin.getByTestId("temporary-password").textContent()) ?? "").trim();
  await admin.getByTestId("instructor-account-done").click();
  await admin.goto(`/en/admin/sections/${sectionId}`);
  await admin.getByLabel("Instructor", { exact: true }).selectOption({ label: TEACHER.name });
  await admin.getByRole("button", { name: "Save changes" }).click();
  await expect(admin).toHaveURL(/\/en\/admin\/sections$/);

  const lecturerContext = await browser.newContext({ locale: "en-US" });
  contexts.push(lecturerContext);
  lecturer = await lecturerContext.newPage();
  await signIn(lecturer, TEACHER.email, temporaryPassword);
  await expect(lecturer).toHaveURL(/\/en\/change-password$/);
  await lecturer.getByLabel(msg("en", "changePassword.currentTemporary")).fill(temporaryPassword);
  await lecturer.getByLabel(msg("en", "changePassword.new"), { exact: true }).fill(NEW_PASSWORD);
  await lecturer.getByLabel(msg("en", "changePassword.confirm")).fill(NEW_PASSWORD);
  await lecturer.getByRole("button", { name: msg("en", "changePassword.submit") }).click();
  await expect(lecturer).toHaveURL(/\/en\/teaching$/);

  const created = await createStudent(admin, { name: "Matl Student", email: "matl.student@example.com", type: "EXTERNAL" });
  const signedIn = await firstLogin(browser, created);
  contexts.push(signedIn.context);
  student = signedIn.page;
});

test.afterAll(async () => {
  for (const context of contexts) await context.close();
});

const items = (page: Page) => page.getByTestId("materials").getByTestId("material");

async function add(page: Page, title: string, url: string, over: { kind?: string; note?: string } = {}) {
  await page.getByTestId("material-add").click();
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Link", { exact: true }).fill(url);
  if (over.kind) await page.getByLabel("Type").selectOption({ label: over.kind });
  if (over.note) await page.getByLabel("Note (optional)").fill(over.note);
  await page.getByTestId("material-save").click();
}

test("the instructor adds a link; an unsafe one is refused in the form", async () => {
  const problems = watchConsole(lecturer);
  await lecturer.goto(`/en/teaching/sections/${sectionId}`);
  await expect(lecturer.getByTestId("materials-empty")).toBeVisible();

  await add(lecturer, "", "http://example.com/week-1");
  await expect(lecturer.getByText(msg("en", "validation.required"))).toBeVisible();
  await expect(lecturer.getByText(msg("en", "validation.invalidLink"))).toBeVisible();
  await lecturer.getByLabel("Title").fill("Week 1: Introduction");
  await lecturer.getByLabel("Link", { exact: true }).fill("https://drive.google.com/file/d/week-1/view");
  await lecturer.getByLabel("Note (optional)").fill("Read pages 1 to 10.");
  await lecturer.getByTestId("material-save").click();

  await expect(lecturer.getByTestId("materials-status")).toHaveText("The link was added.");
  await expect(items(lecturer)).toHaveCount(1);
  await expect(items(lecturer)).toContainText("Slides · drive.google.com");
  await shot(lecturer, "materials-instructor");
  expect(problems).toEqual([]);
});

test("the administrator adds one on the section's page, and saving the section still works", async () => {
  await admin.goto(`/en/admin/sections/${sectionId}`);
  await expect(items(admin)).toHaveCount(1);
  await add(admin, "Week 2: A video", "https://www.youtube.com/watch?v=abc", { kind: "Video" });
  await expect(items(admin)).toHaveCount(2);
  await expect(items(admin).nth(1)).toContainText("Video · youtube.com");
  await shot(admin, "materials-admin");
  await admin.getByLabel("Capacity").fill("31");
  await admin.getByRole("button", { name: "Save changes" }).click();
  await expect(admin).toHaveURL(/\/en\/admin\/sections$/);
});

test("a student sees them only after registering, and no longer after cancelling", async () => {
  await student.goto(`/en/sections/${sectionId}`);
  await expect(student.getByTestId("availability-note")).toBeVisible();
  await expect(student.getByTestId("materials")).toHaveCount(0);
  expect(await student.content()).not.toContain("drive.google.com");

  await student.getByRole("button", { name: "Register for this section" }).click();
  await student.getByRole("button", { name: "Confirm registration" }).click();
  await expect(items(student)).toHaveCount(2);
  const link = items(student).first().getByRole("link");
  await expect(link).toHaveAttribute("href", "https://drive.google.com/file/d/week-1/view");
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", "noopener noreferrer");
  await expect(items(student).first()).toContainText("Read pages 1 to 10.");
  await expect(student.getByTestId("materials").getByRole("button")).toHaveCount(0);
  await shot(student, "materials-student");

  // In Khmer on a phone too.
  const desktop = student.viewportSize()!;
  await student.setViewportSize({ width: 390, height: 844 });
  await student.goto(`/km/sections/${sectionId}`);
  await expect(items(student)).toHaveCount(2);
  expect(await pageOverflow(student)).toBeLessThanOrEqual(0);
  expect(await contentOverflow(student)).toBeLessThanOrEqual(0);
  await student.setViewportSize(desktop);

  await student.goto("/en/registrations");
  await student.getByTestId("cancel-open").click();
  await student.getByTestId("cancel-confirm-yes").click();
  await expect(student.getByTestId("cancel-status")).not.toBeEmpty();
  await student.goto(`/en/sections/${sectionId}`);
  await expect(student.getByTestId("availability-note")).toBeVisible();
  await expect(student.getByTestId("materials")).toHaveCount(0);
});

test("the instructor edits a link and removes one, after a confirmation", async () => {
  await lecturer.reload();
  await expect(items(lecturer)).toHaveCount(2);
  await lecturer.getByRole("button", { name: "Edit Week 1: Introduction" }).click();
  await expect(lecturer.getByLabel("Link", { exact: true })).toHaveValue("https://drive.google.com/file/d/week-1/view");
  await lecturer.getByLabel("Title").fill("Week 1: Getting started");
  await lecturer.getByTestId("material-save").click();
  await expect(items(lecturer).first()).toContainText("Week 1: Getting started");

  await lecturer.getByRole("button", { name: "Remove Week 2: A video" }).click();
  await lecturer.getByRole("button", { name: "Cancel" }).click();
  await expect(items(lecturer)).toHaveCount(2);
  await lecturer.getByRole("button", { name: "Remove Week 2: A video" }).click();
  await lecturer.getByTestId("material-remove-confirm").click();
  await expect(lecturer.getByTestId("materials-status")).toHaveText("The link was removed.");
  await expect(items(lecturer)).toHaveCount(1);
});

test("in Khmer on a phone the pages of the instructor and the administrator fit the screen", async () => {
  const pages: [Page, string][] = [
    [lecturer, `/km/teaching/sections/${sectionId}`],
    [admin, `/km/admin/sections/${sectionId}`],
  ];
  for (const [page, path] of pages) {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(path);
    await expect(page.getByTestId("materials").getByRole("heading", { level: 2 })).toHaveText(msg("km", "materials.title"));
    expect(await pageOverflow(page), path).toBeLessThanOrEqual(0);
    expect(await contentOverflow(page), path).toBeLessThanOrEqual(0);
    await page.getByTestId("material-add").click();
    await expect(page.getByTestId("material-form")).toBeVisible();
    await shot(page, `materials-km-${path.split("/")[2]}`);
  }
});

test("before the migration has been run, the pages work without materials", async () => {
  await dbWrite('ALTER TABLE "section_material" RENAME TO "section_material_away"');
  try {
    await lecturer.goto(`/en/teaching/sections/${sectionId}`);
    await expect(lecturer.getByTestId("class-list-count")).toBeVisible();
    await expect(lecturer.getByTestId("materials")).toHaveCount(0);
    await admin.goto(`/en/admin/sections/${sectionId}`);
    await expect(admin.getByTestId("materials-not-ready")).toBeVisible();
    await expect(admin.getByRole("button", { name: "Save changes" })).toBeVisible();
  } finally {
    await dbWrite('ALTER TABLE "section_material_away" RENAME TO "section_material"');
  }
});
