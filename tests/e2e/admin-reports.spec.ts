import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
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
  openAdmin,
  pageOverflow,
  sectionIdOf,
  shot,
  watchConsole,
  type CreatedStudent,
  type Locale,
} from "./support/flows";

// Admin Reports & Analytics. Runs against the disposable "_e2e" database. Other specs leave their own data in it, so every number
// asserted here is scoped to the terms and courses this spec creates (and is cross-checked with the database), never to a total.
//
//  Term RPT-OPEN (registration open now):  RPT101 A (2 seats), RPT101 B (30), RPT102 A (1)
//    stuA (BBU, "Reports Dept") and stuB (External) are added to RPT101 A by an administrator -> full;
//    stuC (External) registers RPT102 A himself -> full; stuC also registers RPT101 B and cancels it.
//    => 3 active, 1 cancelled, 4 new registrations, 3 registered students, 3 sections, 33 seats, 9% used, 2 full sections.
//  Term RPT-RUN (starts today, so it is the running term; registration closed): RPT101 A (5 seats); an administrator adds stuA. => 1 active, 20% used.

const DEPT = "Reports Dept";
const C1 = { code: "RPT101", titleEn: "Reports Course One" };
const C2 = { code: "RPT102", titleEn: "Reports Course Two" };
const C3 = { code: "RPT103", titleEn: "Reports Course Three (no sections)" };
const OPEN = { code: "RPT-OPEN", nameEn: "Reports Open Term" };
const RUN = { code: "RPT-RUN", nameEn: "Reports Running Term" };
const optionOf = (t: { code: string; nameEn: string }) => `${t.code} — ${t.nameEn}`;

test.describe.configure({ mode: "serial" });

let adminContext: BrowserContext;
let admin: Page;
let stuA: CreatedStudent;
let stuB: CreatedStudent;
let stuC: CreatedStudent;
let openId = "";
let runId = "";

const termId = (code: string) => db(async (c) => (await c.query<{ id: string }>(`SELECT id FROM term WHERE code = $1`, [code])).rows[0]!.id);
const count = (sql: string, params: unknown[]) => db(async (c) => (await c.query<{ n: number }>(sql, params)).rows[0]!.n);

async function adminAdd(page: Page, student: CreatedStudent, optionText: string) {
  await page.goto(`/en/admin/students/${student.id}?tab=registrations`);
  await page.getByTestId("add-registration").click();
  await chooseOptionContaining(page.getByTestId("add-section"), optionText);
  await page.getByTestId("add-confirm").click();
  await expect(page.getByRole("dialog")).toBeHidden();
}

/** The big number of a KPI tile. */
const kpi = (page: Page, key: string) => page.getByTestId(`report-kpi-${key}`).locator("dd").first();

async function openReport(page: Page, search = "", locale: Locale = "en") {
  await page.goto(`/${locale}/admin/reports${search ? `?${search}` : ""}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
}

test.beforeAll(async ({ browser }) => {
  test.setTimeout(300_000);
  ({ context: adminContext, page: admin } = await openAdmin(browser));
  await createDepartment(admin, DEPT);
  for (const c of [C1, C2, C3]) await createCourse(admin, c);
  await createTerm(admin, { ...OPEN, start: dateInput(40), end: dateInput(120), opens: cambodiaInput(-2), closes: cambodiaInput(30) });
  await createTerm(admin, { ...RUN, start: dateInput(0), end: dateInput(60), opens: cambodiaInput(-60), closes: cambodiaInput(-30) });
  await createPublishedSection(admin, { course: C1, term: OPEN, code: "A", capacity: 2 });
  await createPublishedSection(admin, { course: C1, term: OPEN, code: "B", capacity: 30 });
  await createPublishedSection(admin, { course: C2, term: OPEN, code: "A", capacity: 1 });
  await createPublishedSection(admin, { course: C1, term: RUN, code: "A", capacity: 5 });
  openId = await termId(OPEN.code);
  runId = await termId(RUN.code);

  stuA = await createStudent(admin, { name: "Report Alice", email: "report-alice@example.com", bbuId: "BBU-E2E-0701", department: DEPT });
  stuB = await createStudent(admin, { name: "Report Bob", email: "report-bob@example.com", type: "EXTERNAL" });
  stuC = await createStudent(admin, { name: "Report Chea", email: "report-chea@example.com", type: "EXTERNAL" });

  await adminAdd(admin, stuA, `${C1.code} ${C1.titleEn} · ${OPEN.code} · A (`);
  await adminAdd(admin, stuB, `${C1.code} ${C1.titleEn} · ${OPEN.code} · A (`);
  await adminAdd(admin, stuA, `${C1.code} ${C1.titleEn} · ${RUN.code} · A (`);

  // stuC registers in two sections of the open term himself and cancels one of them.
  const { context, page } = await firstLogin(browser, stuC);
  await page.goto(`/en/sections/${await sectionIdOf(C2.code, "A", OPEN.code)}`);
  await page.getByTestId("register-button").click();
  await page.getByTestId("register-confirm").click();
  await expect(page.getByTestId("register-status")).toContainText("Registration complete");
  await page.goto(`/en/sections/${await sectionIdOf(C1.code, "B", OPEN.code)}`);
  await page.getByTestId("register-button").click();
  await page.getByTestId("register-confirm").click();
  await expect(page.getByTestId("register-status")).toContainText("Registration complete");
  await page.goto("/en/registrations");
  await page.getByTestId("registration-card").filter({ hasText: C1.code }).getByTestId("cancel-open").click();
  await page.getByTestId("cancel-confirm-yes").click();
  await expect(page.getByTestId("registration-card").filter({ hasText: C1.code }).getByTestId("registration-status")).toContainText("Cancelled");
  await context.close();
});

test.afterAll(async () => {
  await adminContext?.close();
});

// --- finding the page -----------------------------------------------------------------------------------------------------

test("the dashboard draws its panels from the same data, and leads to Reports", async () => {
  await admin.goto("/en/admin");
  await expect(admin.getByTestId("admin-stats")).toBeVisible();
  await expect(admin.getByTestId("admin-tool-sections")).toBeVisible(); // the quick actions are still there
  await expect(admin.getByTestId("admin-trend-chart")).toBeVisible();
  await expect(admin.getByTestId("admin-seat-row").first()).toBeVisible();
  await expect(admin.getByTestId("admin-courses-chart")).toBeVisible();
  await expect(admin.getByTestId("admin-departments-chart")).toBeVisible();
  await expect(admin.getByTestId("admin-seats-filled-chart")).toBeVisible();
  // On a phone nothing is wider than the screen, and the last panel ends above the floating tab bar.
  await admin.setViewportSize({ width: 390, height: 844 });
  expect(await admin.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await admin.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const panel = (await admin.getByTestId("admin-recent-sections").boundingBox())!;
  const bar = (await admin.getByTestId("admin-tab-bar").boundingBox())!;
  expect(panel.y + panel.height).toBeLessThan(bar.y);
  await admin.setViewportSize({ width: 1280, height: 720 });
  await admin.getByTestId("admin-reports-link").click();
  await expect(admin).toHaveURL(/\/en\/admin\/reports$/);
  await expect(admin.getByRole("heading", { level: 1, name: "Reports" })).toBeVisible();
  await expect(admin).toHaveTitle(/Reports/);
  await expect(admin.getByTestId("admin-nav-reports")).toHaveAttribute("aria-current", "page");
  await expect(admin.getByTestId("admin-nav-dashboard")).not.toHaveAttribute("aria-current", "page");
});

// --- the numbers ---------------------------------------------------------------------------------------------------------------

test("with no term chosen, the running term is shown (the open term has not started yet)", async () => {
  const errors = watchConsole(admin);
  await openReport(admin);
  await expect(admin.getByTestId("report-context")).toContainText(RUN.code);
  await expect(admin.locator("#report-term")).toHaveValue(runId);
  await expect(kpi(admin, "active")).toHaveText("1");
  await expect(kpi(admin, "cancelled")).toHaveText("0");
  await expect(kpi(admin, "sections")).toHaveText("1");
  await expect(kpi(admin, "utilization")).toHaveText("20%");
  await expect(kpi(admin, "seats")).toHaveText("4");
  expect(errors).toEqual([]);
});

test("a term's figures match the database", async () => {
  await openReport(admin);
  await admin.locator("#report-term").selectOption({ label: optionOf(OPEN) });
  await admin.getByTestId("report-apply").click();
  await expect(admin).toHaveURL(new RegExp(`term=${openId}`));
  await expect(admin.getByTestId("report-context")).toContainText(OPEN.code);

  await expect(kpi(admin, "active")).toHaveText("3");
  await expect(kpi(admin, "cancelled")).toHaveText("1");
  await expect(kpi(admin, "sections")).toHaveText("3");
  await expect(kpi(admin, "utilization")).toHaveText("9%"); // 3 of 33 seats
  await expect(kpi(admin, "full")).toHaveText("2");
  await expect(kpi(admin, "seats")).toHaveText("30");
  // The Students figure counts every account in this shared database; only its detail (registered in this term) is checked.
  await expect(admin.getByTestId("report-kpi-students")).toContainText("3 registered");
  await expect(admin.getByTestId("report-kpi-unscheduled")).toContainText("3"); // none of the three has a weekly schedule
  await shot(admin, "80-reports-open-term");

  // The same figures straight from the database.
  const active = await count(`SELECT count(*)::int AS n FROM registration WHERE term_id = $1 AND status = 'ACTIVE'`, [openId]);
  const cancelled = await count(`SELECT count(*)::int AS n FROM registration WHERE term_id = $1 AND status = 'CANCELLED'`, [openId]);
  const capacity = await count(`SELECT COALESCE(SUM(capacity), 0)::int AS n FROM section WHERE term_id = $1 AND status = 'PUBLISHED'`, [openId]);
  expect({ active, cancelled, capacity }).toEqual({ active: 3, cancelled: 1, capacity: 33 });
});

test("the attention links and the section table: full sections, flags, sorting", async () => {
  await openReport(admin, `term=${openId}`);
  await admin.getByTestId("attention-FULL").click();
  await expect(admin).toHaveURL(/flag=FULL/);
  const table = admin.getByTestId("table-sections");
  await expect(table.getByRole("row")).toHaveCount(3); // header + RPT101 A + RPT102 A
  await expect(table).toContainText("RPT101");
  await expect(table).toContainText("RPT102");
  await expect(table.getByTestId("status-FULL")).toHaveCount(2);
  await expect(table.getByTestId("status-FULL").first()).toContainText("Full"); // the status has text, not only a colour
  await expect(admin.getByTestId("flag-FULL")).toHaveAttribute("aria-current", "page");

  await admin.getByTestId("flag-ALL").click();
  await expect(admin.getByTestId("table-sections").getByRole("row")).toHaveCount(4);
  // Sorting by seats used, highest first.
  await admin.getByTestId("sort-utilization").click();
  await expect(admin).toHaveURL(/sort=utilization/);
  await admin.getByTestId("sort-utilization").click();
  await expect(admin).toHaveURL(/dir=desc/);
  await expect(admin.getByTestId("table-sections").getByRole("row").nth(1)).toContainText("100%");
  await expect(admin.getByTestId("table-sections").getByRole("row").nth(3)).toContainText("0%");
  // No sections of this kind: an honest message, not an empty box.
  await openReport(admin, `term=${openId}&flag=AVAILABLE`); // A and RPT102 A are full, B is empty: none is merely available
  await expect(admin.getByTestId("table-sections-empty")).toContainText("No sections match this view");
});

test("filters: student type, department, course and all terms", async () => {
  await openReport(admin, `term=${openId}&type=BBU`);
  await expect(kpi(admin, "active")).toHaveText("1"); // stuA
  await expect(kpi(admin, "utilization")).toHaveText("9%"); // the seats are as full as they really are
  await expect(admin.getByTestId("report-kpi-utilization")).toContainText("hold 3%"); // 1 of 33 seats (3.0%)
  await expect(admin.getByTestId("table-sections").getByRole("columnheader", { name: "Selected students" })).toBeVisible();

  await openReport(admin, `term=${openId}&type=EXTERNAL`);
  await expect(kpi(admin, "active")).toHaveText("2");
  await expect(kpi(admin, "cancelled")).toHaveText("1"); // stuC's cancellation

  await admin.goto(`/en/admin/reports?term=${openId}`);
  await admin.locator("#report-department").selectOption({ label: DEPT });
  await admin.getByTestId("report-apply").click();
  await expect(kpi(admin, "active")).toHaveText("1");
  await openReport(admin, `term=${openId}&department=none`);
  await expect(kpi(admin, "active")).toHaveText("2");

  await openReport(admin, `term=${openId}&course=${await db(async (c) => (await c.query<{ id: string }>(`SELECT id FROM course WHERE code = $1`, [C2.code])).rows[0]!.id)}`);
  await expect(kpi(admin, "sections")).toHaveText("1");
  await expect(kpi(admin, "active")).toHaveText("1");

  await openReport(admin, "term=all");
  await expect(admin.getByTestId("report-context")).toContainText("All terms");
  await expect(admin.locator("#report-term")).toHaveValue("all");
  const allActive = await count(`SELECT count(*)::int AS n FROM registration WHERE status = 'ACTIVE'`, []);
  await expect(kpi(admin, "active")).toHaveText(String(allActive));

  // Reset clears every filter.
  await admin.getByTestId("report-reset").click();
  await expect(admin).toHaveURL(/\/en\/admin\/reports$/);
});

test("a filter with nothing in it shows the empty states, never an error or NaN", async () => {
  const c3 = await db(async (c) => (await c.query<{ id: string }>(`SELECT id FROM course WHERE code = $1`, [C3.code])).rows[0]!.id);
  const errors = watchConsole(admin);
  await openReport(admin, `term=${openId}&course=${c3}`);
  await expect(kpi(admin, "active")).toHaveText("0");
  await expect(kpi(admin, "utilization")).toHaveText("—");
  await expect(admin.getByTestId("report-no-data")).toContainText("No registrations match these filters yet");
  await expect(admin.getByTestId("table-sections-empty")).toBeVisible();
  await expect(admin.getByTestId("trend-empty")).toBeVisible();
  await expect(admin.getByTestId("chart-course")).toContainText("Nothing to show");
  await expect(admin.locator("body")).not.toContainText(/NaN|undefined|Infinity/);
  expect(errors).toEqual([]);
});

// --- charts ----------------------------------------------------------------------------------------------------------------------

test("charts show the same numbers, with a legend that prints the values and a table twin", async () => {
  await openReport(admin, `term=${openId}`);
  // Seat utilization by course: ranked bars, value at the end of each bar.
  const bars = admin.getByTestId("chart-course-bars").getByTestId("chart-bar");
  await expect(bars).toHaveCount(2); // RPT101 and RPT102 have published sections in this term
  await expect(bars.first()).toContainText("RPT102"); // 100% is first
  await expect(bars.first()).toContainText("100%");
  await expect(bars.nth(1)).toContainText("RPT101");
  await expect(bars.nth(1)).toContainText("6.2%"); // 2 of 32 seats, rounded down

  // BBU and external students: a split bar, and a legend with the figures (the colours are never the only signal).
  const legend = admin.getByTestId("chart-type-legend");
  await expect(legend).toContainText("BBU");
  await expect(legend).toContainText("1 (33.3%)");
  await expect(legend).toContainText("External");
  await expect(legend).toContainText("2 (66.6%)");
  await expect(admin.getByTestId("chart-type-bar")).toHaveAttribute("role", "img");
  await expect(admin.getByTestId("chart-type-bar")).toHaveAttribute("aria-label", /BBU 1 \(33\.3%\), External 2 \(66\.6%\)/);

  // Active and cancelled registrations.
  const status = admin.getByTestId("chart-status-legend");
  await expect(status).toContainText("Active");
  await expect(status).toContainText("Cancelled by the student");
  // New registrations in this term: stuC made two himself, the administrator made two (stuA and stuB).
  await expect(admin.getByTestId("chart-status")).toContainText("New registrations: 2 made by the student, 2 made by an administrator.");

  // By department: the student's current department, and the ones without.
  // (Other specs' departments may be listed too, with no registrations in this term.)
  await expect(admin.getByTestId("chart-department-bars")).toContainText(DEPT);
  await expect(admin.getByTestId("chart-department-bars")).toContainText("No department");

  // Every chart has its numbers as a table: closed by default, readable once opened.
  for (const id of ["chart-course", "chart-type", "chart-status", "chart-department"]) {
    const twin = admin.getByTestId(`${id}-table`);
    await expect(twin.getByRole("table")).toBeHidden();
    await twin.locator("summary").click();
    await expect(twin.getByRole("table")).toBeVisible();
  }
  await expect(admin.getByTestId("chart-course-rows")).toContainText("RPT101");
  await expect(admin.getByTestId("chart-type-rows")).toContainText("External");
  await shot(admin, "81-reports-charts");
});

test("the registration trend: new and cancelled per day, the running total, and the days registration opened", async () => {
  await openReport(admin, `term=${openId}`);
  await expect(admin.getByTestId("trend-range")).toContainText("per day");
  await expect(admin.getByTestId("trend-range")).toContainText("vertical lines mark when registration opened");
  const columns = admin.getByTestId("chart-trend-columns-svg");
  await expect(columns).toHaveAttribute("role", "img");
  await expect(columns).toHaveAttribute("aria-label", /Column chart of new and cancelled registrations/);
  await expect(columns.locator("path").first()).toBeVisible();
  await expect(admin.getByTestId("chart-trend-line-svg")).toHaveAttribute("aria-label", /now 3,/);
  const legend = admin.getByTestId("chart-trend-columns");
  await expect(legend).toContainText("New registrations");
  await expect(legend).toContainText("Cancellations");

  // The table twin: today has 4 new registrations and 1 cancellation, and 3 active in total.
  await admin.getByTestId("chart-trend-columns-table").locator("summary").click();
  const rows = admin.getByTestId("chart-trend-rows").getByRole("row");
  const last = rows.last();
  await expect(last).toContainText("4");
  await expect(last.getByRole("cell").nth(2)).toHaveText("1");
  await expect(last.getByRole("cell").nth(3)).toHaveText("3");
  await shot(admin, "82-reports-trend");

  // All terms: there is no single window, so no vertical lines.
  await openReport(admin, "term=all");
  await expect(admin.getByTestId("trend-range")).not.toContainText("vertical lines");
});

test("terms are compared side by side, whatever term is selected", async () => {
  await openReport(admin, `term=${runId}`);
  const table = admin.getByTestId("table-terms");
  const open = table.getByRole("row").filter({ hasText: OPEN.code });
  const run = table.getByRole("row").filter({ hasText: RUN.code });
  await expect(open).toContainText("open"); // registration window state
  await expect(run).toContainText("closed");
  await expect(open.getByRole("cell").nth(2)).toHaveText("3"); // published sections
  await expect(open.getByRole("cell").nth(3)).toHaveText("33"); // seats
  await expect(open.getByRole("cell").nth(4)).toHaveText("3"); // active registrations
  await expect(open.getByRole("cell").nth(5)).toHaveText("9%");
  await expect(open.getByRole("cell").nth(6)).toHaveText("1"); // cancelled
  await expect(run.getByRole("cell").nth(4)).toHaveText("1");
  await expect(run.getByRole("cell").nth(5)).toHaveText("20%");

  const courses = admin.getByTestId("table-courses");
  await expect(courses).toContainText("RPT101");
});

// --- exports ---------------------------------------------------------------------------------------------------------------------------

test("the exports download the same data as CSV, with counts only", async () => {
  await openReport(admin, `term=${openId}`);
  for (const [name, expectedStart] of [["sections", "Term,Course code,Course title"], ["courses", "Course code,Course title,Sections"], ["trend", "Period start,Period,New registrations"]] as const) {
    const href = await admin.getByTestId(`export-${name}`).getAttribute("href");
    expect(href).toContain(`report=${name}`);
    expect(href).toContain(`term=${openId}`);
    const res = await admin.request.get(href!);
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toBe("text/csv; charset=utf-8");
    expect(res.headers()["content-disposition"]).toContain(`report-${name}-`);
    const text = (await res.text()).replace(/^﻿/, "");
    expect(text.startsWith(expectedStart)).toBe(true);
    // Counts only: no student name, email or ID.
    expect(text).not.toMatch(/Report (Alice|Bob|Chea)|report-(alice|bob|chea)|@example\.com|BBU-E2E-0701|EXT-\d{4}|EDU-(BBU|EXT)-\d{4}/);
  }
  const sections = (await (await admin.request.get(`/api/admin/reports/export?report=sections&term=${openId}`)).text()).replace(/^﻿/, "");
  expect(sections).toContain("RPT-OPEN,RPT101,Reports Course One,A,2,2,2,0,100,FULL,no");
  expect(sections).toContain("RPT-OPEN,RPT102,Reports Course Two,A,1,1,1,0,100,FULL,no");
  // The Export buttons carry the filters that are on screen.
  await openReport(admin, `term=${openId}&type=BBU`);
  expect(await admin.getByTestId("export-courses").getAttribute("href")).toContain("type=BBU");
});

test("only administrators can reach the page or the files", async ({ browser }) => {
  // Signed out: the page goes to sign-in, the file is refused.
  const anon = await browser.newContext();
  const anonPage = await anon.newPage();
  await anonPage.goto("/en/admin/reports");
  await expect(anonPage).toHaveURL(/\/en\/login/);
  expect((await anon.request.get(`/api/admin/reports/export?report=sections&term=${openId}`)).status()).toBe(401);
  await anon.close();

  // A student: sent to their own area, and the file is refused.
  const { context, page } = await firstLogin(browser, stuB);
  await page.goto("/en/admin/reports");
  await expect(page).not.toHaveURL(/\/admin\/reports/);
  await expect(page.getByText("Seat utilization")).toHaveCount(0);
  expect((await context.request.get(`/api/admin/reports/export?report=sections&term=${openId}`)).status()).toBe(403);
  expect((await context.request.get("/api/admin/reports/export?report=courses&term=all")).status()).toBe(403);
  await context.close();

  // An unknown report name is a plain 400 for an administrator.
  expect((await admin.request.get("/api/admin/reports/export?report=students")).status()).toBe(400);
});

// --- Khmer -----------------------------------------------------------------------------------------------------------------------------

test("in Khmer: the page, the filters, the charts and the table read in Khmer", async ({ browser }) => {
  const km = (key: string, values?: Record<string, string | number>) => msg("km", `reports.${key}`, values);
  const { context, page } = await openAdmin(browser, "km");
  const errors = watchConsole(page);
  await openReport(page, `term=${openId}`, "km");
  await expect(page).toHaveTitle(new RegExp(km("title")));
  await expect(page.getByRole("heading", { level: 1, name: km("title") })).toBeVisible();
  await expect(page.getByTestId("admin-nav-reports")).toContainText(msg("km", "adminNav.items.reports"));
  await expect(page.getByTestId("report-filters")).toContainText(km("filters.type"));
  await expect(page.getByTestId("report-filters").getByRole("button", { name: km("filters.apply") })).toBeVisible();
  await expect(page.getByTestId("report-kpi-active")).toContainText(km("kpi.active"));
  await expect(page.getByTestId("report-kpi-cancelled")).toContainText(km("kpi.cancelled"));
  await expect(page.getByTestId("chart-type")).toContainText(km("charts.type.title"));
  await expect(page.getByTestId("chart-status-legend")).toContainText(km("status.cancelledByStudent"));
  await expect(page.getByTestId("chart-trend-columns-svg")).toHaveAttribute("aria-label", new RegExp("ក្រាហ្វិក"));
  await expect(page.getByTestId("report-exports")).toContainText(km("export.sections"));
  await expect(page.getByTestId("table-sections").getByRole("columnheader").first()).toBeVisible();
  await expect(page.getByTestId("report-context")).toContainText(km("window.OPEN"));
  await expect(page.locator("body")).not.toContainText(/reports\.|undefined|NaN/);
  await shot(page, "83-reports-km");
  expect(errors).toEqual([]);
  await context.close();
});

// --- responsive ------------------------------------------------------------------------------------------------------------------------

/** On a phone most of the page starts closed. Opens every part that is not open yet. */
async function openEverything(page: Page) {
  for (const id of ["report-trend", "report-terms", "report-courses", "report-sections", "report-export", "chart-course", "chart-type", "chart-status", "chart-department"]) {
    const toggle = page.getByTestId(`${id}-toggle`);
    if ((await toggle.getAttribute("aria-expanded")) === "false") await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
  }
}

async function noSidewaysScroll(page: Page, locale: Locale, phone: boolean) {
  await openReport(page, `term=${openId}`, locale);
  if (phone) await openEverything(page);
  else await expect(page.getByTestId("report-trend-toggle")).toBeHidden(); // nothing to open on a wider screen
  await expect(page.getByTestId("chart-trend-columns-svg")).toBeVisible();
  expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
  expect(await contentOverflow(page)).toBeLessThanOrEqual(0);
}

for (const [name, size] of [["phone", { width: 390, height: 844 }], ["tablet", { width: 820, height: 1180 }], ["desktop", { width: 1440, height: 900 }]] as const) {
  test(`the reports fit a ${name} screen in English and in Khmer, with no sideways scrolling`, async ({ browser }: { browser: Browser }) => {
    for (const locale of ["en", "km"] as const) {
      const { context, page } = await openAdmin(browser, locale);
      await page.setViewportSize(size);
      await noSidewaysScroll(page, locale, name === "phone");

      // KPI tiles: two columns on a phone and on a tablet, four on a desktop; never cut off.
      const tiles = await page.getByTestId("report-kpis").locator("> div").evaluateAll((els) => els.map((e) => e.getBoundingClientRect()));
      expect(tiles.length).toBe(8);
      expect(new Set(tiles.map((t) => Math.round(t.left))).size).toBe(name === "desktop" ? 4 : 2);

      // The section table: a real table on a wide screen, cards with the column name above each value on a phone.
      const firstCell = page.getByTestId("table-sections").getByRole("cell").first();
      if (name === "phone") {
        await expect(firstCell).toHaveAttribute("data-label", /.+/);
        expect(await page.getByTestId("table-sections").locator("thead").evaluate((el) => getComputedStyle(el).position)).toBe("absolute"); // screen-reader-only header
      } else {
        await expect(page.getByTestId("table-sections").getByRole("columnheader").first()).toBeVisible();
      }

      // Charts stay inside their cards.
      for (const id of ["chart-course", "chart-type", "chart-trend-columns", "chart-trend-line"]) {
        const box = await page.getByTestId(id).boundingBox();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(size.width + 1);
      }
      await shot(page, `84-reports-${name}-${locale}`);
      await context.close();
    }
  });
}

test("on a phone the page starts short, and a link to the section table opens it", async ({ browser }) => {
  const { context, page } = await openAdmin(browser);
  await page.setViewportSize({ width: 390, height: 844 });
  await openReport(page, `term=${openId}`);
  await expect(page.getByTestId("report-kpis")).toBeVisible();
  await expect(page.getByTestId("chart-course-bars")).toBeVisible();
  for (const id of ["chart-type-bar", "chart-trend-columns-svg", "table-terms", "table-courses", "table-sections", "export-sections"]) await expect(page.getByTestId(id), id).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollHeight / window.innerHeight)).toBeLessThan(5);

  await page.getByTestId("report-terms-toggle").click();
  await expect(page.getByTestId("table-terms")).toBeVisible();
  await page.getByTestId("report-terms-toggle").click();
  await expect(page.getByTestId("table-terms")).toBeHidden();

  await page.getByTestId("attention-FULL").click();
  await expect(page).toHaveURL(/flag=FULL/);
  await expect(page.getByTestId("table-sections")).toBeInViewport();
  // The address asks for part of the table, so it is open after a reload too.
  await page.reload();
  await expect(page.getByTestId("table-sections")).toBeVisible();
  await context.close();

  // Without scripts nothing could be opened, so nothing is closed.
  const plain = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 844 }, storageState: await adminContext.storageState() });
  const plainPage = await plain.newPage();
  await plainPage.goto(`/en/admin/reports?term=${openId}`);
  await expect(plainPage.getByTestId("table-terms")).toBeVisible();
  await expect(plainPage.getByTestId("table-sections")).toBeVisible();
  await plain.close();
});

test("the filter form works without scripts and keeps its choices", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  const { context: signedIn } = await openAdmin(browser);
  await context.addCookies(await signedIn.cookies());
  await page.goto(`/en/admin/reports?term=${openId}`);
  await page.locator("#report-type").selectOption("EXTERNAL");
  await page.getByTestId("report-apply").click();
  await expect(page).toHaveURL(/type=EXTERNAL/);
  await expect(page.locator("#report-type")).toHaveValue("EXTERNAL");
  await expect(page.locator("#report-term")).toHaveValue(openId);
  await expect(kpi(page, "active")).toHaveText("2");
  await signedIn.close();
  await context.close();
});
