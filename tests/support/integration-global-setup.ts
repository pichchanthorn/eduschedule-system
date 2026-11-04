import { execSync } from "node:child_process";
import { assertTestDatabase } from "./guard";

// Applies the real migrations (including the hand-written CHECK constraints) once per run.
export default function setup() {
  const url = process.env.TEST_DATABASE_URL;
  assertTestDatabase(url);
  execSync("pnpm exec prisma migrate deploy", {
    stdio: "pipe",
    env: { ...process.env, DATABASE_URL: url },
  });
}
