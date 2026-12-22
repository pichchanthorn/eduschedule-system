import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import {
  cambodiaInput,
  createCourse,
  createDepartment,
  createPublishedSection,
  createStudent,
  createTerm,
  chooseOptionContaining,
  dateInput,
  db,
  firstLogin,
  openAdmin,
  pngFixture,
  signIn,
  userByEmail,
  type CreatedStudent,
} from "./support/flows";

// Student Management, part F: access control. Who may open which page and call which API, and that a refusal really
// changes nothing. Runs against the disposable "_e2e" database, with its own small catalog.

const DEPT = "E2E Access Dept";
const COURSE = { code: "ACC101", titleEn: "Access Course" };
const TERM = { code: "ACC-OPEN", nameEn: "Access Open Term" };

test.describe.configure({ mode: "serial" });

let adminContext: BrowserContext;
let admin: Page;
let aliceContext: BrowserContext;
let alice: Page;
let brunoContext: BrowserContext;
let bruno: Page;
let aliceStudent: CreatedStudent;
let brunoStudent: CreatedStudent;
let brunoNotificationId = "";

test.beforeAll(async ({ browser }) => {
  test.setTimeout(240_000);
  ({ context: adminContext, page: admin } = await openAdmin(browser));
  await createDepartment(admin, DEPT);
  await createCourse(admin, COURSE);
  await createTerm(admin, { ...TERM, start: dateInput(40), end: dateInput(120), opens: cambodiaInput(-2), closes: cambodiaInput(30) });
  await createPublishedSection(admin, { course: COURSE, term: TERM, code: "A", capacity: 5 });

  aliceStudent = await createStudent(admin, { name: "Access Alice", email: "access-alice@example.com", bbuId: "BBU-E2E-0401", department: DEPT });
  brunoStudent = await createStudent(admin, { name: "Access Bruno", email: "access-bruno@example.com", type: "EXTERNAL" });
  // Bruno has a private registration (and so a private notification) and a photo; Alice has nothing.
  await admin.goto(`/en/admin/students/${brunoStudent.id}?tab=registrations`);
  await admin.getByTestId("add-registration").click();
  await chooseOptionContaining(admin.getByTestId("add-section"), `${COURSE.code} ${COURSE.titleEn}`);
  await admin.getByTestId("add-confirm").click();
  await expect(admin.getByTestId("registrations-table")).toContainText(COURSE.code);
  const photo = await admin.request.post(`/api/admin/students/${brunoStudent.id}/photo`, { headers: { "Content-Type": "image/png" }, data: await pngFixture(240) });
  expect(photo.status()).toBe(201);

  ({ context: aliceContext, page: alice } = await firstLogin(browser, aliceStudent));
  ({ context: brunoContext, page: bruno } = await firstLogin(browser, brunoStudent));
  brunoNotificationId = await db(async (c) => (await c.query<{ id: string }>(`SELECT id FROM notification WHERE student_id = $1 ORDER BY created_at LIMIT 1`, [brunoStudent.id])).rows[0]!.id);
});

test.afterAll(async () => {
  await aliceContext?.close();
  await brunoContext?.close();
  await adminContext?.close();
});

test("a signed-out visitor is sent to sign in from every page, and every API refuses them", async ({ browser }) => {
  const visitor = await browser.newContext({ locale: "en-US" });
  const page = await visitor.newPage();
  const pages = [
    "/en/account",
    "/en/profile",
    "/en/sections",
    "/en/registrations",
    "/en/notifications",
    `/en/notifications/${brunoNotificationId}`,
    "/en/admin",
    "/en/admin/students",
    `/en/admin/students/${brunoStudent.id}`,
    `/en/admin/students/${brunoStudent.id}/edit`,
    "/en/admin/activity",
  ];
  for (const path of pages) {
    await page.goto(path);
    await expect(page, `${path} needs a signed-in user`).toHaveURL(/\/en\/login$/);
  }

  const api = visitor.request;
  expect((await api.get("/api/admin/activity/export")).status()).toBe(401);
  expect((await api.post(`/api/admin/students/${brunoStudent.id}/photo`, { headers: { "Content-Type": "image/png" }, data: await pngFixture(64) })).status()).toBe(401);
  expect((await api.get(`/api/students/${brunoStudent.id}/photo`)).status()).toBe(401);
  // The scheduler endpoint answers nobody without its secret (404 while no secret is set, 401 once one is).
  expect([401, 404]).toContain((await api.post("/api/jobs/run")).status());
  expect([401, 404]).toContain((await api.post("/api/jobs/run", { headers: { Authorization: "Bearer not-the-secret" } })).status());
  await visitor.close();

  // Nothing was written by the refused requests.
  expect((await userByEmail(brunoStudent.email)).photo_file).not.toBeNull(); // still the one the administrator saved
});

test("a student cannot open any admin page or call any admin API", async () => {
  const before = await userByEmail(aliceStudent.email);
  for (const path of ["/en/admin", "/en/admin/students", "/en/admin/students/new", `/en/admin/students/${brunoStudent.id}`, `/en/admin/students/${brunoStudent.id}/edit`, `/en/admin/students/${aliceStudent.id}/edit`, "/en/admin/departments", "/en/admin/activity", "/en/admin/announcements", "/en/admin/courses", "/en/admin/terms", "/en/admin/sections"]) {
    await alice.goto(path);
    await expect(alice, `${path} must turn a student away`).toHaveURL(/\/en\/account$/);
  }

  // The activity export is for administrators only: a student gets 403 and no file.
  const exported = await alice.request.get("/api/admin/activity/export");
  expect(exported.status()).toBe(403);
  expect(exported.headers()["content-type"] ?? "").not.toContain("text/csv");

  // Setting a photo is for administrators only: not for another student, and not for oneself.
  for (const id of [brunoStudent.id, aliceStudent.id]) {
    const upload = await alice.request.post(`/api/admin/students/${id}/photo`, { headers: { "Content-Type": "image/png" }, data: await pngFixture(64) });
    expect(upload.status(), `a student must not set the photo of ${id}`).toBe(403);
  }
  expect((await alice.request.get(`/api/admin/students/${aliceStudent.id}/photo`)).status()).toBe(405); // there is no read route there
  expect([401, 404]).toContain((await alice.request.post("/api/jobs/run")).status());

  // Nothing changed.
  expect((await userByEmail(aliceStudent.email)).photo_file).toBe(before.photo_file);
  expect((await userByEmail(brunoStudent.email)).photo_file).not.toBeNull();
  expect(await db(async (c) => (await c.query<{ n: number }>(`SELECT count(*)::int AS n FROM student_activity WHERE student_id = $1`, [aliceStudent.id])).rows[0]!.n)).toBe(1); // only "created"
});

test("a request from another site is refused even when an administrator is signed in", async ({ browser }) => {
  const context = await browser.newContext({ storageState: await adminContext.storageState() });
  const reply = await context.request.post(`/api/admin/students/${aliceStudent.id}/photo`, {
    headers: { "Content-Type": "image/png", Origin: "https://evil.example", "Sec-Fetch-Site": "cross-site" },
    data: await pngFixture(64),
  });
  expect(reply.status()).toBe(403);
  await context.close();
  expect((await userByEmail(aliceStudent.email)).photo_file).toBeNull();
});

test("a student cannot see another student's private profile, registrations, notifications or photo", async () => {
  // Alice has no registration, and does not see Bruno's.
  await alice.goto("/en/registrations");
  await expect(alice.getByTestId("registrations-empty")).toBeVisible();
  await expect(alice.getByTestId("registration-card")).toHaveCount(0);

  // Bruno does see his own.
  await bruno.goto("/en/registrations");
  await expect(bruno.getByTestId("registration-card")).toHaveCount(1);
  await expect(bruno.getByTestId("registration-card")).toContainText(COURSE.code);

  // Bruno's notification opens for Bruno and is a plain "not found" for Alice (so its existence is not revealed either).
  const own = await bruno.goto(`/en/notifications/${brunoNotificationId}`);
  expect(own?.status()).toBe(200);
  const foreign = await alice.goto(`/en/notifications/${brunoNotificationId}`);
  expect(foreign?.status()).toBe(404);
  const invented = await alice.goto("/en/notifications/00000000-0000-4000-8000-000000000000");
  expect(invented?.status()).toBe(404);
  expect(await alice.content()).not.toContain(brunoStudent.name);

  // Bruno's photo: his own and an administrator's, never Alice's. And Alice's own page names no one else.
  expect((await bruno.request.get(`/api/students/${brunoStudent.id}/photo`)).status()).toBe(200);
  expect((await admin.request.get(`/api/students/${brunoStudent.id}/photo`)).status()).toBe(200);
  expect((await alice.request.get(`/api/students/${brunoStudent.id}/photo`)).status()).toBe(404);
  for (const own of ["/en/account", "/en/profile"]) {
    await alice.goto(own);
    const html = await alice.content();
    for (const value of [brunoStudent.name, brunoStudent.email, brunoStudent.code]) expect(html).not.toContain(value);
  }
  await expect(alice.getByTestId("my-student-id")).toHaveText(aliceStudent.code);

  // A section page shows seats, not who holds them.
  const section = await db(async (c) => (await c.query<{ id: string }>(`SELECT s.id FROM section s JOIN course c ON c.id = s.course_id WHERE c.code = $1`, [COURSE.code])).rows[0]!.id);
  await alice.goto(`/en/sections/${section}`);
  await expect(alice.getByTestId("seats-left")).toHaveText("4 of 5");
  const sectionHtml = await alice.content();
  for (const value of [brunoStudent.name, brunoStudent.email]) expect(sectionHtml).not.toContain(value);
});

test("a student who has not yet replaced the temporary password can use neither the pages nor the APIs", async ({ browser }) => {
  const fresh = await createStudent(admin, { name: "Access Fresh", email: "access-fresh@example.com", type: "EXTERNAL" });
  const context = await browser.newContext({ locale: "en-US" });
  const page = await context.newPage();
  await signIn(page, fresh.email, fresh.temporaryPassword);
  await expect(page).toHaveURL(/\/en\/change-password$/);
  for (const path of ["/en/account", "/en/sections", "/en/registrations", "/en/notifications", "/en/admin"]) {
    await page.goto(path);
    await expect(page, `${path} must wait for the password change`).toHaveURL(/\/en\/change-password$/);
  }
  expect((await page.request.get(`/api/students/${fresh.id}/photo`)).status()).toBe(403);
  expect((await page.request.get("/api/admin/activity/export")).status()).toBe(403);
  await context.close();
});
