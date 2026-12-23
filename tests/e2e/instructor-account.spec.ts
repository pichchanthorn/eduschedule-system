import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { cambodiaInput, contentOverflow, createCourse, createTerm, dateInput, msg, NEW_PASSWORD, openAdmin, pageOverflow, sectionIdOf, shot, signIn, watchConsole } from "./support/flows";

// An instructor's account from both sides: the administrator creates it, resets it and turns it off; the instructor signs in and sees
// their own classes and nothing else. Runs against the disposable "_e2e" database, with its own course and term.

const COURSE = { code: "LECT101", titleEn: "Lecture Course" };
const TERM = { code: "LECT-T1", nameEn: "Lecture Term" };
const PERSON = { name: "Dr. Lect Vanna", email: "lect.vanna@example.com" };

test.describe.configure({ mode: "serial" });

let context: BrowserContext;
let admin: Page;
let lecturerContext: BrowserContext;
let lecturer: Page;
let password = "";

test.beforeAll(async ({ browser }) => {
  test.setTimeout(180_000);
  ({ context, page: admin } = await openAdmin(browser));
  lecturerContext = await browser.newContext({ locale: "en-US" });
  lecturer = await lecturerContext.newPage();
  await createCourse(admin, COURSE);
  await createTerm(admin, { ...TERM, start: dateInput(-7), end: dateInput(90), opens: cambodiaInput(-20), closes: cambodiaInput(30) });
});

test.afterAll(async () => {
  await context?.close();
  await lecturerContext?.close();
});

const openInstructor = async () => {
  await admin.goto("/en/admin/instructors");
  await admin.getByRole("link", { name: `Edit ${PERSON.name}` }).click();
  await expect(admin.getByTestId("instructor-account")).toBeVisible();
};
const status = () => admin.getByTestId("instructor-account-status");

/** Confirms the open dialog and returns the temporary password it then shows. */
async function confirmAndReadPassword(): Promise<string> {
  await admin.getByTestId("instructor-account-confirm").click();
  const text = ((await admin.getByTestId("temporary-password").textContent()) ?? "").trim();
  await admin.getByTestId("instructor-account-done").click();
  await expect(admin.getByTestId("temporary-password")).toHaveCount(0);
  return text;
}

async function choosePassword(current: string) {
  await expect(lecturer).toHaveURL(/\/en\/change-password$/);
  await lecturer.getByLabel(msg("en", "changePassword.currentTemporary")).fill(current);
  await lecturer.getByLabel(msg("en", "changePassword.new"), { exact: true }).fill(NEW_PASSWORD);
  await lecturer.getByLabel(msg("en", "changePassword.confirm")).fill(NEW_PASSWORD);
  await lecturer.getByRole("button", { name: msg("en", "changePassword.submit") }).click();
  await expect(lecturer).toHaveURL(/\/en\/teaching$/);
}

test("an account needs an email address; then it is created with a password shown once", async () => {
  await admin.goto("/en/admin/instructors/new");
  await admin.getByLabel("Name", { exact: true }).fill(PERSON.name);
  await admin.getByRole("button", { name: "Create" }).click();
  await expect(admin).toHaveURL(/\/en\/admin\/instructors$/);

  await openInstructor();
  await expect(status()).toHaveText("No account");
  await expect(admin.getByText(msg("en", "instructors.account.needsEmail"))).toBeVisible();
  await expect(admin.getByRole("button", { name: "Create account" })).toHaveCount(0);
  await admin.getByLabel("Email").fill(PERSON.email);
  await admin.getByRole("button", { name: "Save changes" }).click();
  await expect(admin).toHaveURL(/\/en\/admin\/instructors$/);

  await openInstructor();
  await admin.getByRole("button", { name: "Create account" }).click();
  password = await confirmAndReadPassword();
  expect(password.length).toBeGreaterThanOrEqual(16);
  await expect(status()).toHaveText("Has not chosen a password yet");
  await shot(admin, "instructor-account-admin");
});

test("the instructor chooses a password and lands on an empty timetable", async () => {
  await signIn(lecturer, PERSON.email, password);
  await choosePassword(password);
  await expect(lecturer.getByTestId("teaching-empty")).toBeVisible();
  await expect(lecturer.getByTestId("teaching-nav").getByRole("listitem")).toHaveCount(2);
  await expect(lecturer.getByTestId("teaching-nav").getByRole("link").first()).toHaveAttribute("href", "/en/teaching"); // the logo
});

test("a published section appears in the timetable, with its class list", async () => {
  await admin.goto("/en/admin/sections/new");
  await admin.getByLabel("Course", { exact: true }).selectOption({ label: `${COURSE.code} — ${COURSE.titleEn}` });
  await admin.getByLabel("Term", { exact: true }).selectOption({ label: `${TERM.code} — ${TERM.nameEn}` });
  await admin.getByLabel("Section code").fill("A");
  await admin.getByLabel("Capacity").fill("30");
  await admin.getByLabel("Instructor", { exact: true }).selectOption({ label: PERSON.name });
  await admin.getByTestId("meeting-add").click();
  await admin.getByLabel("Day", { exact: true }).selectOption("3");
  await admin.getByLabel("Start time").fill("08:00");
  await admin.getByLabel("End time").fill("09:30");
  await admin.getByRole("button", { name: "Create" }).click();
  await expect(admin).toHaveURL(/\/en\/admin\/sections$/);

  await lecturer.goto("/en/teaching");
  await expect(lecturer.getByTestId("teaching-empty")).toBeVisible(); // still a draft

  await admin.getByRole("link", { name: `Edit ${COURSE.code} A ${TERM.code}` }).click();
  await admin.getByRole("button", { name: "Publish", exact: true }).click();
  await admin.getByTestId("section-confirm-yes").click();
  await expect(admin.getByTestId("section-status")).toHaveText("Published");

  const problems = watchConsole(lecturer);
  await lecturer.reload();
  await expect(lecturer.getByTestId("timetable-day-3").getByTestId("timetable-entry")).toContainText(COURSE.code);
  await shot(lecturer, "teaching");
  await lecturer.getByTestId("teaching-sections").getByRole("link").click();
  await expect(lecturer.getByRole("heading", { level: 1 })).toHaveText(`${COURSE.code} ${COURSE.titleEn}`);
  await expect(lecturer.getByTestId("class-list-count")).toHaveText("0 of 30 students");
  await expect(lecturer.getByText("No students are registered in this section yet.")).toBeVisible();
  expect(problems).toEqual([]);
});

test("the instructor is kept out of the administrators' and the students' pages", async () => {
  const id = await sectionIdOf(COURSE.code, "A", TERM.code);
  for (const path of ["/en/admin", `/en/admin/sections/${id}/roster`, "/en/admin/students", "/en/sections", "/en/timetable", "/en/registrations", "/en/notifications"]) {
    await lecturer.goto(path);
    await expect(lecturer, path).toHaveURL(/\/en\/(teaching|account)$/);
  }
  await lecturer.goto("/en/account");
  await expect(lecturer.getByTestId("account-kind")).toHaveText("Instructor");
  await expect(lecturer.getByTestId("account-email")).toHaveText(PERSON.email);
  const exported = await lecturer.request.get("/api/admin/reports/export");
  expect(exported.status()).toBe(403);
});

test("a section that is not theirs is a 404, and the teaching pages are closed to others", async () => {
  const response = await lecturer.goto("/en/teaching/sections/no-such-section");
  expect(response?.status()).toBe(404);
  await expect(lecturer.getByTestId("class-list-not-found")).toBeVisible();
  await admin.goto("/en/teaching");
  await expect(admin).toHaveURL(/\/en\/admin$/);
});

test("in Khmer and on a phone the pages read well and do not scroll sideways", async () => {
  const id = await sectionIdOf(COURSE.code, "A", TERM.code);
  await lecturer.setViewportSize({ width: 390, height: 844 });
  for (const path of ["/km/teaching", `/km/teaching/sections/${id}`, "/km/account"]) {
    await lecturer.goto(path);
    await expect(lecturer.getByTestId("teaching-nav").getByRole("link", { name: msg("km", "teaching.title") })).toBeVisible();
    expect(await pageOverflow(lecturer), path).toBeLessThanOrEqual(0);
    expect(await contentOverflow(lecturer), path).toBeLessThanOrEqual(0);
    await shot(lecturer, `teaching-km-${path.split("/")[2]}-${path.split("/").length}`);
  }
});

test("a reset and turning sign-in off both sign the instructor out", async () => {
  await openInstructor();
  await expect(status()).toHaveText("Can sign in");
  await admin.getByRole("button", { name: "Reset password" }).click();
  password = await confirmAndReadPassword();
  await lecturer.goto("/en/teaching");
  await expect(lecturer).toHaveURL(/\/en\/login$/);
  await signIn(lecturer, PERSON.email, password);
  await choosePassword(password);

  await admin.getByRole("button", { name: "Turn sign-in off" }).click();
  await admin.getByTestId("instructor-account-confirm").click();
  await expect(status()).toHaveText("Sign-in is off");
  await lecturer.goto("/en/teaching");
  await expect(lecturer).toHaveURL(/\/en\/login$/);
  await signIn(lecturer, PERSON.email, NEW_PASSWORD);
  await expect(lecturer.getByText(msg("en", "errors.ACCOUNT_SUSPENDED"))).toBeVisible();

  await admin.getByRole("button", { name: "Turn sign-in on" }).click();
  await admin.getByTestId("instructor-account-confirm").click();
  await expect(status()).toHaveText("Can sign in");
  await signIn(lecturer, PERSON.email, NEW_PASSWORD);
  await expect(lecturer).toHaveURL(/\/en\/teaching$/);
});
