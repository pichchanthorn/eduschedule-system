import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import {
  cambodiaInput,
  chooseOptionContaining,
  contentOverflow,
  createCourse,
  createDepartment,
  createPublishedSection,
  createStudent,
  createTerm,
  dateInput,
  db,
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
  type Locale,
} from "./support/flows";

// Admin Section Roster. Runs against the disposable "_e2e" database. Other specs leave data in it, so everything asserted here belongs to the
// term and courses this spec creates.
//
//  Term RST-OPEN (registration open now):
//    RST101 A  capacity 3, instructor "Dr. Roster Rina": stuA (BBU, "Roster Dept") and stuB (External) added by an administrator;
//                          stuC registers himself and cancels.   => 2 active, 1 seat left, 1 cancelled
//    RST101 B  capacity 5, nobody                              => empty roster
//    RST102 A  capacity 1: stuC registers himself              => full
//    RST102 B  a draft                                         => no seats yet

const DEPT = "Roster Dept";
const C1 = { code: "RST101", titleEn: "Roster Course One" };
const C2 = { code: "RST102", titleEn: "Roster Course Two" };
const TERM = { code: "RST-OPEN", nameEn: "Roster Open Term" };

test.describe.configure({ mode: "serial" });

let adminContext: BrowserContext;
let admin: Page;
let stuA: CreatedStudent;
let stuB: CreatedStudent;
let stuC: CreatedStudent;
const ids = { s1: "", s2: "", s3: "", s4: "" };

const rosterUrl = (id: string, locale: Locale = "en") => `/${locale}/admin/sections/${id}/roster`;
const stat = (page: Page, key: "capacity" | "active" | "remaining") => page.getByTestId(`roster-stat-${key}`).locator("dd").first();

async function adminAdd(page: Page, student: CreatedStudent, optionText: string) {
  await page.goto(`/en/admin/students/${student.id}?tab=registrations`);
  await page.getByTestId("add-registration").click();
  await chooseOptionContaining(page.getByTestId("add-section"), optionText);
  await page.getByTestId("add-confirm").click();
  await expect(page.getByRole("dialog")).toBeHidden();
}

test.beforeAll(async ({ browser }) => {
  test.setTimeout(300_000);
  ({ context: adminContext, page: admin } = await openAdmin(browser));
  await createDepartment(admin, DEPT);
  await createCourse(admin, C1);
  await createCourse(admin, C2);
  await createTerm(admin, { ...TERM, start: dateInput(40), end: dateInput(120), opens: cambodiaInput(-2), closes: cambodiaInput(30) });
  await createPublishedSection(admin, { course: C1, term: TERM, code: "A", capacity: 3 });
  await createPublishedSection(admin, { course: C1, term: TERM, code: "B", capacity: 5 });
  await createPublishedSection(admin, { course: C2, term: TERM, code: "A", capacity: 1 });
  await createPublishedSection(admin, { course: C2, term: TERM, code: "B", capacity: 4, publish: false });
  ids.s1 = await sectionIdOf(C1.code, "A", TERM.code);
  ids.s2 = await sectionIdOf(C1.code, "B", TERM.code);
  ids.s3 = await sectionIdOf(C2.code, "A", TERM.code);
  ids.s4 = await sectionIdOf(C2.code, "B", TERM.code);

  // The instructor is editable after publishing.
  await admin.goto(`/en/admin/sections/${ids.s1}`);
  await admin.getByLabel("Instructor name").fill("Dr. Roster Rina");
  await admin.getByRole("button", { name: "Save changes" }).click();
  await expect(admin).toHaveURL(/\/en\/admin\/sections$/);

  stuA = await createStudent(admin, { name: "Roster Alice", email: "roster-alice@example.com", bbuId: "BBU-E2E-0801", department: DEPT });
  stuB = await createStudent(admin, { name: "Roster Bob", email: "roster-bob@example.com", type: "EXTERNAL" });
  stuC = await createStudent(admin, { name: "Roster Chea", email: "roster-chea@example.com", type: "EXTERNAL" });

  await adminAdd(admin, stuA, `${C1.code} ${C1.titleEn} · ${TERM.code} · A (`);
  await adminAdd(admin, stuB, `${C1.code} ${C1.titleEn} · ${TERM.code} · A (`);

  // stuC registers in RST101 A, cancels it, and then registers in RST102 A (capacity 1), which fills it.
  const { context, page } = await firstLogin(browser, stuC);
  for (const [section, course] of [[ids.s1, C1], [ids.s3, C2]] as const) {
    await page.goto(`/en/sections/${section}`);
    await page.getByTestId("register-button").click();
    await page.getByTestId("register-confirm").click();
    await expect(page.getByTestId("register-status")).toContainText("Registration complete");
    if (course === C1) {
      await page.goto("/en/registrations");
      const card = page.getByTestId("registration-card").filter({ hasText: C1.code });
      await card.getByTestId("cancel-open").click();
      await page.getByTestId("cancel-confirm-yes").click();
      await expect(card.getByTestId("registration-status")).toContainText("Cancelled");
    }
  }
  await context.close();
});

test.afterAll(async () => {
  await adminContext?.close();
});

// --- opening the roster ---------------------------------------------------------------------------------------------------

test("an administrator opens a section's roster from the sections list, and from the section page", async () => {
  await admin.goto("/en/admin/sections");
  await admin.getByRole("link", { name: `Roster ${C1.code} A ${TERM.code}` }).click();
  await expect(admin).toHaveURL(new RegExp(`/en/admin/sections/${ids.s1}/roster$`));
  await expect(admin.getByRole("heading", { level: 1, name: "Section roster" })).toBeVisible();
  await expect(admin).toHaveTitle(/Section roster/);
  // The menu still marks Sections as the current area.
  await expect(admin.getByTestId("admin-nav-sections")).toHaveAttribute("aria-current", "page");

  // From the roster to the section's settings and back through the section page's own button.
  await admin.getByTestId("roster-open-section").click();
  await expect(admin).toHaveURL(new RegExp(`/en/admin/sections/${ids.s1}$`));
  await admin.getByTestId("section-view-roster").click();
  await expect(admin).toHaveURL(new RegExp(`/en/admin/sections/${ids.s1}/roster$`));
});

// --- the section ---------------------------------------------------------------------------------------------------------------

test("it shows the section, its instructor, capacity, active registrations and seats left", async () => {
  const errors = watchConsole(admin);
  await admin.goto(rosterUrl(ids.s1));
  await expect(admin.getByTestId("roster-course")).toHaveText(`${C1.code} ${C1.titleEn}`);
  await expect(admin.getByTestId("roster-term")).toContainText(TERM.code);
  await expect(admin.getByTestId("roster-term")).toContainText(TERM.nameEn);
  await expect(admin.getByTestId("roster-section-code")).toHaveText("A");
  await expect(admin.getByTestId("roster-instructor")).toHaveText("Dr. Roster Rina");
  await expect(admin.getByTestId("roster-section-status")).toHaveText("Published");
  await expect(stat(admin, "capacity")).toHaveText("3");
  await expect(stat(admin, "active")).toHaveText("2");
  await expect(stat(admin, "remaining")).toHaveText("1");
  await expect(admin.getByTestId("roster-seat-status")).toHaveText("Seats available");
  const meter = admin.getByTestId("roster-meter");
  await expect(meter).toHaveAttribute("role", "progressbar");
  await expect(meter).toHaveAttribute("aria-valuenow", "2");
  await expect(meter).toHaveAttribute("aria-valuemax", "3");
  await expect(meter).toHaveAttribute("aria-label", "2 of 3 seats taken");
  await shot(admin, "90-roster");

  // The same numbers straight from the database.
  const active = await db(async (c) => (await c.query<{ n: number }>(`SELECT count(*)::int AS n FROM registration WHERE section_id = $1 AND status = 'ACTIVE'`, [ids.s1])).rows[0]!.n);
  expect(active).toBe(2);
  expect(errors).toEqual([]);
});

// --- the students ------------------------------------------------------------------------------------------------------------------

test("it lists the active students with ID, name, type, department and status; the cancelled one is not among them", async () => {
  await admin.goto(rosterUrl(ids.s1));
  const table = admin.getByTestId("roster-students");
  await expect(table.getByRole("row")).toHaveCount(3); // header + two students
  await expect(admin.getByTestId("roster-count")).toHaveText("2 active");

  const alice = table.getByRole("row").filter({ hasText: "Roster Alice" });
  await expect(alice).toContainText(/EDU-BBU-\d{4}-\d{6}/); // the EduSchedule ID (the University ID is not on the roster)
  await expect(alice).toContainText("BBU student");
  await expect(alice).toContainText(DEPT);
  await expect(alice.getByTestId("roster-status")).toHaveText("Active");

  const bob = table.getByRole("row").filter({ hasText: "Roster Bob" });
  await expect(bob).toContainText(/EDU-EXT-\d{4}-\d{6}/);
  await expect(bob).toContainText("External learner");
  await expect(bob).toContainText("No department");
  await expect(bob.getByTestId("roster-status")).toHaveText("Active");

  // In name order, and the student who cancelled is not in the active table at all.
  const names = await table.getByTestId("roster-student-link").allTextContents();
  expect(names).toEqual(["Roster Alice", "Roster Bob"]);
  await expect(table).not.toContainText("Roster Chea");

  // The name opens that student's profile.
  await alice.getByTestId("roster-student-link").click();
  await expect(admin).toHaveURL(new RegExp(`/en/admin/students/${stuA.id}$`));
});

test("cancelled registrations are kept as history and are not counted", async () => {
  await admin.goto(rosterUrl(ids.s1));
  const history = admin.getByTestId("roster-history");
  await expect(history).toContainText("Cancelled registrations (1)");
  await expect(history).toContainText("not counted as active");
  const row = admin.getByTestId("roster-history-table").getByRole("row").filter({ hasText: "Roster Chea" });
  await expect(row).toContainText("Cancelled by the student");
  await expect(row.getByTestId("roster-status")).toHaveText("Cancelled");
  // 3 seats, 2 active, 1 cancelled: the cancelled one does not take a seat.
  await expect(stat(admin, "active")).toHaveText("2");
  await expect(stat(admin, "remaining")).toHaveText("1");
});

test("an empty roster says so clearly, with the whole capacity free", async () => {
  await admin.goto(rosterUrl(ids.s2));
  await expect(admin.getByTestId("roster-empty")).toContainText("No students are registered in this section yet.");
  await expect(admin.getByTestId("roster-empty")).toContainText("when they register");
  await expect(admin.getByTestId("roster-students")).toHaveCount(0);
  await expect(admin.getByTestId("roster-history")).toHaveCount(0);
  await expect(stat(admin, "capacity")).toHaveText("5");
  await expect(stat(admin, "active")).toHaveText("0");
  await expect(stat(admin, "remaining")).toHaveText("5");
  await expect(admin.getByTestId("roster-count")).toHaveText("0 active");
  await expect(admin.getByTestId("roster-instructor")).toHaveText("No instructor assigned");
  await shot(admin, "91-roster-empty");
});

test("a full section shows no seats left and a Full badge", async () => {
  await admin.goto(rosterUrl(ids.s3));
  await expect(stat(admin, "capacity")).toHaveText("1");
  await expect(stat(admin, "active")).toHaveText("1");
  await expect(stat(admin, "remaining")).toHaveText("0");
  await expect(admin.getByTestId("roster-seat-status")).toHaveText("Full");
  await expect(admin.getByTestId("roster-students")).toContainText("Roster Chea");
  await expect(admin.getByTestId("roster-meter")).toHaveAttribute("aria-valuenow", "1");
});

test("a draft has no seats to fill yet", async () => {
  await admin.goto(rosterUrl(ids.s4));
  await expect(admin.getByTestId("roster-section-status")).toHaveText("Draft");
  await expect(stat(admin, "remaining")).toHaveText("—");
  await expect(admin.getByTestId("roster-stat-remaining")).toContainText("no seats to fill until it is published");
  await expect(admin.getByTestId("roster-empty")).toContainText("only after the section is published");
  await expect(admin.getByTestId("roster-seat-status")).toHaveCount(0);
  await expect(admin.getByTestId("roster-meter")).toHaveCount(0);
});

test("when a student cancels, the roster follows: one fewer active, one more in the history", async ({ browser }) => {
  const { context, page } = await firstLogin(browser, stuB);
  await page.goto("/en/registrations");
  const card = page.getByTestId("registration-card").filter({ hasText: C1.code });
  await card.getByTestId("cancel-open").click();
  await page.getByTestId("cancel-confirm-yes").click();
  await expect(card.getByTestId("registration-status")).toContainText("Cancelled");
  await context.close();

  await admin.goto(rosterUrl(ids.s1));
  await expect(stat(admin, "active")).toHaveText("1");
  await expect(stat(admin, "remaining")).toHaveText("2");
  await expect(admin.getByTestId("roster-students").getByTestId("roster-student-link")).toHaveText(["Roster Alice"]);
  await expect(admin.getByTestId("roster-history")).toContainText("Cancelled registrations (2)");
  await expect(admin.getByTestId("roster-history-table")).toContainText("Roster Bob");
  await expect(admin.getByTestId("roster-history-table")).toContainText("Roster Chea");
});

// --- access ----------------------------------------------------------------------------------------------------------------------

test("only administrators can open a roster", async ({ browser }) => {
  // Signed out: sent to sign in.
  const anon = await browser.newContext();
  const anonPage = await anon.newPage();
  await anonPage.goto(rosterUrl(ids.s1));
  await expect(anonPage).toHaveURL(/\/en\/login/);
  await anon.close();

  // A student: sent to their own area, and nothing from the roster is on the page they land on.
  // stuC has already chosen a password, so this is an ordinary sign-in.
  const context = await browser.newContext();
  const page = await context.newPage();
  await signIn(page, stuC.email, NEW_PASSWORD);
  await expect(page).not.toHaveURL(/\/login/);
  await page.goto(rosterUrl(ids.s1));
  await expect(page).not.toHaveURL(/\/roster/);
  await expect(page.locator("body")).not.toContainText("Roster Alice");
  await expect(page.locator("body")).not.toContainText("BBU-E2E-0801");
  await expect(page.locator("body")).not.toContainText("Section roster");
  await context.close();
});

test("an unknown section is a translated \"not found\" page with the way back", async () => {
  // (With a loading state the page streams, so the status line is sent before the lookup; the page itself says not found.)
  await admin.goto("/en/admin/sections/no-such-section/roster");
  await expect(admin.getByTestId("roster-not-found")).toContainText("Section not found");
  await admin.getByRole("link", { name: "Back to sections" }).click();
  await expect(admin).toHaveURL(/\/en\/admin\/sections$/);
});

// --- Khmer ---------------------------------------------------------------------------------------------------------------------------

test("in Khmer: the roster reads in Khmer, including the 404", async ({ browser }) => {
  const km = (key: string, values?: Record<string, string | number>) => msg("km", `roster.${key}`, values);
  const { context, page } = await openAdmin(browser, "km");
  const errors = watchConsole(page);
  await page.goto(rosterUrl(ids.s1, "km"));
  await expect(page.getByRole("heading", { level: 1, name: km("title") })).toBeVisible();
  await expect(page).toHaveTitle(new RegExp(km("title")));
  await expect(page.getByTestId("roster-details")).toContainText(km("instructor"));
  await expect(page.getByTestId("roster-instructor")).toHaveText("Dr. Roster Rina");
  await expect(page.getByTestId("roster-stat-active")).toContainText(km("activeRegistrations"));
  await expect(page.getByTestId("roster-stat-remaining")).toContainText(km("seatsLeft"));
  await expect(page.getByTestId("roster-count")).toHaveText(km("activeCount", { count: 1 }));
  const table = page.getByTestId("roster-students");
  await expect(table.getByRole("columnheader", { name: km("columns.studentId") })).toBeVisible();
  await expect(table.getByRole("columnheader", { name: km("columns.department") })).toBeVisible();
  const alice = table.getByRole("row").filter({ hasText: "Roster Alice" });
  await expect(alice).toContainText(msg("km", "students.type.BBU"));
  await expect(alice.getByTestId("roster-status")).toHaveText(msg("km", "students.registrations.status.ACTIVE"));
  await expect(page.getByTestId("roster-meter")).toHaveAttribute("aria-label", km("fill", { active: 1, capacity: 3 }));
  await expect(page.getByTestId("roster-history")).toContainText(km("historyHeading"));
  await expect(page.getByTestId("roster-history-table")).toContainText(msg("km", "students.registrations.cancelReason.STUDENT"));
  await expect(page.locator("body")).not.toContainText(/roster\.|undefined|NaN/);

  await page.goto(rosterUrl(ids.s2, "km"));
  await expect(page.getByTestId("roster-empty")).toContainText(km("empty.title"));
  await page.goto("/km/admin/sections/no-such-section/roster");
  await expect(page.getByTestId("roster-not-found")).toContainText(km("notFoundTitle"));
  await shot(page, "92-roster-km");
  expect(errors.filter((e) => !/404|Failed to load resource/.test(e))).toEqual([]);
  await context.close();
});

// --- responsive --------------------------------------------------------------------------------------------------------------------------

for (const [name, size] of [["phone", { width: 390, height: 844 }], ["tablet", { width: 820, height: 1180 }], ["desktop", { width: 1440, height: 900 }]] as const) {
  test(`the roster fits a ${name} screen in English and in Khmer, with no sideways scrolling`, async ({ browser }) => {
    for (const locale of ["en", "km"] as const) {
      const { context, page } = await openAdmin(browser, locale);
      await page.setViewportSize(size);
      for (const id of [ids.s1, ids.s2]) {
        await page.goto(rosterUrl(id, locale));
        await expect(page.getByTestId("roster-section")).toBeVisible();
        expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
        expect(await contentOverflow(page)).toBeLessThanOrEqual(0);
      }
      await page.goto(rosterUrl(ids.s1, locale));
      const tiles = await page.getByTestId("roster-stats").locator("> div").evaluateAll((els) => els.map((e) => e.getBoundingClientRect()));
      expect(tiles).toHaveLength(3);
      if (name === "phone") {
        // The capacity on a row of its own, then the two figures it is made of, side by side.
        expect(tiles[0]!.bottom).toBeLessThanOrEqual(tiles[1]!.top);
        expect(Math.round(tiles[1]!.top)).toBe(Math.round(tiles[2]!.top));
        expect(tiles[1]!.right).toBeLessThanOrEqual(tiles[2]!.left);
      } else expect(new Set(tiles.map((t) => Math.round(t.top))).size).toBe(1); // side by side

      const firstCell = page.getByTestId("roster-students").getByRole("cell").first();
      if (name === "phone") {
        await expect(firstCell).toHaveAttribute("data-label", /.+/); // each value carries its column name
        expect(await page.getByTestId("roster-students").locator("thead").evaluate((el) => getComputedStyle(el).position)).toBe("absolute"); // header kept for screen readers only
      } else {
        await expect(page.getByTestId("roster-students").getByRole("columnheader").first()).toBeVisible();
      }
      await shot(page, `93-roster-${name}-${locale}`);
      await context.close();
    }
  });
}

test("the sections list's Roster buttons fit a phone screen", async ({ browser }) => {
  const { context, page } = await openAdmin(browser);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/en/admin/sections");
  // The table and the phone cards both carry the link; only the cards are shown on a phone.
  await expect(page.locator("[data-testid=section-roster-link]:visible").first()).toBeVisible();
  expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
  await context.close();
});
