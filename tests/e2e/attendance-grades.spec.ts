import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import {
  activeRegistrations,
  cambodiaInput,
  contentOverflow,
  createCourse,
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
  type CreatedStudent,
} from "./support/flows";

// Attendance and scores in the browser: the instructor marks a class on a phone and fills in the sheet on a laptop, types scores, and each
// student sees only their own. Runs against the disposable "_e2e" database, with its own course and term.

const COURSE = { code: "GRADE101", titleEn: "Graded Course" };
const TERM = { code: "GRADE-T1", nameEn: "Graded Term" };
const PERSON = { name: "Dr. Grade Vanna", email: "grade.vanna@example.com" };

test.describe.configure({ mode: "serial" });

let context: BrowserContext;
let admin: Page;
let teacherContext: BrowserContext;
let teacher: Page;
let ann: CreatedStudent;
let ben: CreatedStudent;
let id: string;

test.beforeAll(async ({ browser }) => {
  test.setTimeout(240_000);
  ({ context, page: admin } = await openAdmin(browser));
  await createCourse(admin, COURSE);
  await createTerm(admin, { ...TERM, start: dateInput(-20), end: dateInput(90), opens: cambodiaInput(-30), closes: cambodiaInput(30) });

  await admin.goto("/en/admin/instructors/new");
  await admin.getByLabel("Name", { exact: true }).fill(PERSON.name);
  await admin.getByLabel("Email").fill(PERSON.email);
  await admin.getByRole("button", { name: "Create" }).click();
  await expect(admin).toHaveURL(/\/en\/admin\/instructors$/);
  await admin.getByRole("link", { name: `Edit ${PERSON.name}` }).click();
  await admin.getByRole("button", { name: "Create account" }).click();
  await admin.getByTestId("instructor-account-confirm").click();
  const password = ((await admin.getByTestId("temporary-password").textContent()) ?? "").trim();
  await admin.getByTestId("instructor-account-done").click();

  await admin.goto("/en/admin/sections/new");
  await admin.getByLabel("Course", { exact: true }).selectOption({ label: `${COURSE.code} — ${COURSE.titleEn}` });
  await admin.getByLabel("Term", { exact: true }).selectOption({ label: `${TERM.code} — ${TERM.nameEn}` });
  await admin.getByLabel("Section code").fill("A");
  await admin.getByLabel("Capacity").fill("30");
  await admin.getByLabel("Instructor", { exact: true }).selectOption({ label: PERSON.name });
  await admin.getByRole("button", { name: "Create" }).click();
  await expect(admin).toHaveURL(/\/en\/admin\/sections$/);
  await admin.getByRole("link", { name: `Edit ${COURSE.code} A ${TERM.code}` }).click();
  await admin.getByRole("button", { name: "Publish", exact: true }).click();
  await admin.getByTestId("section-confirm-yes").click();
  await expect(admin.getByTestId("section-status")).toHaveText("Published");
  id = await sectionIdOf(COURSE.code, "A", TERM.code);

  ann = await createStudent(admin, { name: "Ann Example", email: "grade.ann@example.com", type: "EXTERNAL" });
  ben = await createStudent(admin, { name: "Ben Example", email: "grade.ben@example.com", type: "EXTERNAL" });
  // Registering has its own tests; here the two students are simply in the class.
  for (const student of [ann, ben]) {
    await dbWrite(
      `INSERT INTO "registration" ("id", "student_id", "section_id", "course_id", "term_id", "source", "registered_by_id")
       SELECT gen_random_uuid()::text, $1, s."id", s."course_id", s."term_id", 'STUDENT', $1 FROM "section" s WHERE s."id" = $2`,
      [student.id, id],
    );
  }
  expect(await activeRegistrations(id)).toBe(2);

  teacherContext = await browser.newContext({ locale: "en-US", viewport: { width: 390, height: 844 } });
  teacher = await teacherContext.newPage();
  await signIn(teacher, PERSON.email, password);
  await expect(teacher).toHaveURL(/\/en\/change-password$/);
  await teacher.getByLabel(msg("en", "changePassword.currentTemporary")).fill(password);
  await teacher.getByLabel(msg("en", "changePassword.new"), { exact: true }).fill(NEW_PASSWORD);
  await teacher.getByLabel(msg("en", "changePassword.confirm")).fill(NEW_PASSWORD);
  await teacher.getByRole("button", { name: msg("en", "changePassword.submit") }).click();
  await expect(teacher).toHaveURL(/\/en\/teaching$/);
});

test.afterAll(async () => {
  await context?.close();
  await teacherContext?.close();
});

const dayRow = (name: string) => teacher.getByTestId("day-row").filter({ hasText: name });
const pressed = (name: string) => dayRow(name).locator('button[aria-pressed="true"]');

test("on a phone the instructor adds a class and marks it", async () => {
  const problems = watchConsole(teacher);
  await teacher.goto(`/en/teaching/sections/${id}`);
  await teacher.getByTestId("section-tabs").getByRole("link", { name: "Attendance" }).click();
  await expect(teacher.getByTestId("no-sessions")).toBeVisible();
  await teacher.getByLabel("Date of the class").fill(dateInput(-7));
  await teacher.getByTestId("add-session").click();
  await expect(teacher.getByTestId("marked-count")).toHaveText("0 of 2 students marked");

  await dayRow("Ben Example").getByRole("button", { name: "Late" }).click();
  await teacher.getByTestId("rest-present").click();
  await expect(teacher.getByTestId("marked-count")).toHaveText("2 of 2 students marked");
  await expect(pressed("Ann Example")).toHaveAccessibleName("Present");
  await expect(pressed("Ben Example")).toHaveAccessibleName("Late");
  await teacher.getByTestId("save-attendance").click();
  await expect(teacher.getByTestId("gradebook-saved")).toHaveText("Saved.");
  await expect(teacher.getByTestId("save-attendance")).toBeDisabled();

  await teacher.reload();
  await expect(pressed("Ben Example")).toHaveAccessibleName("Late");
  expect(await pageOverflow(teacher)).toBeLessThanOrEqual(0);
  expect(problems).toEqual([]);
  await shot(teacher, "attendance-phone");
});

test("on a laptop codes are typed into the sheet, with the keyboard", async () => {
  await teacher.setViewportSize({ width: 1366, height: 900 });
  await teacher.goto(`/en/teaching/sections/${id}/attendance`);
  await expect(teacher.getByTestId("sheet-view")).toBeVisible();
  await teacher.getByLabel("Date of the class").fill(dateInput(-7));
  await teacher.getByTestId("add-session").click();
  const cell = (row: number, column: number) => teacher.locator(`[data-cell="${row}-${column}"]`);
  await expect(cell(0, 1)).toBeVisible();

  await cell(0, 1).focus();
  await teacher.keyboard.type("a");
  await expect(cell(0, 1)).toHaveValue("A");
  await teacher.keyboard.type("x"); // not a code: ignored
  await expect(cell(0, 1)).toHaveValue("A");
  await teacher.keyboard.press("Enter");
  await expect(cell(1, 1)).toBeFocused();
  await teacher.keyboard.type("1");
  await expect(teacher.getByTestId("sheet-percent")).toHaveText(["50%", "100%"]);
  await teacher.getByTestId("save-attendance").click();
  await expect(teacher.getByTestId("gradebook-saved")).toHaveText("Saved.");
  await shot(teacher, "attendance-sheet");
});

test("a class added by mistake is removed after a confirmation", async () => {
  await teacher.getByLabel("Date of the class").fill(dateInput(-1));
  await teacher.getByTestId("add-session").click();
  await expect(teacher.locator('[data-cell="0-2"]')).toBeVisible();
  await teacher.getByTestId("view-day").click();
  await expect(teacher.getByTestId("marked-count")).toHaveText("0 of 2 students marked");
  await teacher.getByTestId("remove-session").click();
  await teacher.getByTestId("remove-session-yes").click();
  await expect(teacher.getByLabel("Class", { exact: true }).locator("option")).toHaveCount(2);
});

test("scores are typed with live totals, and a score above the weight cannot be saved", async () => {
  await teacher.getByTestId("section-tabs").getByRole("link", { name: "Scores" }).click();
  const quiz = teacher.getByLabel("Ann Example, Quiz (10)");
  await quiz.fill("11");
  await expect(teacher.getByTestId("scores-wrong")).toBeVisible();
  await expect(teacher.getByTestId("save-scores")).toBeDisabled();
  await quiz.fill("8.5");
  await teacher.getByLabel("Ben Example, Final exam (40)").fill("30");
  await expect(teacher.getByTestId("total")).toHaveText(["8.67", "30.17"]); // with 1 of 30 classes: 0.17
  await teacher.getByTestId("save-scores").click();
  await expect(teacher.getByTestId("gradebook-saved").first()).toHaveText("Saved.");
  await shot(teacher, "scores");

  const file = await teacher.request.get(`/api/gradebook/${id}/export`);
  expect(file.status()).toBe(200);
  expect(await file.text()).toContain("Ann Example,1,A,1,1,0,0,0,0,50,0.17,,8.5");
});

test("the weights can be changed when they add up to 100", async () => {
  await teacher.getByTestId("grading-rules").locator("summary").click();
  await teacher.getByLabel("Quiz", { exact: true }).fill("15");
  await expect(teacher.getByTestId("weights-sum")).toHaveText("Weights together: 105 of 100");
  await expect(teacher.getByTestId("save-rules")).toBeDisabled();
  await teacher.getByLabel("Lab", { exact: true }).fill("5");
  await teacher.getByTestId("save-rules").click();
  await expect(teacher.getByLabel("Ann Example, Quiz (15)")).toHaveValue("8.5");
});

test("a student sees their own attendance and scores only", async ({ browser }) => {
  const { context: own, page } = await firstLogin(browser, ann);
  await page.goto("/en/registrations");
  await page.getByTestId("my-results-link").click();
  await expect(page.getByTestId("result-card")).toHaveCount(1);
  await expect(page.getByTestId("my-attendance")).toHaveText("50%");
  await expect(page.getByTestId("my-total")).toHaveText("8.67 / 100");
  await expect(page.locator("main")).not.toContainText("Ben Example");
  await page.getByTestId("result-card").locator("summary").click();
  await expect(page.getByTestId("my-marks").getByRole("listitem")).toHaveCount(2);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/km/registrations/results");
  await expect(page.getByTestId("result-card")).toBeVisible();
  expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
  await shot(page, "student-results-km");

  for (const path of [`/en/teaching/sections/${id}/attendance`, `/en/admin/sections/${id}/grades`]) {
    await page.goto(path);
    await expect(page, path).toHaveURL(/\/en\/account$/);
  }
  expect((await page.request.get(`/api/gradebook/${id}/export`)).status()).toBe(403);
  await own.close();
});

test("an administrator has the same pages from the roster; an unknown section is a 404", async () => {
  await admin.goto(`/en/admin/sections/${id}/roster`);
  await admin.getByTestId("section-tabs").getByRole("link", { name: "Scores" }).click();
  await expect(admin.getByTestId("scores-row")).toHaveCount(2);
  expect((await admin.goto("/en/admin/sections/no-such-section/attendance"))?.status()).toBe(404);
  expect((await teacher.goto("/en/teaching/sections/no-such-section/grades"))?.status()).toBe(404);
});

test("in Khmer the pages fit a 320px and a 390px phone", async () => {
  for (const width of [320, 390]) {
    await teacher.setViewportSize({ width, height: 844 });
    for (const view of ["attendance", "grades"]) {
      await teacher.goto(`/km/teaching/sections/${id}/${view}`);
      await expect(teacher.getByRole("heading", { level: 1 })).toHaveText(msg("km", `gradebook.tabs.${view}`));
      expect(await pageOverflow(teacher), `${view} ${width}`).toBeLessThanOrEqual(0);
      expect(await contentOverflow(teacher), `${view} ${width}`).toBeLessThanOrEqual(0);
    }
  }
});

test("on a narrow laptop the name and the total stay in view while the scores scroll; the fields are equally wide", async () => {
  await teacher.setViewportSize({ width: 800, height: 768 });
  await teacher.goto(`/en/teaching/sections/${id}/grades`);
  const row = teacher.getByTestId("scores-row").first();
  const panel = teacher.locator('[data-slot="table-container"]').filter({ has: teacher.getByTestId("scores-table") });
  expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth), "the table is wider than its panel").toBeGreaterThan(0);
  for (const left of [0, 10_000]) {
    await panel.evaluate((el, x) => el.scrollTo({ left: x }), left);
    const box = (await panel.boundingBox())!;
    const name = (await row.getByRole("cell").first().boundingBox())!;
    const total = (await row.getByTestId("total").boundingBox())!;
    expect(name.x).toBeGreaterThanOrEqual(box.x - 1);
    expect(total.x + total.width).toBeLessThanOrEqual(box.x + box.width + 1);
  }
  const widths = await row.getByRole("textbox").evaluateAll((inputs) => inputs.map((input) => Math.round(input.getBoundingClientRect().width)));
  expect(new Set(widths).size).toBe(1);
});
