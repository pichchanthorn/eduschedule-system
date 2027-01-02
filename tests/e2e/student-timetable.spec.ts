import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import {
  activeRegistrations,
  cambodiaInput,
  chooseOptionContaining,
  contentOverflow,
  createCourse,
  createStudent,
  createTerm,
  dateInput,
  db,
  firstLogin,
  msg,
  openAdmin,
  pageOverflow,
  sectionIdOf,
  shot,
  squash,
  watchConsole,
  type CreatedStudent,
  type Locale,
} from "./support/flows";

// Student Timetable: the weekly schedule of a section (set by an administrator), the student's own timetable, and the
// refusal of overlapping classes for a student, an administrator, and an administrator's Change Section.
// Runs against the disposable "_e2e" database, with its own catalog. The terms are relative to "now" (Cambodia time).

const T1 = { code: "TT-NOW", nameEn: "Timetable Running Term" };
const T2 = { code: "TT-NEXT", nameEn: "Timetable Next Term" };
const C = {
  A: { code: "TTA101", titleEn: "Timetable Course A" },
  B: { code: "TTB102", titleEn: "Timetable Course B" },
  C: { code: "TTC103", titleEn: "Timetable Course C" },
  D: { code: "TTD104", titleEn: "Timetable Course D" },
  E: { code: "TTE105", titleEn: "Timetable Course E" },
};
const INSTRUCTOR = "Dr. Sok Dara";

type Meeting = { day: number; start: string; end: string; room?: string; building?: string };

test.describe.configure({ mode: "serial" });

let adminContext: BrowserContext;
let admin: Page;
let studentContext: BrowserContext;
let student: Page;
let sokha: CreatedStudent;
let rina: CreatedStudent;

const dayName = (locale: Locale, day: number) => msg(locale, `schedule.days.${day}`);

/** Creates a section through the form with its weekly meetings, and publishes it unless told not to. */
async function createScheduledSection(page: Page, s: { course: { code: string; titleEn: string }; term: { code: string; nameEn: string }; code: string; capacity: number; instructor?: string; meetings: Meeting[]; publish?: boolean }) {
  await page.goto("/en/admin/sections/new");
  await page.getByLabel("Course", { exact: true }).selectOption({ label: `${s.course.code} — ${s.course.titleEn}` });
  await page.getByLabel("Term", { exact: true }).selectOption({ label: `${s.term.code} — ${s.term.nameEn}` });
  await page.getByLabel("Section code").fill(s.code);
  await page.getByLabel("Capacity").fill(String(s.capacity));
  if (s.instructor) await page.getByLabel("Instructor name").fill(s.instructor);
  for (const [i, m] of s.meetings.entries()) {
    await page.getByTestId("meeting-add").click();
    const row = page.getByTestId(`meeting-row-${i}`);
    await row.getByLabel("Day").selectOption(String(m.day));
    await row.getByLabel("Start time").fill(m.start);
    await row.getByLabel("End time").fill(m.end);
    if (m.room) await row.getByLabel("Room", { exact: true }).fill(m.room);
    if (m.building) await row.getByLabel("Building").fill(m.building);
  }
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page).toHaveURL(/\/en\/admin\/sections$/);
  if (s.publish === false) return;
  await page.getByRole("link", { name: `Edit ${s.course.code} ${s.code} ${s.term.code}` }).click();
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await page.getByTestId("section-confirm-yes").click();
  await expect(page.getByTestId("section-status")).toHaveText("Published");
}

const registerOn = async (page: Page, course: string, section: string, term: string) => {
  await page.goto(`/en/sections/${await sectionIdOf(course, section, term)}`);
  await page.getByTestId("register-button").click();
  // The check either names what stands in the way or offers the confirmation; only confirming registers.
  await expect(page.getByTestId("register-error").or(page.getByTestId("register-confirm"))).toBeVisible();
  if (await page.getByTestId("register-confirm").isVisible()) await page.getByTestId("register-confirm").click();
};

const conflictText = (locale: Locale, course: string, section: string, day: number, start: string, end: string) =>
  msg(locale, "errors.SCHEDULE_CONFLICT", { course: `${course} ${Object.values(C).find((c) => c.code === course)!.titleEn}`, section, day: dayName(locale, day), start, end });

test.beforeAll(async ({ browser }) => {
  test.setTimeout(300_000);
  ({ context: adminContext, page: admin } = await openAdmin(browser));
  for (const c of Object.values(C)) await createCourse(admin, c);
  // T1 runs now (registration open); T2 starts later, also open for registration.
  await createTerm(admin, { ...T1, start: dateInput(-7), end: dateInput(90), opens: cambodiaInput(-10), closes: cambodiaInput(30) });
  await createTerm(admin, { ...T2, start: dateInput(120), end: dateInput(200), opens: cambodiaInput(-10), closes: cambodiaInput(60) });

  await createScheduledSection(admin, {
    course: C.A, term: T1, code: "A", capacity: 5, instructor: INSTRUCTOR,
    meetings: [{ day: 1, start: "09:00", end: "10:30", room: "101", building: "North" }, { day: 3, start: "09:00", end: "10:30", room: "101", building: "North" }],
  });
  await createScheduledSection(admin, { course: C.B, term: T1, code: "A", capacity: 5, meetings: [{ day: 1, start: "10:00", end: "11:30", room: "202" }] }); // overlaps TTA101 on Monday
  await createScheduledSection(admin, { course: C.B, term: T1, code: "B", capacity: 5, meetings: [{ day: 2, start: "14:00", end: "15:30" }] });
  await createScheduledSection(admin, { course: C.B, term: T1, code: "C", capacity: 5, meetings: [{ day: 4, start: "08:00", end: "09:00" }] });
  await createScheduledSection(admin, { course: C.C, term: T1, code: "A", capacity: 5, meetings: [{ day: 1, start: "10:30", end: "12:00" }] }); // touches TTA101's end
  await createScheduledSection(admin, { course: C.D, term: T1, code: "A", capacity: 5, meetings: [] }); // no fixed time
  await createScheduledSection(admin, { course: C.E, term: T2, code: "A", capacity: 5, meetings: [{ day: 5, start: "09:00", end: "10:00" }] });

  sokha = await createStudent(admin, { name: "Time Sokha", email: "time-sokha@example.com", type: "EXTERNAL" });
  rina = await createStudent(admin, { name: "Time Rina", email: "time-rina@example.com", type: "EXTERNAL" });
  ({ context: studentContext, page: student } = await firstLogin(browser, sokha));
});

test.afterAll(async () => {
  await studentContext?.close();
  await adminContext?.close();
});

// --- the administrator sets the schedule -----------------------------------------------------------------------------

test("the admin list and the student pages show the schedule, and a section with none says so", async () => {
  await admin.goto("/en/admin/sections");
  const row = admin.getByRole("row").filter({ has: admin.getByRole("link", { name: `Edit ${C.A.code} A ${T1.code}` }) });
  await expect(row.getByTestId("schedule-summary")).toContainText("Mon, Wed 09:00–10:30");
  await expect(row.getByTestId("schedule-summary")).toContainText("Building North, Room 101");
  await expect(row.getByTestId("schedule-summary")).toContainText(INSTRUCTOR);
  const none = admin.getByRole("row").filter({ has: admin.getByRole("link", { name: `Edit ${C.D.code} A ${T1.code}` }) });
  await expect(none).toContainText("No fixed time");
  await shot(admin, "70-admin-sections-schedule");

  await student.goto(`/en/sections/${await sectionIdOf(C.A.code, "A", T1.code)}`);
  await expect(student.getByTestId("section-schedule")).toContainText("Mon, Wed 09:00–10:30");
  await expect(student.getByTestId("section-schedule")).toContainText(INSTRUCTOR);
  await student.goto(`/en/sections/${await sectionIdOf(C.D.code, "A", T1.code)}`);
  await expect(student.getByTestId("section-schedule")).toContainText("No fixed time");
});

test("a bad schedule is refused in the form with a message on the right row", async () => {
  await admin.goto("/en/admin/sections/new");
  await admin.getByLabel("Course", { exact: true }).selectOption({ label: `${C.E.code} — ${C.E.titleEn}` });
  await admin.getByLabel("Term", { exact: true }).selectOption({ label: `${T1.code} — ${T1.nameEn}` });
  await admin.getByLabel("Section code").fill("Z");
  await admin.getByLabel("Capacity").fill("5");
  await admin.getByTestId("meeting-add").click();
  const row = admin.getByTestId("meeting-row-0");
  await row.getByLabel("Start time").fill("11:00");
  await row.getByLabel("End time").fill("10:00");
  await admin.getByRole("button", { name: "Create" }).click();
  await expect(row).toContainText(msg("en", "validation.endTimeAfterStart"));
  await expect(admin).toHaveURL(/\/admin\/sections\/new$/);
  expect(await db(async (c) => (await c.query(`SELECT 1 FROM section WHERE section_code = 'Z'`)).rowCount)).toBe(0);
});

test("after publishing, days and times are locked but the room, building and instructor can still change", async () => {
  await admin.goto("/en/admin/sections");
  await admin.getByRole("link", { name: `Edit ${C.A.code} A ${T1.code}` }).click();
  await expect(admin.getByText(msg("en", "schedule.lockedNotice"))).toBeVisible();
  await expect(admin.getByTestId("meeting-0-locked")).toContainText("Monday");
  await expect(admin.getByLabel("Start time")).toHaveCount(0);
  await expect(admin.getByTestId("meeting-add")).toHaveCount(0);
  await admin.getByLabel("Room", { exact: true }).first().fill("305");
  await admin.getByLabel("Instructor name").fill("Dr. Sok Dara Jr.");
  await admin.getByRole("button", { name: "Save changes" }).click();
  await expect(admin).toHaveURL(/\/en\/admin\/sections$/);
  const row = admin.getByRole("row").filter({ has: admin.getByRole("link", { name: `Edit ${C.A.code} A ${T1.code}` }) });
  await expect(row.getByTestId("schedule-summary")).toContainText("Room 305");
  await expect(row.getByTestId("schedule-summary")).toContainText("Dr. Sok Dara Jr.");
  await expect(row.getByTestId("schedule-summary")).toContainText("09:00–10:30");
});

// --- conflicts --------------------------------------------------------------------------------------------------------

test("a student is refused an overlapping section, with the clashing course and time named; back-to-back and no-time sections work", async () => {
  await registerOn(student, C.A.code, "A", T1.code);
  await expect(student.getByTestId("register-status")).toContainText("Registration complete");

  await registerOn(student, C.B.code, "A", T1.code); // Monday 10:00–11:30 against Monday 09:00–10:30
  const error = student.getByTestId("register-error");
  await expect(error).toHaveAttribute("data-code", "SCHEDULE_CONFLICT");
  await expect(error).toHaveText(conflictText("en", C.A.code, "A", 1, "09:00", "10:30"));
  // The check found it, so there is nothing to confirm, and the way out is another class.
  await expect(student.getByTestId("register-step-2")).toHaveAttribute("data-state", "problem");
  await expect(student.getByTestId("register-confirm")).toHaveCount(0);
  await expect(student.getByTestId("register-choose-other")).toBeVisible();
  await shot(student, "71-student-conflict");
  expect(await db(async (c) => (await c.query(`SELECT 1 FROM registration WHERE student_id = $1`, [sokha.id])).rowCount)).toBe(1);

  await registerOn(student, C.C.code, "A", T1.code); // starts when the other ends
  await expect(student.getByTestId("register-status")).toContainText("Registration complete");
  await registerOn(student, C.D.code, "A", T1.code); // no fixed time
  await expect(student.getByTestId("register-status")).toContainText("Registration complete");
});

test("registering takes three steps, and checking alone registers nothing", async ({ browser }) => {
  const steps = await createStudent(admin, { name: "Time Steps", email: "time-steps@example.com", type: "EXTERNAL" });
  const { context, page } = await firstLogin(browser, steps);
  const sectionId = await sectionIdOf(C.B.code, "C", T1.code);
  await page.goto(`/en/sections/${sectionId}`);
  await expect(page.getByTestId("register-step-1")).toHaveAttribute("data-state", "done");
  await expect(page.getByTestId("register-step-2")).toHaveAttribute("data-state", "current");
  await page.getByTestId("register-button").click();
  await expect(page.getByTestId("register-checked")).toBeVisible();
  await expect(page.getByTestId("register-step-3")).toHaveAttribute("data-state", "current");
  expect(await activeRegistrations(sectionId)).toBe(0);
  await page.getByTestId("register-confirm").click();
  await expect(page.getByTestId("register-status")).toContainText("Registration complete");
  await expect(page.getByTestId("register-step-3")).toHaveAttribute("data-state", "done");
  expect(await activeRegistrations(sectionId)).toBe(1);
  await page.getByTestId("register-see-timetable").click();
  await expect(page.getByTestId("timetable-entry")).toHaveAttribute("data-course", C.B.code);
  await page.goto("/en/registrations");
  await page.getByTestId("cancel-open").click();
  await page.getByTestId("cancel-confirm-yes").click();
  await expect(page.getByTestId("registration-status")).toContainText("Cancelled");
  await context.close();
});

test("the browse page finds sections by text, day, time and instructor", async () => {
  const term = await termIdOf(T1.code);
  await student.goto(`/en/sections?term=${term}`);
  const form = student.getByTestId("browse-filter");
  const cards = student.getByTestId("section-card");
  await expect(cards).toHaveCount(6);
  await form.getByLabel("Day").selectOption({ label: "Monday" });
  await form.getByRole("button", { name: "Apply" }).click();
  await expect(student.getByTestId("browse-count")).toHaveText("Showing 3 of 6 sections");
  await expect(cards).toHaveCount(3);
  await form.getByRole("searchbox").fill(C.A.code.toLowerCase());
  await form.getByRole("button", { name: "Search" }).click();
  await expect(cards).toHaveCount(1);
  await expect(form.getByLabel("Day")).toHaveValue("1");
  await student.getByTestId("browse-clear").click();
  await expect(cards).toHaveCount(6);
  await expect(form.getByLabel("Day")).toHaveValue("");
  await form.getByLabel("Instructor").selectOption({ index: 1 });
  await form.getByLabel("Time").selectOption("evening");
  await form.getByRole("button", { name: "Apply" }).click();
  await expect(student.getByTestId("browse-no-match")).toBeVisible();
  // A hand-written address with values that do not exist is not filtered, and not an error.
  await student.goto(`/en/sections?term=${term}&day=9&time=noon&instructor=Nobody`);
  await expect(cards).toHaveCount(6);
  await expect(student.getByTestId("browse-count")).toHaveCount(0);
});

test("the student's home page shows the next class first", async () => {
  await student.goto("/en/account");
  const card = student.getByTestId("next-class");
  await expect(card).toHaveAttribute("data-course", new RegExp(`^(${C.A.code}|${C.C.code})$`));
  await expect(card.getByTestId("section-chip")).toHaveText("Section A");
  expect(await pageOverflow(student)).toBeLessThanOrEqual(0);
  await card.getByRole("link", { name: "View timetable" }).click();
  await expect(student).toHaveURL(/\/en\/timetable$/);
});

test("an administrator cannot bypass the conflict when adding a registration", async () => {
  await admin.goto(`/en/admin/students/${sokha.id}?tab=registrations`);
  await admin.getByTestId("add-registration").click();
  await chooseOptionContaining(admin.getByTestId("add-section"), `${C.B.code} ${C.B.titleEn} · ${T1.code} · A (`);
  await admin.getByTestId("add-confirm").click();
  await expect(admin.getByRole("dialog").getByRole("alert")).toHaveText(conflictText("en", C.A.code, "A", 1, "09:00", "10:30"));
  await admin.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  expect(await db(async (c) => (await c.query(`SELECT 1 FROM registration r JOIN section s ON s.id = r.section_id JOIN course c ON c.id = s.course_id WHERE r.student_id = $1 AND c.code = $2`, [sokha.id, C.B.code])).rowCount)).toBe(0);
});

test("Change Section is checked the same way, and a clash-free change works", async () => {
  // Rina: TTA101 (Mon 09:00) and TTB102 section B (Tue 14:00). Moving TTB102 to section A (Mon 10:00) must be refused.
  await admin.goto(`/en/admin/students/${rina.id}?tab=registrations`);
  for (const [course, section] of [[C.A, "A"], [C.B, "B"]] as const) {
    await admin.getByTestId("add-registration").click();
    await chooseOptionContaining(admin.getByTestId("add-section"), `${course.code} ${course.titleEn} · ${T1.code} · ${section} (`);
    await admin.getByTestId("add-confirm").click();
    await expect(admin.getByRole("dialog")).toBeHidden();
  }
  const card = admin.getByTestId("registrations-table").locator("li").filter({ hasText: C.B.code }).filter({ hasText: "Section: B" });
  await card.getByRole("button", { name: /Change/ }).click();
  await chooseOptionContaining(admin.getByTestId("change-target"), "A (");
  await admin.getByTestId("change-reason").selectOption({ label: "Schedule conflict" });
  await admin.getByTestId("change-confirm").click();
  await expect(admin.getByRole("dialog").getByRole("alert")).toHaveText(conflictText("en", C.A.code, "A", 1, "09:00", "10:30"));
  await shot(admin, "72-change-conflict");

  // Section C (Thursday) is free: the change goes through.
  await chooseOptionContaining(admin.getByTestId("change-target"), "C (");
  await admin.getByTestId("change-confirm").click();
  await expect(admin.getByRole("dialog")).toBeHidden();
  const sections = await db(async (c) => (await c.query<{ section_code: string; status: string }>(`SELECT s.section_code, r.status::text AS status FROM registration r JOIN section s ON s.id = r.section_id JOIN course c ON c.id = s.course_id WHERE r.student_id = $1 AND c.code = $2 ORDER BY r.registered_at`, [rina.id, C.B.code])).rows);
  expect(sections).toEqual([{ section_code: "B", status: "CANCELLED" }, { section_code: "C", status: "ACTIVE" }]);
});

// --- the timetable ----------------------------------------------------------------------------------------------------

test("the student's timetable shows only their own classes by day, with place, instructor and the no-fixed-time list", async () => {
  const errors = watchConsole(student);
  await student.goto("/en/timetable");
  await expect(student.getByRole("heading", { level: 1, name: "Timetable" })).toBeVisible();
  await expect(student.getByTestId("student-nav").getByRole("link", { name: "Timetable" })).toHaveAttribute("aria-current", "page");
  await expect(student.getByTestId("timetable-term")).toContainText(T1.code);

  const entries = student.getByTestId("timetable-entry");
  await expect(entries).toHaveCount(3); // TTA101 Mon and Wed, TTC103 Mon
  const monday = student.getByTestId("timetable-day-1").getByTestId("timetable-entry");
  await expect(monday).toHaveCount(2);
  await expect(monday.nth(0)).toHaveAttribute("data-course", C.A.code); // 09:00 before 10:30
  await expect(monday.nth(0)).toHaveAttribute("data-start", "09:00");
  await expect(monday.nth(1)).toHaveAttribute("data-course", C.C.code);
  await expect(monday.nth(0)).toContainText("09:00–10:30");
  await expect(monday.nth(0)).toContainText("Building North, Room 305");
  await expect(monday.nth(0)).toContainText("Dr. Sok Dara Jr.");
  await expect(student.getByTestId("timetable-day-3").getByTestId("timetable-entry")).toHaveCount(1);
  await expect(student.getByTestId("timetable-day-2").getByTestId("timetable-no-classes")).toBeVisible();

  // The section with no fixed time is listed apart; nothing from another student or another term is here.
  await expect(student.getByTestId("timetable-unscheduled-entry")).toHaveCount(1);
  await expect(student.getByTestId("timetable-unscheduled-entry")).toContainText(C.D.code);
  await expect(student.getByText(C.E.code)).toHaveCount(0);
  await expect(student.getByText(C.B.code)).toHaveCount(0);

  // The week range is Monday to Sunday and today's column is marked.
  await expect(student.getByTestId("timetable-week-range")).not.toBeEmpty();
  await expect(student.locator('[data-testid^="timetable-day-"][data-today="true"]')).toHaveCount(1);
  await shot(student, "73-timetable");
  expect(errors).toEqual([]);
});

test("week navigation stays inside the term, and 'This week' brings the student back", async () => {
  await student.goto("/en/timetable");
  const before = squash(await student.getByTestId("timetable-week-range").textContent());
  await student.getByTestId("week-next").click();
  await expect(student.getByTestId("timetable-week-range")).not.toHaveText(before);
  await expect(student.getByTestId("week-this")).toBeVisible();
  await student.getByTestId("week-this").click();
  await expect(student.getByTestId("timetable-week-range")).toHaveText(before);
  await expect(student.getByTestId("week-this")).toHaveCount(0);

  // The month calendar opens the week of the day that is chosen, and marks today.
  const month = student.getByTestId("timetable-month");
  await expect(month.locator('[aria-current="date"]')).toHaveCount(1);
  const thisMonday = await student.getByTestId("timetable-day-1").getAttribute("data-date");
  await month.locator(`a:not([href*="week=${thisMonday}"])`).first().click();
  await expect(student.getByTestId("week-this")).toBeVisible();
  await student.getByTestId("week-this").click();
  await expect(student.getByTestId("timetable-week-range")).toHaveText(before);

  // The term started last week: one step back is the first week, and no further.
  await student.getByTestId("week-previous").click();
  await expect(student.getByTestId("week-previous")).toHaveAttribute("aria-disabled", "true");
  // A hand-written date far outside the term is brought back inside it, not an error.
  await student.goto("/en/timetable?week=2001-01-01");
  await expect(student.getByTestId("timetable-week-range")).toBeVisible();
  await student.goto("/en/timetable?week=not-a-date&term=nonsense");
  await expect(student.getByTestId("timetable-term")).toContainText(T1.code);
});

test("a second term appears as a choice, and each term shows only its own classes", async () => {
  await registerOn(student, C.E.code, "A", T2.code);
  await expect(student.getByTestId("register-status")).toContainText("Registration complete");
  await student.goto("/en/timetable");
  const terms = student.getByTestId("timetable-terms");
  await expect(terms).toBeVisible();
  await expect(terms.getByRole("link")).toHaveCount(2);
  await terms.getByRole("link", { name: T2.code }).click();
  await expect(student.getByTestId("timetable-term")).toContainText(T2.code);
  await expect(student.getByTestId("timetable-entry")).toHaveCount(1);
  await expect(student.getByTestId("timetable-entry")).toHaveAttribute("data-course", C.E.code);
  await expect(student.getByTestId("timetable-unscheduled")).toHaveCount(0);
});

test("cancelling a registration takes the class off the timetable", async () => {
  await student.goto("/en/registrations");
  const card = student.getByTestId("registration-card").filter({ hasText: C.C.code });
  await card.getByTestId("cancel-open").click();
  await student.getByTestId("cancel-confirm-yes").click();
  await expect(card.getByTestId("registration-status")).toContainText("Cancelled");
  await student.goto(`/en/timetable?term=${await termIdOf(T1.code)}`);
  await expect(student.getByTestId("timetable-entry")).toHaveCount(2);
  await expect(student.getByTestId("timetable-day-1").getByTestId("timetable-entry")).toHaveCount(1);
  // The freed time can be registered again.
  await registerOn(student, C.C.code, "A", T1.code);
  await expect(student.getByTestId("register-status")).toContainText("Registration complete");
});

test("a student with no registrations sees an empty state with a way to browse", async ({ browser }) => {
  const fresh = await createStudent(admin, { name: "Time Empty", email: "time-empty@example.com", type: "EXTERNAL" });
  const { context, page } = await firstLogin(browser, fresh);
  await page.goto("/en/timetable");
  await expect(page.getByTestId("timetable-empty")).toContainText("You have no registered sections yet");
  // The student menu has a link with the same name, so the way to browse is looked for inside the empty state.
  await page.getByTestId("timetable-empty").getByRole("link", { name: "Browse sections" }).click();
  await expect(page).toHaveURL(/\/en\/sections/);
  await context.close();
});

test("the timetable is for signed-in students only", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/en/timetable");
  await expect(page).toHaveURL(/\/en\/login/);
  await context.close();
  // An administrator is not a student: they are sent away from the student pages.
  await admin.goto("/en/timetable");
  await expect(admin).not.toHaveURL(/\/en\/timetable/);
});

const termIdOf = (code: string) => db(async (c) => (await c.query<{ id: string }>(`SELECT id FROM term WHERE code = $1`, [code])).rows[0]!.id);

// --- Khmer ----------------------------------------------------------------------------------------------------------

test("in Khmer: the conflict message, the timetable and the form read in Khmer", async ({ browser }) => {
  const errors: string[] = [];
  const context = await browser.newContext({ locale: "km-KH" });
  const page = await context.newPage();
  errors.push(...watchConsole(page));
  await page.goto("/km/login");
  const panel = page.getByRole("tabpanel");
  await panel.getByLabel(msg("km", "signIn.email")).fill(sokha.email);
  await panel.getByLabel(msg("km", "signIn.password"), { exact: true }).fill(process.env.E2E_BBU_NEW_PASSWORD!);
  await panel.getByRole("button", { name: msg("km", "signIn.submit"), exact: true }).click();
  await expect(page).toHaveURL(/\/km\/account$/);

  await page.goto("/km/timetable");
  await expect(page.getByRole("heading", { level: 1, name: msg("km", "timetable.title") })).toBeVisible();
  await expect(page.getByTestId("student-nav").getByRole("link", { name: msg("km", "studentNav.timetable") })).toBeVisible();
  await expect(page.getByTestId("timetable-day-1")).toContainText(msg("km", "schedule.daysShort.1"));
  await expect(page.getByTestId("timetable-day-2").getByTestId("timetable-no-classes")).toHaveText(msg("km", "timetable.noClasses"));
  await expect(page.getByTestId("timetable-unscheduled")).toContainText(msg("km", "timetable.noFixedTimeTitle"));
  await shot(page, "74-timetable-km");

  // A conflict is explained in Khmer, naming the clashing course.
  await page.goto(`/km/sections/${await sectionIdOf(C.B.code, "A", T1.code)}`);
  await page.getByTestId("register-button").click();
  await expect(page.getByTestId("register-error")).toHaveText(conflictText("km", C.A.code, "A", 1, "09:00", "10:30"));

  // The admin section form, in Khmer.
  const admin2 = await openAdmin(browser, "km");
  await admin2.page.goto("/km/admin/sections/new");
  await expect(admin2.page.getByTestId("section-meetings")).toContainText(msg("km", "schedule.heading"));
  await admin2.page.getByTestId("meeting-add").click();
  await expect(admin2.page.getByTestId("meeting-row-0")).toContainText(msg("km", "schedule.startTime"));
  await admin2.context.close();
  await context.close();
  expect(errors).toEqual([]);
});

// --- first schedule for a published section ----------------------------------------------------------------------------

test("a published section with no schedule gets its first one only if no registered student would clash; then the days and times are locked", async ({ browser }) => {
  // TTD104 A is published, has no days and times, and Sokha is registered in it. Sokha also has TTA101 on Monday 09:00-10:30.
  const sectionId = await sectionIdOf(C.D.code, "A", T1.code);
  const clash = (locale: Locale) =>
    msg(locale, "errors.STUDENT_SCHEDULE_CONFLICT", { count: 1, student: "Time Sokha", course: `${C.A.code} ${C.A.titleEn}`, section: "A", day: dayName(locale, 1), start: "09:00", end: "10:30" });
  const addMeeting = async (page: Page, day: number, start: string, end: string) => {
    await page.getByTestId("meeting-add").click();
    await page.locator("#meeting-0-day").selectOption(String(day));
    await page.locator("#meeting-0-start").fill(start);
    await page.locator("#meeting-0-end").fill(end);
  };

  // In Khmer first: the form explains that this is the one chance, and a clash is refused in Khmer.
  const kmAdmin = await openAdmin(browser, "km");
  await kmAdmin.page.goto(`/km/admin/sections/${sectionId}`);
  await expect(kmAdmin.page.getByTestId("first-schedule-notice")).toContainText(msg("km", "schedule.firstScheduleNotice"));
  await addMeeting(kmAdmin.page, 1, "09:30", "10:30"); // overlaps TTA101 on Monday
  await kmAdmin.page.locator("form").getByRole("button", { name: msg("km", "catalog.actions.save") }).click();
  const kmText = clash("km");
  await expect(kmAdmin.page.getByRole("alert").filter({ hasText: kmText.slice(0, 20) })).toHaveText(kmText);
  await kmAdmin.context.close();

  // In English: the same clash is refused, with the student and their other class named, and nothing is saved.
  await admin.goto(`/en/admin/sections/${sectionId}`);
  await expect(admin.getByTestId("first-schedule-notice")).toContainText("You can set them once");
  await addMeeting(admin, 1, "09:30", "10:30");
  await admin.getByRole("button", { name: "Save changes" }).click();
  await expect(admin.getByRole("alert").filter({ hasText: "This schedule cannot be saved" })).toHaveText(clash("en"));
  await expect(admin).toHaveURL(new RegExp(`/en/admin/sections/${sectionId}$`));
  expect(await db(async (c) => (await c.query(`SELECT 1 FROM section_meeting WHERE section_id = $1`, [sectionId])).rowCount)).toBe(0);
  await shot(admin, "77-first-schedule-clash");

  // A different time works.
  await admin.locator("#meeting-0-day").selectOption("2");
  await admin.locator("#meeting-0-start").fill("09:00");
  await admin.locator("#meeting-0-end").fill("10:00");
  await admin.getByLabel("Room", { exact: true }).fill("12");
  await admin.getByRole("button", { name: "Save changes" }).click();
  await expect(admin).toHaveURL(/\/en\/admin\/sections$/);
  const row = admin.getByRole("row").filter({ has: admin.getByRole("link", { name: `Edit ${C.D.code} A ${T1.code}` }) });
  await expect(row.getByTestId("schedule-summary")).toContainText("Tue 09:00–10:00");
  await expect(row.getByTestId("schedule-summary")).toContainText("Room 12");

  // Now it is locked like any scheduled published section: the times are text, there is no way to add a day, the room can still change.
  await admin.goto(`/en/admin/sections/${sectionId}`);
  await expect(admin.getByTestId("first-schedule-notice")).toHaveCount(0);
  await expect(admin.getByText(msg("en", "schedule.lockedNotice"))).toBeVisible();
  await expect(admin.getByTestId("meeting-0-locked")).toContainText("Tuesday");
  await expect(admin.getByTestId("meeting-add")).toHaveCount(0);
  // The saved value arrives with hydration; typing before that would land beside it.
  await expect(admin.getByLabel("Room", { exact: true })).toHaveValue("12");
  await admin.getByLabel("Room", { exact: true }).fill("14");
  await admin.getByRole("button", { name: "Save changes" }).click();
  await expect(admin).toHaveURL(/\/en\/admin\/sections$/);
  expect(await db(async (c) => (await c.query<{ day: number; start: string; room: string }>(`SELECT day_of_week AS day, start_time::text AS start, room FROM section_meeting WHERE section_id = $1`, [sectionId])).rows)).toEqual([{ day: 2, start: "09:00:00", room: "14" }]);

  // The student's timetable now has the class on Tuesday, and the "no fixed time" list is gone.
  await student.goto(`/en/timetable?term=${await termIdOf(T1.code)}`);
  await expect(student.getByTestId("timetable-day-2").getByTestId("timetable-entry")).toHaveAttribute("data-course", C.D.code);
  await expect(student.getByTestId("timetable-unscheduled")).toHaveCount(0);
});

// --- responsive -----------------------------------------------------------------------------------------------------

for (const [name, size] of [["phone", { width: 390, height: 844 }], ["tablet", { width: 820, height: 1180 }], ["desktop", { width: 1440, height: 900 }]] as const) {
  test(`the timetable fits the ${name} screen without the page scrolling sideways`, async () => {
    await student.setViewportSize(size);
    for (const locale of ["en", "km"] as const) {
      await student.goto(`/${locale}/timetable?term=${await termIdOf(T1.code)}`);
      await expect(student.getByTestId("timetable")).toBeVisible();
      expect(await pageOverflow(student)).toBeLessThanOrEqual(0);
      expect(await contentOverflow(student)).toBeLessThanOrEqual(0);
      const days = student.locator('[data-testid^="timetable-day-"]');
      await expect(days).toHaveCount(7);
      const boxes = await days.evaluateAll((els) => els.map((e) => e.getBoundingClientRect()));
      // One day under another on every screen: every day uses the full width, in order.
      expect(new Set(boxes.map((b) => Math.round(b.left))).size).toBe(1);
      for (let i = 1; i < boxes.length; i += 1) expect(boxes[i]!.top).toBeGreaterThan(boxes[i - 1]!.top);
      // The month calendar is beside the week where there is room for both, and below it elsewhere.
      const month = (await student.getByTestId("timetable-month").boundingBox())!;
      if (name === "desktop") expect(month.x).toBeGreaterThan(boxes[0]!.right);
      else expect(month.y).toBeGreaterThan(boxes[6]!.bottom);
      await shot(student, `75-timetable-${name}-${locale}`);
    }
    // The admin form and list fit too.
    await student.setViewportSize({ width: 1280, height: 800 });
  });
}

test("on phones the week arrows stay beside the dates, and every name in the tab bar is on one line", async () => {
  for (const width of [320, 375]) {
    await student.setViewportSize({ width, height: 812 });
    for (const locale of ["en", "km"] as const) {
      await student.goto(`/${locale}/timetable?term=${await termIdOf(T1.code)}`);
      const middle = async (id: string) => {
        const box = (await student.getByTestId(id).boundingBox())!;
        return box.y + box.height / 2;
      };
      expect(Math.abs((await middle("week-previous")) - (await middle("week-next"))), `${locale} ${width}`).toBeLessThan(2);
      const tabs = await student.getByTestId("student-nav").getByRole("link").evaluateAll((links) =>
        links.map((link) => {
          const label = [...link.querySelectorAll("span")].filter((span) => span.textContent && span.getClientRects().length > 0).at(-1)!;
          const [text, tab] = [label.getBoundingClientRect(), link.getBoundingClientRect()];
          return { name: label.textContent, oneLine: text.height < 1.5 * parseFloat(getComputedStyle(label).lineHeight), inside: text.left > tab.left && text.right < tab.right };
        }),
      );
      expect(tabs).toHaveLength(5);
      for (const tab of tabs) expect(tab, `${locale} ${width}`).toMatchObject({ oneLine: true, inside: true });
    }
  }
  await student.setViewportSize({ width: 1280, height: 800 });
});

test("the admin section form and list fit a phone screen", async ({ browser }) => {
  const { context, page } = await openAdmin(browser);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/en/admin/sections");
  expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
  await page.goto("/en/admin/sections/new");
  await page.getByTestId("meeting-add").click();
  await page.getByTestId("meeting-add").click();
  expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
  await shot(page, "76-section-form-phone");
  await context.close();
});
