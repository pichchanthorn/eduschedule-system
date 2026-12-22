import { randomBytes } from "node:crypto";
import path from "node:path";
import { defineConfig } from "vitest/config";

// Integration tests: real PostgreSQL, real Better Auth, real Prisma migrations.
// Requires TEST_DATABASE_URL pointing at a database whose name ends in "_test"
// (the suite TRUNCATES tables, so it refuses to run against anything else).
const testDatabaseUrl = process.env.TEST_DATABASE_URL;

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      "server-only": path.resolve(import.meta.dirname, "tests/support/server-only-stub.ts"),
    },
  },
  test: {
    include: ["tests/integration/**/*.test.ts"],
    environment: "node",
    globalSetup: ["tests/support/integration-global-setup.ts"],
    setupFiles: ["tests/support/integration-setup.ts"],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
    env: {
      DATABASE_URL: testDatabaseUrl ?? "",
      BETTER_AUTH_SECRET: randomBytes(32).toString("base64"),
      BETTER_AUTH_URL: "http://localhost:3000",
      // Never inherit a developer's proxy-trust settings: these tests assume "trust nothing".
      TRUSTED_PROXY_HEADER: "",
      TRUSTED_PROXY_HOPS: "",
      PUBLIC_SIGN_UP: "on",
      // Off, as on a site that never set it up. The tests of the feature turn it on themselves.
      BBU_EMAIL_VERIFICATION: "off",
      BBU_EMAIL_DOMAINS: "",
    },
  },
});
