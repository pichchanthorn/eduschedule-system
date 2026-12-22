import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import sharp from "sharp";
import {
  cambodiaMoment,
  createDepartment,
  createStudent,
  db,
  firstLogin,
  openAdmin,
  pngFixture,
  shot,
  squash,
  userByEmail,
  UUID_PATTERN,
  type CreatedStudent,
} from "./support/flows";

// Student Management, part B: the student profile. The administrator's six tabs and the edit form, the student's own
// read-only profile, and the profile photo (choose, preview, save, show, remove). Runs against the disposable "_e2e" database.

const DEPT_A = "E2E Profile Dept A";
const DEPT_B = "E2E Profile Dept B";
const DARA = { name: "Profile Dara", email: "profile-dara@example.com", bbuId: "BBU-E2E-0201" };
const OTHER = { name: "Profile Other", email: "profile-other@example.com" };
const PHONE = "012 345 678";
const ADDRESS = "Street 1, Battambang";

test.describe.configure({ mode: "serial" });

let adminContext: BrowserContext;
let admin: Page;
let dara: CreatedStudent;
let other: CreatedStudent;
let studentContext: BrowserContext | undefined;
let student: Page;

test.beforeAll(async ({ browser }) => {
  ({ context: adminContext, page: admin } = await openAdmin(browser));
  await createDepartment(admin, DEPT_A);
  await createDepartment(admin, DEPT_B);
  dara = await createStudent(admin, { ...DARA, department: DEPT_A });
  other = await createStudent(admin, { ...OTHER, type: "EXTERNAL" });
});

test.afterAll(async () => {
  await studentContext?.close();
  await adminContext.close();
});

const tab = (key: string) => admin.getByTestId(`tab-${key}`);

test("admin views a profile: Overview, Personal, Academic, Registrations, Security and Activity", async () => {
  await admin.goto(`/en/admin/students/${dara.id}`);
  await expect(admin.getByRole("heading", { level: 1, name: DARA.name })).toBeVisible();
  await expect(admin.getByTestId("profile-student-code")).toHaveText(dara.code);
  expect(dara.code).toMatch(/^EDU-BBU-\d{4}-\d{6}$/);

  // Six tabs, one marked as current.
  const nav = admin.getByRole("navigation", { name: "Profile sections" });
  for (const label of ["Overview", "Personal information", "Academic information", "Registrations", "Security", "Activity"]) {
    await expect(nav.getByRole("link", { name: label })).toBeVisible();
  }
  await expect(tab("overview")).toHaveAttribute("aria-current", "page");
  await expect(admin.getByText(DARA.email, { exact: true })).toBeVisible();
  await expect(admin.getByText(DEPT_A, { exact: true })).toBeVisible();
  await shot(admin, "54-profile-overview");

  // Personal: nothing recorded yet, so dashes; the photo card is here.
  await tab("personal").click();
  await expect(tab("personal")).toHaveAttribute("aria-current", "page");
  await expect(admin.getByText("Full name", { exact: true })).toBeVisible();
  await expect(admin.getByText(DARA.name, { exact: true }).last()).toBeVisible();
  await expect(admin.getByTestId("photo-uploader")).toBeVisible();

  // Academic: the ID, type, department and the department history with its first record.
  await tab("academic").click();
  await expect(admin.getByTestId("academic-student-id")).toHaveText(dara.code);
  await expect(admin.getByTestId("academic-university-id")).toHaveText(DARA.bbuId); // the official ID is a separate field
  await expect(admin.getByTestId("academic-legacy-id")).toHaveCount(0); // a new student has no legacy ID
  await expect(admin.getByText("BBU student", { exact: true }).first()).toBeVisible();
  const history = admin.getByTestId("department-history");
  await expect(history).toContainText(DEPT_A);
  await expect(history).toContainText("When the account was created");
  await expect(history).toContainText("E2E Admin");

  // Registrations: none yet, and an administrator can add one.
  await tab("registrations").click();
  await expect(admin.getByTestId("registrations-empty")).toHaveText("This student has no registrations.");
  await expect(admin.getByTestId("add-registration")).toBeEnabled();

  // Security: active, a temporary password still to be changed, nobody signed in, no emails.
  await tab("security").click();
  await expect(admin.getByText("Active", { exact: true }).first()).toBeVisible();
  await expect(admin.getByText("Must be changed at the next sign-in")).toBeVisible();
  await expect(admin.getByTestId("active-sessions")).toHaveText("0");
  await expect(admin.getByTestId("no-emails")).toBeVisible();

  // Activity: the creation, by this administrator, at a time that matches the database, with readable details.
  await tab("activity").click();
  const log = admin.getByTestId("activity-table");
  await expect(log).toContainText("Student created");
  await expect(log).toContainText("E2E Admin");
  const details = squash(await log.getByTestId("activity-details").first().innerText());
  expect(details).toContain(`Student ID: ${dara.code}`);
  expect(details).toContain(`University student ID: ${DARA.bbuId}`);
  expect(details).toContain(`Department: ${DEPT_A}`);
  expect(details).not.toMatch(UUID_PATTERN);
  const createdAt = await db(async (c) => (await c.query<{ at: Date }>(`SELECT (created_at AT TIME ZONE 'UTC') AS at FROM student_activity WHERE student_id = $1 AND type = 'STUDENT_CREATED'`, [dara.id])).rows[0]!.at);
  expect(squash(await log.innerText())).toContain(cambodiaMoment(createdAt));
  await shot(admin, "55-profile-activity");
});

test("admin edits the profile: validation, saved values, and a department change with its history", async () => {
  await admin.goto(`/en/admin/students/${dara.id}`);
  await admin.getByRole("link", { name: "Edit", exact: true }).click();
  await expect(admin.getByRole("heading", { level: 1, name: "Edit student" })).toBeVisible();

  // The ID and the type are fixed: shown, not editable.
  await expect(admin.getByTestId("student-code")).toHaveText(dara.code);
  await expect(admin.getByText("The student ID is created by the system and cannot be changed.")).toBeVisible();
  await expect(admin.getByTestId("type-BBU")).toHaveCount(0);
  await expect(admin.getByLabel("Student ID", { exact: true })).toHaveCount(0); // the EduSchedule ID is text, never an input
  await expect(admin.getByLabel("University student ID (optional)")).toHaveValue(DARA.bbuId); // the official ID can be edited

  // A bad phone number is refused on the field and nothing is saved.
  await admin.getByLabel("Phone").fill("call me");
  await admin.getByTestId("student-submit").click();
  await expect(admin.getByText("Use digits, spaces and + - ( ) only.")).toBeVisible();
  expect((await userByEmail(DARA.email)).phone).toBeNull();

  await admin.getByLabel("Phone").fill(PHONE);
  await admin.getByLabel("Gender").selectOption({ label: "Female" });
  await admin.getByLabel("Date of birth").fill("2003-04-05");
  await admin.getByLabel("Address").fill(ADDRESS);
  // Changing the department asks for an optional reason, which goes in the history.
  await expect(admin.getByLabel("Reason for the department change")).toHaveCount(0);
  await admin.locator("#student-department").selectOption({ label: DEPT_B });
  await admin.getByLabel("Reason for the department change").fill("Moved to the new faculty");
  await shot(admin, "56-profile-edit");
  await admin.getByTestId("student-submit").click();
  await expect(admin).toHaveURL(new RegExp(`/en/admin/students/${dara.id}$`));

  // The profile shows what was saved.
  await tab("personal").click();
  const personal = admin.getByRole("main");
  await expect(personal).toContainText(PHONE);
  await expect(personal).toContainText("Female");
  await expect(personal).toContainText("2003-04-05");
  await expect(personal).toContainText(ADDRESS);

  await tab("academic").click();
  await expect(admin.getByText(DEPT_B, { exact: true }).first()).toBeVisible();
  const history = admin.getByTestId("department-history");
  await expect(history.getByRole("row")).toHaveCount(3); // header + the first record + this change
  await expect(history).toContainText("Moved to the new faculty");
  await expect(history).toContainText(DEPT_A);
  await expect(history).toContainText(DEPT_B);

  // The activity log says so in words, without any database ID.
  await tab("activity").click();
  const log = admin.getByTestId("activity-table");
  await expect(log).toContainText("Profile updated");
  await expect(log).toContainText("Department changed");
  const text = squash(await log.innerText());
  expect(text).toContain(`Department: ${DEPT_A} → ${DEPT_B}`);
  expect(text).toContain(PHONE);
  expect(text).toContain("Moved to the new faculty");
  expect(text).not.toMatch(UUID_PATTERN);

  // Database-backed.
  const row = await userByEmail(DARA.email);
  expect(row).toMatchObject({ phone: PHONE, gender: "FEMALE", date_of_birth: "2003-04-05", address: ADDRESS });
  const dept = await db(async (c) => (await c.query<{ name: string }>(`SELECT name FROM department WHERE id = $1`, [row.department_id])).rows[0]!.name);
  expect(dept).toBe(DEPT_B);
});

test("the student sees their own profile, read-only, and nothing about anyone else", async ({ browser }) => {
  ({ context: studentContext, page: student } = await firstLogin(browser, dara));
  await student.goto("/en/profile");
  const card = student.getByTestId("my-profile");
  await expect(card).toBeVisible();
  await expect(card).toContainText("Only an administrator can change this information.");
  for (const value of [DARA.name, DARA.email, PHONE, "Female", "2003-04-05", ADDRESS, DEPT_B, "BBU student", "Active"]) {
    await expect(card).toContainText(value);
  }
  await expect(student.getByTestId("my-student-id")).toHaveText(dara.code);
  await expect(student.getByTestId("my-university-id")).toHaveText(DARA.bbuId);
  await shot(student, "57-my-profile");

  // Read-only: no field, no edit link, no admin tools.
  await expect(card.locator("input, textarea, select")).toHaveCount(0);
  await expect(student.getByRole("link", { name: /edit/i })).toHaveCount(0);
  await expect(student.getByRole("link", { name: "Open administration" })).toHaveCount(0);

  // The admin pages for this very student turn the student away.
  for (const target of [`/en/admin/students/${dara.id}`, `/en/admin/students/${dara.id}/edit`, "/en/admin/students"]) {
    await student.goto(target);
    await expect(student, `${target} must not be reachable by the student`).toHaveURL(/\/en\/account$/);
  }

  // Nothing of another student is on the page.
  await student.goto("/en/account");
  const html = await student.content();
  for (const value of [OTHER.name, OTHER.email, other.code]) expect(html).not.toContain(value);
  await student.goto("/en/profile");
  const profileHtml = await student.content();
  for (const value of [OTHER.name, OTHER.email, other.code]) expect(profileHtml).not.toContain(value);
});

test("a student changes their own phone number and address, and nothing else; a wrong phone number is refused", async () => {
  await student.goto("/en/profile");
  const form = student.getByTestId("contact-form");
  const before = await userByEmail(DARA.email);

  await form.getByLabel("Phone").fill("call me");
  await student.getByTestId("contact-save").click();
  await expect(form.locator("#contact-phone-error")).toBeVisible();

  await form.getByLabel("Phone").fill("+855 11 222 333");
  await form.getByLabel("Address").fill("Street 271, Phnom Penh");
  await student.getByTestId("contact-save").click();
  await expect(form.getByRole("status")).toHaveText("Your contact details were saved.");
  await expect(student.getByTestId("my-profile")).toContainText("+855 11 222 333");
  await expect(student.getByTestId("my-profile")).toContainText("Street 271, Phnom Penh");
  expect((await userByEmail(DARA.email)).name).toBe(before.name);

  // The administrator sees what the student saved.
  await admin.goto(`/en/admin/students/${dara.id}?tab=personal`);
  await expect(admin.getByRole("main")).toContainText("+855 11 222 333");

  // Put back what the later tests expect.
  await form.getByLabel("Phone").fill(PHONE);
  await form.getByLabel("Address").fill(ADDRESS);
  await student.getByTestId("contact-save").click();
  await expect(form.getByRole("status")).toHaveText("Your contact details were saved.");
});

test("profile photo: a wrong file is refused, a picture can be previewed, saved, shown and removed", async ({ browser }) => {
  await admin.goto(`/en/admin/students/${dara.id}?tab=personal`);
  const uploader = admin.getByTestId("photo-uploader");
  const input = admin.getByTestId("photo-input");
  await expect(uploader.getByTestId("photo-remove")).toHaveCount(0); // no photo yet: initials are shown
  await expect(uploader).toContainText("PD");

  // The browser refuses the wrong type and the wrong size at once...
  await input.setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("not a picture") });
  await expect(uploader.getByText("Only JPG, PNG or WebP pictures can be used.")).toBeVisible();
  await expect(admin.getByTestId("photo-upload")).toHaveCount(0);
  await input.setInputFiles({ name: "huge.png", mimeType: "image/png", buffer: Buffer.alloc(4 * 1024 * 1024 + 1) });
  await expect(uploader.getByText("The picture is larger than 4 MB.")).toBeVisible();
  await expect(admin.getByTestId("photo-upload")).toHaveCount(0);

  // ...and the server judges the real bytes: a file that only CLAIMS to be a PNG is refused.
  await input.setInputFiles({ name: "fake.png", mimeType: "image/png", buffer: Buffer.from("this is not really a png") });
  await admin.getByTestId("photo-upload").click();
  await expect(uploader.getByRole("alert")).toContainText(/could not be read|Only JPG, PNG or WebP/);
  expect((await userByEmail(DARA.email)).photo_file).toBeNull();

  // A real picture: chosen, previewed (it really renders), then saved.
  await input.setInputFiles({ name: "dara.png", mimeType: "image/png", buffer: await pngFixture() });
  const preview = admin.getByTestId("photo-preview");
  await expect(preview).toBeVisible();
  await expect.poll(() => preview.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  await expect(uploader).toContainText("dara.png");
  await shot(admin, "58-photo-preview");
  await admin.getByTestId("photo-upload").click();

  // Saved: the preview is replaced by the stored picture, which loads from the signed-in photo route.
  await expect(admin.getByTestId("photo-remove")).toBeVisible();
  await expect(admin.getByTestId("photo-preview")).toHaveCount(0);
  const avatar = uploader.locator("img");
  await expect(avatar).toHaveAttribute("src", new RegExp(`/api/students/${dara.id}/photo`));
  await expect.poll(() => avatar.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(0);
  const stored = (await userByEmail(DARA.email)).photo_file;
  expect(stored).toMatch(/^[0-9a-f-]{36}\.webp$/);

  // The route serves a 512 x 512 WebP (the server re-encodes every upload) to the administrator...
  const reply = await admin.request.get(`/api/students/${dara.id}/photo`);
  expect(reply.status()).toBe(200);
  expect(reply.headers()["content-type"]).toBe("image/webp");
  const meta = await sharp(await reply.body()).metadata();
  expect({ format: meta.format, width: meta.width, height: meta.height }).toEqual({ format: "webp", width: 512, height: 512 });

  // ...and to the student themself, but not to another student, and not to a signed-out visitor.
  expect((await student.request.get(`/api/students/${dara.id}/photo`)).status()).toBe(200);
  await student.goto("/en/profile");
  await expect.poll(() => student.getByTestId("my-profile").locator("img").evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(0);
  const upload = await admin.request.post(`/api/admin/students/${other.id}/photo`, { headers: { "Content-Type": "image/png" }, data: await pngFixture(200) });
  expect(upload.status()).toBe(201); // the administrator API itself works
  expect((await student.request.get(`/api/students/${other.id}/photo`)).status()).toBe(404);
  const visitor = await browser.newContext();
  expect((await visitor.request.get(`/api/students/${dara.id}/photo`)).status()).toBe(401);
  await visitor.close();

  // The directory shows the picture too.
  await admin.goto(`/en/admin/students?q=${encodeURIComponent(DARA.name)}`);
  await expect(admin.getByTestId(`student-row-${dara.id}`).locator("img")).toHaveCount(1);

  // Removing it brings the initials back, deletes the stored file and the route answers 404.
  await admin.goto(`/en/admin/students/${dara.id}?tab=personal`);
  await admin.getByTestId("photo-remove").click();
  await expect(admin.getByTestId("photo-remove")).toHaveCount(0);
  await expect(admin.getByTestId("photo-uploader")).toContainText("PD");
  expect((await admin.request.get(`/api/students/${dara.id}/photo`)).status()).toBe(404);
  expect((await userByEmail(DARA.email)).photo_file).toBeNull();
  expect(await db(async (client) => (await client.query('SELECT 1 FROM "user_photo" WHERE user_id = $1', [dara.id])).rowCount)).toBe(0);

  // The photo's activity is not a "sensitive" record: but the page still shows no ID anywhere.
  await admin.goto(`/en/admin/students/${dara.id}?tab=activity`);
  expect(squash(await admin.getByTestId("activity-table").innerText())).not.toMatch(UUID_PATTERN);
});
