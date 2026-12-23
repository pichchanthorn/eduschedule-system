import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";

// Browser tests for the admin catalog: Courses, Terms and Sections.
// Runs against the disposable "_e2e" database (see playwright.config.ts and global-setup.ts), which is
// emptied before each run, so every list below starts empty.
//
// One admin session is shared by the whole file. The browser is deliberately set to Los Angeles time:
// registration times must still be entered, stored and shown in Cambodia time (Asia/Phnom_Penh, UTC+7).

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL!;
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD!;
const EXTERNAL_PASSWORD = process.env.E2E_EXTERNAL_PASSWORD!;
const SHOTS = process.env.E2E_SCREENSHOT_DIR;

const COURSE_A = { code: "SAD101", titleEn: "Systems Analysis and Design", titleKm: "ការវិភាគ និងការរចនាប្រព័ន្ធ", credits: "3" };
const COURSE_A_RENAMED = "Systems Analysis and Design (Revised)";
const COURSE_B = { code: "CS200", titleEn: "Databases", credits: "4" };

const TERM_1 = {
  code: "2027-T1",
  nameEn: "Term 1, 2027",
  nameKm: "ឆមាសទី ១ ឆ្នាំ ២០២៧",
  start: "2027-01-10",
  end: "2027-05-30",
  opens: "2026-12-01T08:00",
  closes: "2027-01-20T17:00",
};
const TERM_2 = { code: "2028-T1", nameEn: "Term 1, 2028", start: "2028-01-10", end: "2028-05-30", opens: "2027-12-01T08:00", closes: "2028-01-20T17:00" };

const label = (code: string, title: string) => `${code} — ${title}`;
const COURSE_A_OPTION = label(COURSE_A.code, COURSE_A_RENAMED);
const COURSE_B_OPTION = label(COURSE_B.code, COURSE_B.titleEn);
const TERM_1_OPTION = label(TERM_1.code, TERM_1.nameEn);
const TERM_2_OPTION = label(TERM_2.code, TERM_2.nameEn);

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
}

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/en/login");
  const panel = page.getByRole("tabpanel");
  await panel.getByLabel("Email").fill(email);
  await panel.getByLabel("Password", { exact: true }).fill(password);
  await panel.getByRole("button", { name: "Sign in" }).click();
}

/** The table row that holds a given link, for example the "Edit SAD101" link. */
const rowWithLink = (page: Page, linkName: string) =>
  page.getByRole("row").filter({ has: page.getByRole("link", { name: linkName }) });

/** The course card that holds a given link: courses are cards, not table rows. */
const cardWithLink = (page: Page, linkName: string) =>
  page.getByTestId("course-card").filter({ has: page.getByRole("link", { name: linkName }) });

async function createCourse(page: Page, c: { code: string; titleEn: string; titleKm?: string; credits: string }) {
  await page.goto("/en/admin/courses/new");
  await page.getByLabel("Code", { exact: true }).fill(c.code);
  await page.getByLabel("Title (English)").fill(c.titleEn);
  if (c.titleKm) await page.getByLabel("Title (Khmer)").fill(c.titleKm);
  await page.getByLabel("Credits").fill(c.credits);
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page).toHaveURL(/\/en\/admin\/courses$/);
}

async function createTerm(
  page: Page,
  t: { code: string; nameEn: string; nameKm?: string; start: string; end: string; opens: string; closes: string },
) {
  await page.goto("/en/admin/terms/new");
  await page.getByLabel("Code", { exact: true }).fill(t.code);
  await page.getByLabel("Name (English)").fill(t.nameEn);
  if (t.nameKm) await page.getByLabel("Name (Khmer)").fill(t.nameKm);
  await page.getByLabel("Start date").fill(t.start);
  await page.getByLabel("End date").fill(t.end);
  await page.getByLabel("Registration opens").fill(t.opens);
  await page.getByLabel("Registration closes").fill(t.closes);
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page).toHaveURL(/\/en\/admin\/terms$/);
}

async function createSection(page: Page, s: { course: string; term: string; code: string; capacity: string }) {
  await page.goto("/en/admin/sections/new");
  await page.getByLabel("Course", { exact: true }).selectOption({ label: s.course });
  await page.getByLabel("Term", { exact: true }).selectOption({ label: s.term });
  await page.getByLabel("Section code").fill(s.code);
  await page.getByLabel("Capacity").fill(s.capacity);
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page).toHaveURL(/\/en\/admin\/sections$/);
}

/** How far the whole page is wider than the screen (this includes the header). */
async function pageOverflow(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
}

/**
 * How far the page's own content (<main>) sticks out sideways. Wide tables scroll inside their own box and do
 * not count; anything else that is too wide would push <main>'s scroll width past its visible width.
 */
async function contentOverflow(page: Page) {
  return page.evaluate(() => {
    const main = document.querySelector("main");
    return main ? main.scrollWidth - main.clientWidth : Number.POSITIVE_INFINITY;
  });
}

test.describe.configure({ mode: "serial" });

let context: BrowserContext;
let page: Page;
let publishedSectionId = "";

test.beforeAll(async ({ browser }: { browser: Browser }) => {
  context = await browser.newContext({ locale: "en-US", timezoneId: "America/Los_Angeles" });
  page = await context.newPage();
  await signIn(page, ADMIN_EMAIL, ADMIN_PASSWORD);
  // An administrator lands on the dashboard.
  await expect(page).toHaveURL(/\/en\/admin$/);
});

test.afterAll(async () => {
  await context.close();
});

test("the admin landing page shows the overview and links to Courses, Terms and Sections", async () => {
  await expect(page).toHaveURL(/\/en\/admin$/);
  await expect(page.getByRole("heading", { level: 1, name: /^Welcome back, / })).toBeVisible();
  // The overview figures and the quick actions (each one links to an existing admin page).
  await expect(page.getByTestId("admin-stats")).toBeVisible();
  for (const key of ["students", "courses", "terms", "sections"]) {
    await expect(page.getByTestId(`admin-tool-${key}`).getByRole("link")).toBeVisible();
  }
  // Nothing exists yet, so the panels say so instead of drawing empty charts.
  await expect(page.getByTestId("admin-registration")).toHaveAttribute("data-state", "NONE");
  await expect(page.getByTestId("admin-attention")).toContainText("Nothing needs your attention");
  await expect(page.getByTestId("admin-trend-chart")).toHaveCount(0);
  // One menu, with the current page marked.
  await expect(page.getByTestId("admin-nav-dashboard")).toHaveAttribute("aria-current", "page");
  await expect(page.getByText("Coming soon")).toHaveCount(0);
  await shot(page, "20-admin-landing");
});

test("a section cannot be added until a course and a term exist", async () => {
  await page.goto("/en/admin/sections/new");
  await expect(page.getByTestId("section-prerequisites")).toContainText("Create at least one course and one term");
  await expect(page.getByRole("link", { name: "Go to courses" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Go to terms" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Create" })).toHaveCount(0);
  await shot(page, "21-sections-prerequisites");
});

test("Courses: the list starts empty, the form validates, and a course can be created", async () => {
  await page.goto("/en/admin/courses");
  await expect(page.getByRole("heading", { level: 1, name: "Courses" })).toBeVisible();
  await expect(page.getByTestId("courses-empty")).toContainText("No courses yet");

  await page.getByRole("link", { name: "New course" }).click();
  await expect(page).toHaveURL(/\/en\/admin\/courses\/new$/);

  // Submitting an empty form shows a message on each required field and saves nothing.
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByText("This field is required.")).toHaveCount(2);
  await expect(page.getByText("Enter a whole number of at least 1.")).toBeVisible();
  await expect(page).toHaveURL(/\/en\/admin\/courses\/new$/);
  await shot(page, "22-course-form-errors");

  // Zero credits is refused too.
  await page.getByLabel("Code", { exact: true }).fill(COURSE_A.code);
  await page.getByLabel("Title (English)").fill(COURSE_A.titleEn);
  await page.getByLabel("Credits").fill("0");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByText("Enter a whole number of at least 1.")).toBeVisible();

  await createCourse(page, COURSE_A);
  const row = cardWithLink(page, `Edit ${COURSE_A.code}`);
  await expect(row).toContainText(COURSE_A.titleEn);
  await expect(row).toContainText("3");
  await expect(page.getByTestId("courses-empty")).toHaveCount(0);
});

test("Courses: a duplicate code is refused, and a course can be edited", async () => {
  await page.goto("/en/admin/courses/new");
  await page.getByLabel("Code", { exact: true }).fill(COURSE_A.code);
  await page.getByLabel("Title (English)").fill("Something else");
  await page.getByLabel("Credits").fill("2");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByText("A course with this code already exists.")).toBeVisible();
  await expect(page).toHaveURL(/\/en\/admin\/courses\/new$/);

  await createCourse(page, COURSE_B);

  await page.getByRole("link", { name: `Edit ${COURSE_A.code}` }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Edit course" })).toBeVisible();
  await expect(page.getByLabel("Title (English)")).toHaveValue(COURSE_A.titleEn);
  await expect(page.getByLabel("Title (Khmer)")).toHaveValue(COURSE_A.titleKm);
  await expect(page.getByLabel("Credits")).toHaveValue("3");
  await page.getByLabel("Title (English)").fill(COURSE_A_RENAMED);
  await page.getByLabel("Credits").fill("4");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page).toHaveURL(/\/en\/admin\/courses$/);

  const row = cardWithLink(page, `Edit ${COURSE_A.code}`);
  await expect(row).toContainText(COURSE_A_RENAMED);
  await expect(row).toContainText("4");
  await shot(page, "23-courses-list");

  // The search looks at the code and both titles, and says so when nothing matches.
  const search = page.getByRole("searchbox", { name: "Search by code or title" });
  await search.fill("ប្រព័ន្ធ");
  await expect(page.getByTestId("course-card")).toHaveCount(1);
  await expect(row).toBeVisible();
  await search.fill("no such course");
  await expect(page.getByTestId("list-no-match")).toBeVisible();
  await page.getByRole("button", { name: "Clear search and filter" }).click();
  await expect(page.getByTestId("course-card")).toHaveCount(2);
});

test("Courses: a poster can be chosen, is kept by a save that does not touch it, and Automatic clears it", async () => {
  const posterOption = (name: string) => page.locator("label").filter({ hasText: name });
  const openEdit = async () => {
    await page.goto("/en/admin/courses");
    await page.getByRole("link", { name: `Edit ${COURSE_A.code}` }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Edit course" })).toBeVisible();
  };
  const save = async () => {
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page).toHaveURL(/\/en\/admin\/courses$/);
  };

  // A course starts on Automatic (no poster chosen).
  await openEdit();
  await expect(page.getByRole("radio", { name: "Automatic" })).toBeChecked();
  await expect(page.getByTestId("poster-preview-caption")).toHaveText("Preview: Automatic");

  // Choosing a poster shows it in the preview and keeps it once saved.
  await posterOption("Networking").click();
  await expect(page.getByRole("radio", { name: "Networking" })).toBeChecked();
  await expect(page.getByTestId("poster-preview-caption")).toHaveText("Preview: Networking");
  await save();
  await openEdit();
  await expect(page.getByRole("radio", { name: "Networking" })).toBeChecked();

  // Saving without touching the picker leaves the poster as it is.
  await save();
  await openEdit();
  await expect(page.getByRole("radio", { name: "Networking" })).toBeChecked();

  // Choosing Automatic is an explicit change and clears it.
  await posterOption("Automatic").click();
  await save();
  await openEdit();
  await expect(page.getByRole("radio", { name: "Automatic" })).toBeChecked();
});

test("Courses: an unknown course id is a real 404", async () => {
  const response = await page.goto("/en/admin/courses/no-such-course");
  expect(response?.status()).toBe(404);
  // The page explains itself inside the admin frame, so the menu is still there.
  await expect(page.getByTestId("page-not-found")).toContainText("Page not found");
  await expect(page.getByTestId("admin-nav")).toBeVisible();
});

test("an address that leads nowhere is a translated 404 with a way back", async () => {
  for (const [locale, title, home] of [["en", "Page not found", "Go to the start page"], ["km", "រកមិនឃើញទំព័រ", "ទៅទំព័រដើម"]] as const) {
    const response = await page.goto(`/${locale}/no/such/page`);
    expect(response?.status()).toBe(404);
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    await expect(page.getByRole("link", { name: home })).toBeVisible();
  }
  await page.getByRole("link", { name: "ទៅទំព័រដើម" }).click();
  await expect(page).toHaveURL(/\/km\/admin$/);
});

test("a short laptop screen: Sign out and the current menu item are in view without scrolling", async ({ browser }) => {
  const laptop = await browser.newContext({ storageState: await context.storageState(), viewport: { width: 1366, height: 620 }, locale: "en-US" });
  const p = await laptop.newPage();
  for (const locale of ["km", "en"]) {
    await p.goto(`/${locale}/admin/activity`);
    const nav = p.getByTestId("admin-nav");
    await expect(nav.getByRole("button")).toBeInViewport({ ratio: 1 });
    await expect(p.getByTestId("admin-nav-activity")).toBeInViewport({ ratio: 1 });
  }
  await laptop.close();
});

test("a phone: the menu fits the width, and More leads to the other pages", async ({ browser }) => {
  const phone = await browser.newContext({ storageState: await context.storageState(), viewport: { width: 320, height: 640 }, locale: "en-US" });
  const p = await phone.newPage();
  for (const locale of ["km", "en"]) {
    await p.goto(`/${locale}/admin`);
    const bar = p.getByTestId("admin-tab-bar");
    await expect(p.getByTestId("admin-nav")).toBeHidden();
    await expect(p.getByTestId("admin-tab-dashboard")).toHaveAttribute("aria-current", "page");
    await expect(p.getByTestId("admin-tab-more")).toBeInViewport({ ratio: 1 });
    expect(await bar.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  }

  await p.getByTestId("admin-tab-more").click();
  const sheet = p.getByRole("dialog", { name: "More" });
  await expect(sheet.getByRole("link")).toHaveCount(7);
  await sheet.getByRole("link", { name: "Activity" }).click();
  await expect(p).toHaveURL(/\/en\/admin\/activity$/);
  await expect(sheet).toBeHidden();

  // Choosing the page that is already open just closes the sheet.
  await p.getByTestId("admin-tab-more").click();
  await expect(sheet.getByRole("link", { name: "Activity" })).toHaveAttribute("aria-current", "page");
  await sheet.getByRole("link", { name: "Activity" }).click();
  await expect(sheet).toBeHidden();
  await phone.close();
});

test("Terms: the list starts empty, the form validates, and a term is created in Cambodia time", async () => {
  await page.goto("/en/admin/terms");
  await expect(page.getByRole("heading", { level: 1, name: "Terms" })).toBeVisible();
  await expect(page.getByTestId("terms-empty")).toContainText("No terms yet");
  await expect(page.getByText("Times are in Cambodia time (Asia/Phnom_Penh).")).toBeVisible();

  await page.getByRole("link", { name: "New term" }).click();
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByText("Enter a valid date.")).toHaveCount(2);
  await expect(page.getByText("Enter a valid date and time.")).toHaveCount(2);
  await expect(page.getByText("This field is required.")).toHaveCount(2);

  // The two ordering rules, each on its own field.
  await page.getByLabel("Code", { exact: true }).fill(TERM_1.code);
  await page.getByLabel("Name (English)").fill(TERM_1.nameEn);
  await page.getByLabel("Start date").fill("2027-06-01");
  await page.getByLabel("End date").fill("2027-05-30");
  await page.getByLabel("Registration opens").fill("2027-01-20T17:00");
  await page.getByLabel("Registration closes").fill("2026-12-01T08:00");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByText("The end date must be after the start date.")).toBeVisible();
  await expect(page.getByText("Registration must close after it opens.")).toBeVisible();
  await shot(page, "24-term-form-errors");

  await createTerm(page, TERM_1);
  const row = rowWithLink(page, `Edit ${TERM_1.code}`);
  await expect(row).toContainText(TERM_1.nameEn);
  // Term days are shown as typed; registration times are shown in Cambodia time, whatever the browser's zone.
  await expect(row).toContainText("Jan 10, 2027");
  await expect(row).toContainText("May 30, 2027");
  await expect(row).toContainText(/Dec 1, 2026.*8:00\sAM/);
  await expect(row).toContainText(/Jan 20, 2027.*5:00\sPM/);
});

test("Terms: a duplicate code is refused, and the stored registration time comes back as typed", async () => {
  await page.goto("/en/admin/terms/new");
  await page.getByLabel("Code", { exact: true }).fill(TERM_1.code);
  await page.getByLabel("Name (English)").fill("Duplicate");
  await page.getByLabel("Start date").fill("2027-02-01");
  await page.getByLabel("End date").fill("2027-06-01");
  await page.getByLabel("Registration opens").fill("2027-01-01T08:00");
  await page.getByLabel("Registration closes").fill("2027-01-15T08:00");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByText("A term with this code already exists.")).toBeVisible();

  // Edit: the form shows exactly what was typed (Cambodia time), even though the browser is in Los Angeles.
  await page.goto("/en/admin/terms");
  await page.getByRole("link", { name: `Edit ${TERM_1.code}` }).click();
  await expect(page.getByLabel("Start date")).toHaveValue(TERM_1.start);
  await expect(page.getByLabel("End date")).toHaveValue(TERM_1.end);
  await expect(page.getByLabel("Registration opens")).toHaveValue(TERM_1.opens);
  await expect(page.getByLabel("Registration closes")).toHaveValue(TERM_1.closes);
  await expect(page.getByLabel("Name (Khmer)")).toHaveValue(TERM_1.nameKm ?? "");
  await shot(page, "25-term-edit");

  await page.getByLabel("Registration closes").fill("2027-01-20T18:00");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page).toHaveURL(/\/en\/admin\/terms$/);
  await expect(rowWithLink(page, `Edit ${TERM_1.code}`)).toContainText(/Jan 20, 2027.*6:00\sPM/);

  // Put it back, then add a second, newer term.
  await page.getByRole("link", { name: `Edit ${TERM_1.code}` }).click();
  await page.getByLabel("Registration closes").fill(TERM_1.closes);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page).toHaveURL(/\/en\/admin\/terms$/);
  await createTerm(page, TERM_2);

  // Newest start date first.
  const codes = await page.getByTestId("terms-table").getByRole("row").allInnerTexts();
  expect(codes.findIndex((text) => text.includes(TERM_2.code))).toBeLessThan(codes.findIndex((text) => text.includes(TERM_1.code)));
  await shot(page, "26-terms-list");
});

test("Terms: an unknown term id is a real 404", async () => {
  const response = await page.goto("/en/admin/terms/no-such-term");
  expect(response?.status()).toBe(404);
});

test("Sections: create sections, see validation and the duplicate-code message", async () => {
  await page.goto("/en/admin/sections");
  await expect(page.getByRole("heading", { level: 1, name: "Sections" })).toBeVisible();
  await expect(page.getByTestId("sections-empty")).toContainText("No sections yet");

  await page.getByRole("link", { name: "New section" }).click();
  await expect(page.getByLabel("Course", { exact: true })).toHaveValue("");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByText("This field is required.")).toHaveCount(3);
  await expect(page.getByText("Enter a whole number of at least 1.")).toBeVisible();
  await shot(page, "27-section-form-errors");

  await createSection(page, { course: COURSE_A_OPTION, term: TERM_1_OPTION, code: "A", capacity: "30" }); // S1
  await createSection(page, { course: COURSE_A_OPTION, term: TERM_2_OPTION, code: "A", capacity: "25" }); // S2
  await createSection(page, { course: COURSE_B_OPTION, term: TERM_1_OPTION, code: "B", capacity: "40" }); // S3
  await createSection(page, { course: COURSE_B_OPTION, term: TERM_1_OPTION, code: "C", capacity: "10" }); // S4

  // The same code for the same course in the same term is refused, and nothing is added.
  await page.goto("/en/admin/sections/new");
  await page.getByLabel("Course", { exact: true }).selectOption({ label: COURSE_A_OPTION });
  await page.getByLabel("Term", { exact: true }).selectOption({ label: TERM_1_OPTION });
  await page.getByLabel("Section code").fill("A");
  await page.getByLabel("Capacity").fill("5");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByText("This course already has a section with this code in this term.")).toBeVisible();
  await expect(page).toHaveURL(/\/en\/admin\/sections\/new$/);

  await page.goto("/en/admin/sections");
  await expect(page.getByTestId("sections-table").getByRole("row")).toHaveCount(5); // header + 4
  // Every new section starts as a draft with no publish time.
  for (const link of ["Edit SAD101 A 2027-T1", "Edit SAD101 A 2028-T1", "Edit CS200 B 2027-T1", "Edit CS200 C 2027-T1"]) {
    const row = rowWithLink(page, link);
    await expect(row.getByText("Draft", { exact: true })).toBeVisible();
    await expect(row).toContainText("—");
  }
  await shot(page, "28-sections-list-drafts");
});

test("Sections: the term filter narrows the list, is kept in the URL, and survives hostile input", async () => {
  await page.goto("/en/admin/sections");
  const filter = page.getByTestId("section-filter");

  await filter.getByLabel("Show sections for").selectOption({ label: TERM_2_OPTION });
  await filter.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/\/en\/admin\/sections\?term=/);
  await expect(page.getByTestId("sections-table").getByRole("row")).toHaveCount(2); // header + 1
  await expect(page.getByRole("link", { name: "Edit SAD101 A 2028-T1" })).toBeVisible();
  await expect(filter.getByLabel("Show sections for").locator("option:checked")).toHaveText(TERM_2_OPTION);

  await filter.getByLabel("Show sections for").selectOption({ label: TERM_1_OPTION });
  await filter.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByTestId("sections-table").getByRole("row")).toHaveCount(4); // header + 3
  await expect(page.getByRole("link", { name: "Edit CS200 B 2027-T1" })).toBeVisible();
  await shot(page, "29-sections-filtered");

  // "New section" from a filtered list pre-selects that term.
  await page.getByRole("link", { name: "New section" }).click();
  await expect(page.getByLabel("Term", { exact: true }).locator("option:checked")).toHaveText(TERM_1_OPTION);

  await page.goto("/en/admin/sections");
  await filter.getByLabel("Show sections for").selectOption({ label: "All terms" });
  await filter.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByTestId("sections-table").getByRole("row")).toHaveCount(5);

  // The search and the status chips narrow the rows already on the page.
  const listFilter = page.getByTestId("list-filter");
  await listFilter.getByRole("searchbox").fill("cs200");
  await expect(page.getByTestId("sections-table").getByRole("row")).toHaveCount(3); // header + 2
  await listFilter.getByRole("button", { name: "Published" }).click();
  await expect(page.getByTestId("list-no-match")).toBeVisible();
  await page.getByRole("button", { name: "Clear search and filter" }).click();
  await expect(page.getByTestId("sections-table").getByRole("row")).toHaveCount(5);

  // A made-up or hostile filter value is plain data: it matches nothing and breaks nothing.
  for (const value of ["no-such-term", "' OR '1'='1", "<script>alert(1)</script>"]) {
    const response = await page.goto(`/en/admin/sections?term=${encodeURIComponent(value)}`);
    expect(response?.status()).toBe(200);
    await expect(page.getByTestId("sections-empty")).toContainText("There are no sections in this term yet.");
  }
  // An over-long value, and a repeated parameter, are not usable filters: they count as no filter at all.
  for (const query of [`term=${"x".repeat(500)}`, "term=a&term=b", "term=", "term=%20%20"]) {
    const response = await page.goto(`/en/admin/sections?${query}`);
    expect(response?.status()).toBe(200);
    await expect(page.getByTestId("sections-table").getByRole("row")).toHaveCount(5);
  }
});

test("Sections: a draft is fully editable, and Publish asks for confirmation", async () => {
  await page.goto("/en/admin/sections");
  await page.getByRole("link", { name: "Edit CS200 B 2027-T1" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Edit section" })).toBeVisible();
  await expect(page).toHaveTitle(/Edit section/);
  // Read the id only once the edit page has loaded: right after the click the URL can still be the list's.
  publishedSectionId = page.url().split("/").pop()!;
  expect(publishedSectionId).toMatch(/^[0-9a-f-]{36}$/);
  await expect(page.getByTestId("section-status")).toHaveText("Draft");
  for (const name of ["Course", "Term", "Section code", "Capacity"]) {
    await expect(page.getByLabel(name, { exact: true })).toBeEditable();
  }
  await expect(page.getByTestId("section-locked-fields")).toHaveCount(0);
  await shot(page, "30-section-draft-edit");

  // First click only opens the confirmation; nothing is published yet.
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  const confirm = page.getByTestId("section-confirm");
  await expect(confirm).toContainText("Publish this section?");
  await expect(confirm).toContainText("cannot be moved back to draft");
  // The safe choice has the focus, so a stray Enter cannot confirm.
  await expect(page.getByRole("button", { name: "Keep as is" })).toBeFocused();
  await shot(page, "31-section-publish-confirm");

  await page.getByRole("button", { name: "Keep as is" }).click();
  await expect(confirm).toHaveCount(0);
  await expect(page.getByTestId("section-status")).toHaveText("Draft");
  await expect(page.getByRole("button", { name: "Publish", exact: true })).toBeVisible();
});

test("Sections: after publishing, only the capacity can be changed", async () => {
  // Make an unsaved change to the code first, then publish. The unsaved text must not leak into later saves.
  await page.getByLabel("Section code").fill("UNSAVED");

  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await page.getByTestId("section-confirm-yes").click();

  await expect(page.getByTestId("section-status")).toHaveText("Published");
  await expect(page.getByText("This section is published. Only its capacity, instructor, rooms and buildings can be changed;")).toBeVisible();
  // A static notice is a polite status, not an alert that interrupts a screen reader on page load.
  await expect(page.getByRole("status").filter({ hasText: "This section is published" })).toBeVisible();
  await expect(page.getByRole("alert").filter({ hasText: "This section is published" })).toHaveCount(0);
  // Course, term and code are now plain text, not inputs; capacity is still an input.
  const locked = page.getByTestId("section-locked-fields");
  await expect(locked).toContainText(COURSE_B_OPTION);
  await expect(locked).toContainText(TERM_1_OPTION);
  await expect(locked).toContainText("B");
  await expect(page.getByLabel("Section code")).toHaveCount(0);
  await expect(page.getByLabel("Course", { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Capacity")).toBeEditable();
  // Publish is gone; Cancel section is still offered.
  await expect(page.getByRole("button", { name: "Publish", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Cancel section" })).toBeVisible();
  await shot(page, "32-section-published-locked");

  // Changing the capacity works, and the saved code is the original "B", not the unsaved "UNSAVED".
  await page.getByLabel("Capacity").fill("45");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page).toHaveURL(/\/en\/admin\/sections$/);
  const row = rowWithLink(page, "Edit CS200 B 2027-T1");
  await expect(row).toContainText("45");
  await expect(row.getByText("Published", { exact: true })).toBeVisible();
  await expect(row).not.toContainText("—"); // it has a publish time now
  await expect(page.getByRole("link", { name: "Edit CS200 UNSAVED 2027-T1" })).toHaveCount(0);
});

test("Sections: cancelling a published section asks for confirmation, then makes it read-only", async () => {
  await page.goto("/en/admin/sections");
  // The 2027 section of SAD101 (the 2028 one is left as a draft for the Khmer test). Publish it first, so that
  // it can be cancelled from the published state.
  await page.getByRole("link", { name: "Edit SAD101 A 2027-T1" }).click();
  await expect(page.getByTestId("section-status")).toHaveText("Draft");
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await page.getByTestId("section-confirm-yes").click();
  await expect(page.getByTestId("section-status")).toHaveText("Published");

  await page.getByRole("button", { name: "Cancel section" }).click();
  const confirm = page.getByTestId("section-confirm");
  await expect(confirm).toContainText("Cancel this section?");
  await expect(confirm).toContainText("This cannot be undone");
  await expect(page.getByRole("button", { name: "Keep as is" })).toBeFocused();
  await shot(page, "33-section-cancel-confirm");

  await page.getByRole("button", { name: "Keep as is" }).click();
  await expect(page.getByTestId("section-status")).toHaveText("Published");

  await page.getByRole("button", { name: "Cancel section" }).click();
  await page.getByTestId("section-confirm-yes").click();

  await expect(page.getByTestId("section-status")).toHaveText("Cancelled");
  await expect(page.getByText("This section is cancelled and can no longer be changed.")).toBeVisible();
  // A cancelled section is a record, not something being edited: the heading, description and tab title say so.
  await expect(page.getByRole("heading", { level: 1, name: "Section details" })).toBeVisible();
  await expect(page.getByText("A read-only record of this section.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Edit section" })).toHaveCount(0);
  await expect(page.getByText("Change the details of this section.")).toHaveCount(0);
  await expect(page).toHaveTitle(/Section details/);
  await expect(page.getByRole("status").filter({ hasText: "This section is cancelled" })).toBeVisible();
  await expect(page.getByRole("alert").filter({ hasText: "This section is cancelled" })).toHaveCount(0);
  // Read-only: a summary, no form, no buttons. The publish time is still shown.
  const summary = page.getByTestId("section-summary");
  await expect(summary).toContainText(COURSE_A_OPTION);
  await expect(summary).toContainText("Published on");
  await expect(page.getByRole("button", { name: /Save changes|Publish|Cancel section/ })).toHaveCount(0);
  await expect(page.getByLabel("Capacity")).toHaveCount(0);
  await shot(page, "34-section-cancelled");
});

test("Sections: a draft can be cancelled directly, and a cancelled section cannot be revived", async () => {
  await page.goto("/en/admin/sections");
  await page.getByRole("link", { name: "Edit CS200 C 2027-T1" }).click();
  await page.getByRole("button", { name: "Cancel section" }).click();
  await page.getByTestId("section-confirm-yes").click();
  await expect(page.getByTestId("section-status")).toHaveText("Cancelled");

  // Its list row shows Cancelled with no publish time (it was never published).
  await page.goto("/en/admin/sections");
  const row = rowWithLink(page, "Edit CS200 C 2027-T1");
  await expect(row.getByText("Cancelled", { exact: true })).toBeVisible();
  await expect(row).toContainText("—");

  // Reloading the cancelled section's page offers nothing to change.
  await page.getByRole("link", { name: "Edit CS200 C 2027-T1" }).click();
  await expect(page.getByRole("button", { name: "Publish", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Cancel section" })).toHaveCount(0);

  const response = await page.goto("/en/admin/sections/no-such-section");
  expect(response?.status()).toBe(404);

  await page.goto("/en/admin/sections");
  await shot(page, "35-sections-list-final");
});

test("Khmer: the section pages and confirmation are translated", async () => {
  await page.goto("/km/admin/sections");
  await expect(page.locator("html")).toHaveAttribute("lang", "km");
  await expect(page.getByRole("heading", { level: 1, name: "ថ្នាក់" })).toBeVisible();
  const table = page.getByTestId("sections-table");
  await expect(table).toContainText("ព្រាង"); // draft
  await expect(table).toContainText("បានផ្សព្វផ្សាយ"); // published
  await expect(table).toContainText("បានលុបចោល"); // cancelled
  // The Khmer course title is used where one exists; otherwise the English title is the fallback.
  await expect(table).toContainText(COURSE_A.titleKm);
  await expect(table).toContainText(COURSE_B.titleEn);
  // The publish-time column is labelled "time of publication" (it holds a date and a time), on a 24-hour clock:
  // no Latin AM or PM inside Khmer text.
  await expect(table).toContainText("ពេលវេលាផ្សព្វផ្សាយ");
  await expect(table).not.toContainText("ផ្សព្វផ្សាយនៅថ្ងៃទី");
  await expect(table).toContainText(/\d{1,2}:\d{2}/);
  await expect(table).not.toContainText(/\b[AP]M\b/);
  await shot(page, "36-sections-list-km");

  // The still-draft section (2028 term): the confirmation panel appears in Khmer, with the safe choice focused.
  // The row has two buttons now, Roster and Edit; this is the Edit one.
  await page.getByRole("row").filter({ hasText: "2028-T1" }).locator("a:not([data-testid=section-roster-link])").click();
  await page.getByRole("button", { name: "ផ្សព្វផ្សាយ", exact: true }).click();
  await expect(page.getByTestId("section-confirm")).toContainText("ផ្សព្វផ្សាយថ្នាក់នេះឬ?");
  await expect(page.getByRole("button", { name: "រក្សាទុកដូចដើម" })).toBeFocused();
  await shot(page, "37-section-confirm-km");
  await page.getByRole("button", { name: "រក្សាទុកដូចដើម" }).click();

  await page.goto("/km/admin/courses");
  await expect(page.getByRole("heading", { level: 1, name: "មុខវិជ្ជា" })).toBeVisible();
  await page.goto("/km/admin/terms");
  await expect(page.getByRole("heading", { level: 1, name: "ឆមាស" })).toBeVisible();
  // The terms page renders a table (wide screens) and a card list (narrow); scope to the table so the name matches once.
  await expect(page.getByTestId("terms-table").getByText(TERM_1.nameKm)).toBeVisible();
  // Registration times are on a 24-hour clock in Khmer: 08:00 and 17:00, with no AM/PM.
  const khmerTerms = page.getByTestId("terms-table");
  await expect(khmerTerms).toContainText("08:00");
  await expect(khmerTerms).toContainText("17:00");
  await expect(khmerTerms).not.toContainText(/\b[AP]M\b/);
  await shot(page, "38-terms-list-km");
});

test("phone screens: every admin page fits without sideways scrolling, in Khmer and English", async ({ browser }) => {
  const state = await context.storageState();
  const phone = await browser.newContext({ storageState: state, viewport: { width: 375, height: 800 }, locale: "en-US", timezoneId: "America/Los_Angeles" });
  const p = await phone.newPage();
  const paths = [
    "/admin",
    "/admin/courses",
    "/admin/courses/new",
    "/admin/terms",
    "/admin/terms/new",
    "/admin/sections",
    "/admin/sections/new",
    `/admin/sections/${publishedSectionId}`,
  ];
  for (const locale of ["km", "en"]) {
    for (const path of paths) {
      await p.goto(`/${locale}${path}`);
      await expect(p.locator("main")).toBeVisible();
      const overflow = await contentOverflow(p);
      expect(overflow, `${locale}${path}: the page content sticks out by ${overflow}px`).toBeLessThanOrEqual(0);
      const whole = await pageOverflow(p);
      expect(whole, `${locale}${path}: the page is ${whole}px wider than the screen`).toBeLessThanOrEqual(0);
    }
  }
  await shot(p, "39-section-edit-mobile");
  await p.goto("/en/admin/sections");
  await shot(p, "40-sections-list-mobile");
  await phone.close();
});

test("phone screens: the signed-in header fits, down to 320px, and sign-out is a named, visible button in the profile menu", async ({ browser }) => {
  const state = await context.storageState();
  for (const width of [375, 320]) {
    const phone = await browser.newContext({ storageState: state, viewport: { width, height: 800 }, locale: "en-US" });
    const p = await phone.newPage();
    for (const [locale, signOut] of [["km", "ចាកចេញ"], ["en", "Sign out"]] as const) {
      for (const path of ["/account", "/admin", "/admin/sections"]) {
        await p.goto(`/${locale}${path}`);
        const overflow = await pageOverflow(p);
        expect(overflow, `${width}px ${locale}${path}: the page is ${overflow}px wider than the screen`).toBeLessThanOrEqual(0);
      }
      await p.goto(`/${locale}/account`);
      await p.getByTestId("topbar-avatar").click();
      const button = p.getByRole("button", { name: signOut });
      await expect(button).toBeVisible();
      const box = await button.boundingBox();
      expect(box!.x, `${width}px ${locale}: the profile menu starts outside the screen`).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width, `${width}px ${locale}: the sign-out button sticks out of the screen`).toBeLessThanOrEqual(width);
    }
    if (width === 375) await shot(p, "41-header-mobile");
    await phone.close();
  }
});

test("phone screens: the sections list shows status and publish time on cards, with term codes on one line", async ({ browser }) => {
  const state = await context.storageState();
  for (const locale of ["en", "km"]) {
    const phone = await browser.newContext({ storageState: state, viewport: { width: 375, height: 800 }, locale: locale === "km" ? "km-KH" : "en-US" });
    const p = await phone.newPage();
    await p.goto(`/${locale}/admin/sections`);

    // Cards, not a table that needs sideways scrolling.
    await expect(p.getByTestId("sections-cards")).toBeVisible();
    await expect(p.getByTestId("sections-table")).toBeHidden();
    const cards = p.getByTestId("section-card");
    await expect(cards).toHaveCount(4);

    // Everything the table shows is on the card: the status, the term, the code, the capacity and the publish time.
    const statuses = locale === "km" ? ["ព្រាង", "បានផ្សព្វផ្សាយ", "បានលុបចោល"] : ["Draft", "Published", "Cancelled"];
    for (const status of statuses) await expect(p.getByTestId("sections-cards")).toContainText(status);
    await expect(cards.first()).toContainText(locale === "km" ? "ពេលវេលាផ្សព្វផ្សាយ" : "Published on");
    // A section that was never published says so in words, not with a bare dash.
    await expect(p.getByTestId("sections-cards")).toContainText(locale === "km" ? "មិនទាន់ផ្សព្វផ្សាយ" : "Not published");
    if (locale === "km") await expect(p.getByTestId("sections-cards")).not.toContainText(/\b[AP]M\b/);

    // No term code is broken across two lines, and nothing sticks out sideways.
    const brokenCodes = await p.evaluate(() =>
      Array.from(document.querySelectorAll('[data-testid="section-term-code"]')).filter((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return range.getClientRects().length > 1;
      }).length,
    );
    expect(brokenCodes, `${locale}: term codes that wrap onto two lines`).toBe(0);
    expect(await pageOverflow(p)).toBeLessThanOrEqual(0);

    // The card has two buttons side by side, Roster and Edit; the Edit one is a comfortable tap target.
    const edit = p.locator("a:not([data-testid=section-roster-link]):visible", { hasText: /CS200 B 2027-T1/ });
    await expect(edit).toBeVisible();
    expect((await edit.boundingBox())!.height).toBeGreaterThanOrEqual(40);
    if (locale === "en") await shot(p, "42-sections-cards-mobile");
    else await shot(p, "43-sections-cards-mobile-km");
    await phone.close();
  }
});

test("a signed-in learner who is not an admin is turned away from every catalog page", async ({ browser }) => {
  const learner = await browser.newContext({ locale: "en-US" });
  const p = await learner.newPage();
  await p.goto("/en/login?mode=signup");
  const panel = p.getByRole("tabpanel");
  await panel.getByLabel("Full name").fill("Catalog Learner");
  await panel.getByLabel("Email").fill("catalog-learner@example.com");
  await panel.getByLabel("Password", { exact: true }).fill(EXTERNAL_PASSWORD);
  await panel.getByLabel("Confirm password").fill(EXTERNAL_PASSWORD);
  await panel.getByRole("button", { name: "Create account" }).click();
  await expect(p).toHaveURL(/\/en\/account$/);
  await expect(p.getByRole("link", { name: "Open administration" })).toHaveCount(0);

  for (const path of [
    "/admin",
    "/admin/courses",
    "/admin/courses/new",
    "/admin/terms",
    "/admin/terms/new",
    "/admin/sections",
    "/admin/sections/new",
    `/admin/sections/${publishedSectionId}`,
  ]) {
    await p.goto(`/en${path}`);
    await expect(p, `${path} must not be reachable by a learner`).toHaveURL(/\/en\/account$/);
  }
  await learner.close();
});
