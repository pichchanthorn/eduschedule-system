import { randomBytes } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

// End-to-end tests run a real Next.js server against a dedicated, disposable database.
// Required: E2E_DATABASE_URL (database name must end in "_e2e": the suite wipes it).
// The admin password is generated per run, never hardcoded.
const PORT = 3100;
const baseURL = `http://localhost:${PORT}`;

process.env.E2E_ADMIN_EMAIL ??= "admin-e2e@example.com";
process.env.E2E_ADMIN_PASSWORD ??= randomBytes(18).toString("base64url");
process.env.E2E_AUTH_SECRET ??= randomBytes(32).toString("base64");
process.env.E2E_EXTERNAL_PASSWORD ??= `Ex-${randomBytes(12).toString("base64url")}`;
process.env.E2E_BBU_NEW_PASSWORD ??= `Bn-${randomBytes(12).toString("base64url")}`;
// Profile photos uploaded by the specs go to a throw-away folder, never into the repository's ./storage.
process.env.E2E_PHOTO_DIR ??= path.join(os.tmpdir(), "eduschedule-e2e-photos");
process.env.E2E_WRONG_PASSWORD ??= `Wr-${randomBytes(12).toString("base64url")}`;

export default defineConfig({
  testDir: "tests/e2e",
  globalSetup: "tests/e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  use: {
    baseURL,
    locale: "en-US",
    // A failed test keeps a screenshot and a trace (see test-results/); passing tests keep nothing.
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    launchOptions: process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {},
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `pnpm exec next dev -p ${PORT}`,
    url: `${baseURL}/en/login`,
    timeout: 180_000,
    reuseExistingServer: false,
    env: {
      DATABASE_URL: process.env.E2E_DATABASE_URL ?? "",
      BETTER_AUTH_SECRET: process.env.E2E_AUTH_SECRET,
      BETTER_AUTH_URL: baseURL,
      NEXT_TELEMETRY_DISABLED: "1",
      STUDENT_PHOTO_DIR: process.env.E2E_PHOTO_DIR,
      PUBLIC_SIGN_UP: "on",
      // Email is always OFF in the E2E server, whatever the developer's shell holds: no test can ever send a real email.
      EMAIL_PROVIDER: "none",
      EMAIL_FROM: "",
      RESEND_API_KEY: "",
    },
  },
});
