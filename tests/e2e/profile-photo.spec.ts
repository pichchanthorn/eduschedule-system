import fs from "node:fs";
import path from "node:path";
import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { makeGif } from "../support/poster-fixtures";
import { createDepartment, createStudent, dbWrite, firstLogin, msg, openAdmin, pageOverflow, pngFixture, userByEmail, ADMIN_EMAIL, type CreatedStudent } from "./support/flows";

// Profile photos: a student and an administrator manage their OWN photo from My account, the top bar shows it at once (no sign-out,
// no reload), the same photo shows everywhere the person is shown, and nobody can change someone else's through the account
// route. Runs against the disposable "_e2e" database; the pictures go to a throw-away folder.

const DEPT = "E2E Photo Dept";
const SAM = { name: "Photo Sam", email: "photo-sam@example.com", bbuId: "BBU-E2E-0601" };
const PAT = { name: "Photo Pat", email: "photo-pat@example.com" };

test.describe.configure({ mode: "serial" });

let adminContext: BrowserContext;
let admin: Page;
let sam: CreatedStudent;
let pat: CreatedStudent;
let samContext: BrowserContext;
let samPage: Page;
let patContext: BrowserContext;
let patPage: Page;

test.beforeAll(async ({ browser }) => {
  test.setTimeout(180_000);
  ({ context: adminContext, page: admin } = await openAdmin(browser));
  await createDepartment(admin, DEPT);
  sam = await createStudent(admin, { ...SAM, type: "BBU", department: DEPT });
  pat = await createStudent(admin, { ...PAT, type: "EXTERNAL" });
  ({ context: samContext, page: samPage } = await firstLogin(browser, sam));
  ({ context: patContext, page: patPage } = await firstLogin(browser, pat));
});

test.afterAll(async () => {
  // The administrator is shared with the other specs: leave no photo on it.
  await dbWrite('UPDATE "user" SET photo_file = NULL WHERE email = $1', [ADMIN_EMAIL]).catch(() => undefined);
  await samContext?.close();
  await patContext?.close();
  await adminContext?.close();
});

const photoFileOf = async (email: string) => (await userByEmail(email)).photo_file;
const onDisk = (name: string | null) => (name && process.env.E2E_PHOTO_DIR ? fs.existsSync(path.join(process.env.E2E_PHOTO_DIR, name)) : null);

/** The avatar in the top bar (the link next to the person's name). */
const topAvatar = (page: Page) => page.getByTestId("topbar-avatar").getByTestId("user-avatar");
const uploaderOf = (page: Page) => page.getByTestId("profile-photo-card").getByTestId("photo-uploader");

async function expectShowsPhoto(avatar: Locator, userId: string) {
  await expect(avatar).toHaveAttribute("data-has-photo", "true");
  const img = avatar.locator("img");
  await expect(img).toHaveAttribute("src", new RegExp(`^/api/students/${userId}/photo\\?v=[0-9a-f-]{36}\\.webp$`));
  // the picture really loaded (a broken image has no width)
  await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).complete && (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
}

async function choose(page: Page, file: { name: string; mimeType: string; buffer: Buffer }) {
  await uploaderOf(page).getByTestId("photo-input").setInputFiles(file);
}

test("with no photo, the top bar shows the person's initials, for a student and for an administrator", async () => {
  await samPage.goto("/en/account");
  await expect(topAvatar(samPage)).toHaveAttribute("data-has-photo", "false");
  await expect(topAvatar(samPage)).toHaveText("PS");
  await expect(topAvatar(samPage).locator("img")).toHaveCount(0);

  await admin.goto("/en/account");
  await expect(topAvatar(admin)).toHaveAttribute("data-has-photo", "false");
  await expect(topAvatar(admin)).toHaveText("EA");
});

test("a student uploads their own photo, sees a preview first, and the top bar updates without a reload", async () => {
  await samPage.goto("/en/account");
  await expect(uploaderOf(samPage)).toBeVisible();
  await expect(uploaderOf(samPage).getByTestId("photo-remove")).toHaveCount(0);
  await samPage.evaluate(() => ((window as unknown as { __stay: number }).__stay = 1)); // proves the page is never reloaded

  await choose(samPage, { name: "me.png", mimeType: "image/png", buffer: await pngFixture(240) });
  await expect(uploaderOf(samPage).getByTestId("photo-preview")).toBeVisible();
  expect(await photoFileOf(sam.email)).toBeNull(); // nothing is saved until "Save photo"

  await uploaderOf(samPage).getByTestId("photo-upload").click();
  await expect(uploaderOf(samPage).getByTestId("photo-success")).toHaveText("Your photo was saved.");
  await expectShowsPhoto(topAvatar(samPage), sam.id);
  await expectShowsPhoto(uploaderOf(samPage).getByTestId("user-avatar"), sam.id);
  await expect(uploaderOf(samPage).getByTestId("photo-preview")).toHaveCount(0);
  expect(await samPage.evaluate(() => (window as unknown as { __stay?: number }).__stay)).toBe(1);

  const stored = await photoFileOf(sam.email);
  expect(stored).toMatch(/^[0-9a-f-]{36}\.webp$/);
  expect(onDisk(stored) ?? true).toBe(true);
  const served = await samPage.request.get(`/api/students/${sam.id}/photo`);
  expect(served.status()).toBe(200);
  expect(served.headers()["content-type"]).toBe("image/webp");
});

test("the same photo shows on the other student pages, and for an administrator on the profile and in the student list", async () => {
  await samPage.goto("/en/registrations");
  await expectShowsPhoto(topAvatar(samPage), sam.id);

  await admin.goto(`/en/admin/students/${sam.id}`);
  await expectShowsPhoto(admin.locator(`[data-testid=user-avatar]:has(img[src^="/api/students/${sam.id}/photo"])`).first(), sam.id);

  await admin.goto(`/en/admin/students?q=${encodeURIComponent(SAM.email)}`);
  await expectShowsPhoto(admin.getByRole("row").filter({ hasText: SAM.name }).getByTestId("user-avatar").first(), sam.id);
});

test("a student replaces their own photo: the picture and the address change, and the old file is deleted", async () => {
  const before = await photoFileOf(sam.email);
  const srcBefore = await topAvatar(samPage).locator("img").getAttribute("src");

  await samPage.goto("/en/account");
  await choose(samPage, { name: "newer.png", mimeType: "image/png", buffer: await pngFixture(300) });
  await uploaderOf(samPage).getByTestId("photo-upload").click();
  await expect(uploaderOf(samPage).getByTestId("photo-success")).toBeVisible();
  await expect.poll(() => topAvatar(samPage).locator("img").getAttribute("src")).not.toBe(srcBefore);

  const after = await photoFileOf(sam.email);
  expect(after).not.toBe(before);
  await expectShowsPhoto(topAvatar(samPage), sam.id);
  expect(onDisk(before) ?? false).toBe(false);
  expect(onDisk(after) ?? true).toBe(true);
});

test("a wrong file is refused with a clear message, in the browser and again by the server, and nothing changes", async () => {
  const before = await photoFileOf(sam.email);
  await samPage.goto("/en/account");

  await choose(samPage, { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("not a picture") });
  await expect(uploaderOf(samPage).getByTestId("photo-error")).toContainText("Only JPG, PNG or WebP pictures can be used.");
  await expect(uploaderOf(samPage).getByTestId("photo-upload")).toHaveCount(0);

  await choose(samPage, { name: "huge.png", mimeType: "image/png", buffer: Buffer.alloc(5 * 1024 * 1024 + 1) });
  await expect(uploaderOf(samPage).getByTestId("photo-error")).toContainText("The picture is larger than 5 MB.");
  await expect(uploaderOf(samPage).getByTestId("photo-upload")).toHaveCount(0);

  // The browser's checks are only a convenience. The server judges the real bytes, whatever the request claims.
  const post = (body: Buffer, type: string) => samPage.request.post("/api/account/photo", { headers: { "Content-Type": type }, data: body });
  const code = async (r: Awaited<ReturnType<typeof post>>) => [r.status(), ((await r.json()) as { error: { code: string } }).error.code];
  expect(await code(await post(Buffer.from("plain text pretending to be a picture"), "image/png"))).toEqual([422, "UNREADABLE"]);
  expect(await code(await post(await makeGif(200, 200), "image/png"))).toEqual([415, "UNSUPPORTED_TYPE"]);
  // a scripted SVG is never accepted as a picture (refused as unsupported or unreadable, depending on how much of it can be parsed)
  expect([415, 422]).toContain((await post(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'><script>1</script></svg>"), "image/png")).status());
  expect(await code(await post(Buffer.alloc(6 * 1024 * 1024), "image/png"))).toEqual([413, "TOO_LARGE"]);
  expect(await code(await post(Buffer.alloc(0), "image/png"))).toEqual([422, "UNREADABLE"]);

  expect(await photoFileOf(sam.email)).toBe(before);
});

test("nobody can change someone else's photo: not through the account route, not through the administrator route", async ({ browser }) => {
  const samBefore = await photoFileOf(sam.email);
  expect(await photoFileOf(pat.email)).toBeNull();

  // The account route has no "whose photo" input: whatever the request says, only the signed-in person's photo changes.
  const own = await patPage.request.post(`/api/account/photo?id=${sam.id}&userId=${sam.id}`, { headers: { "Content-Type": "image/png" }, data: await pngFixture(200) });
  expect(own.status()).toBe(201);
  expect(await photoFileOf(sam.email)).toBe(samBefore);
  expect(await photoFileOf(pat.email)).not.toBeNull();

  // The administrator route refuses a student, for anyone (another student, an administrator, themselves).
  for (const id of [sam.id, pat.id, (await userByEmail(ADMIN_EMAIL)).id]) {
    const r = await patPage.request.post(`/api/admin/students/${id}/photo`, { headers: { "Content-Type": "image/png" }, data: await pngFixture(64) });
    expect(r.status(), `a student must not set the photo of ${id}`).toBe(403);
  }
  expect(await photoFileOf(sam.email)).toBe(samBefore);

  // And nobody else's picture can be read: not Sam's by Pat, not the administrator's by a student.
  expect((await patPage.request.get(`/api/students/${sam.id}/photo`)).status()).toBe(404);
  expect((await samPage.request.get(`/api/students/${pat.id}/photo`)).status()).toBe(404);

  // Signed out, or from another website: refused, and nothing changes.
  const visitor = await browser.newContext();
  expect((await visitor.request.post("/api/account/photo", { headers: { "Content-Type": "image/png" }, data: await pngFixture(64) })).status()).toBe(401);
  await visitor.close();
  const cross = await samPage.request.post("/api/account/photo", { headers: { "Content-Type": "image/png", Origin: "https://evil.example", "Sec-Fetch-Site": "cross-site" }, data: await pngFixture(64) });
  expect(cross.status()).toBe(403);
  expect(await photoFileOf(sam.email)).toBe(samBefore);
});

test("a student removes their own photo: the initials come back at once, the file is deleted", async () => {
  const stored = await photoFileOf(sam.email);
  await samPage.goto("/en/account");
  await uploaderOf(samPage).getByTestId("photo-remove").click();
  await expect(uploaderOf(samPage).getByTestId("photo-success")).toHaveText("The photo was removed.");
  await expect(topAvatar(samPage)).toHaveAttribute("data-has-photo", "false");
  await expect(topAvatar(samPage)).toHaveText("PS");
  await expect(uploaderOf(samPage).getByTestId("photo-remove")).toHaveCount(0);
  expect(await photoFileOf(sam.email)).toBeNull();
  expect(onDisk(stored) ?? false).toBe(false);
  expect((await samPage.request.get(`/api/students/${sam.id}/photo`)).status()).toBe(404);
  // Pat's was not touched.
  expect(await photoFileOf(pat.email)).not.toBeNull();
});

test("an administrator uploads their own photo from My account, sees it in the top bar, and still manages students' photos", async () => {
  const adminId = (await userByEmail(ADMIN_EMAIL)).id;
  await admin.goto("/en/account");
  await expect(admin.getByRole("heading", { level: 2, name: "Profile photo" })).toBeVisible();
  await choose(admin, { name: "admin.png", mimeType: "image/png", buffer: await pngFixture(260) });
  await expect(uploaderOf(admin).getByTestId("photo-preview")).toBeVisible();
  await uploaderOf(admin).getByTestId("photo-upload").click();
  await expect(uploaderOf(admin).getByTestId("photo-success")).toBeVisible();
  await expectShowsPhoto(topAvatar(admin), adminId);
  expect(await photoFileOf(ADMIN_EMAIL)).not.toBeNull();

  // The administrator's avatar shows on every admin page, and only the administrator can read the picture.
  await admin.goto("/en/admin/students");
  await expectShowsPhoto(topAvatar(admin), adminId);
  expect((await admin.request.get(`/api/students/${adminId}/photo`)).status()).toBe(200);
  expect((await patPage.request.get(`/api/students/${adminId}/photo`)).status()).toBe(404);

  // Managing a student's photo is unchanged: the administrator route still works for them.
  const studentPhoto = await admin.request.post(`/api/admin/students/${sam.id}/photo`, { headers: { "Content-Type": "image/png" }, data: await pngFixture(180) });
  expect(studentPhoto.status()).toBe(201);
  expect(await photoFileOf(sam.email)).not.toBeNull();
  expect(await photoFileOf(ADMIN_EMAIL)).not.toBeNull(); // the administrator's own was not replaced by that
  await samPage.goto("/en/account");
  await expectShowsPhoto(topAvatar(samPage), sam.id); // and the student sees the one the administrator set, at once

  // Remove: the initials return.
  await admin.goto("/en/account");
  await uploaderOf(admin).getByTestId("photo-remove").click();
  await expect(topAvatar(admin)).toHaveAttribute("data-has-photo", "false");
  expect(await photoFileOf(ADMIN_EMAIL)).toBeNull();
});

test("Khmer and a phone: the photo card is translated, the file input is labelled, and nothing overflows", async ({ browser }) => {
  const { context, page } = await openAdmin(browser, "km");
  try {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto("/km/account");
    await expect(page.getByRole("heading", { level: 2, name: msg("km", "account.photoTitle") })).toBeVisible();
    await expect(page.getByLabel(msg("km", "students.photo.choose"), { exact: true })).toHaveCount(1); // an accessible name for the file input
    await expect(page.getByTestId("profile-photo-card").getByTestId("photo-choose")).toHaveText(msg("km", "students.photo.choose"));
    expect(await pageOverflow(page)).toBeLessThanOrEqual(0);

    await samPage.setViewportSize({ width: 360, height: 740 });
    await samPage.goto("/en/account");
    await expect(topAvatar(samPage)).toBeVisible();
    expect(await pageOverflow(samPage)).toBeLessThanOrEqual(0);
    await samPage.setViewportSize({ width: 1280, height: 800 });
  } finally {
    await context.close();
  }
});
