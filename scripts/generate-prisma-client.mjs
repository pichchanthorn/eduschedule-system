/**
 * Runs `prisma generate` after `pnpm install`, so a fresh checkout can typecheck, build and run
 * without a separate manual step (the generated client is gitignored).
 *
 * Why not just `"postinstall": "prisma generate"`?
 *   Generation never connects to a database, but prisma.config.ts requires DATABASE_URL to be SET.
 *   A fresh checkout or CI job has no .env yet, so the plain command would make `pnpm install` fail.
 *   This wrapper supplies a harmless placeholder for that one command only.
 *
 * It is also tolerant on purpose: if the prisma CLI is not installed (e.g. `pnpm install --prod`) or
 * PRISMA_SKIP_POSTINSTALL_GENERATE is set, it does nothing and exits 0 instead of breaking the install.
 * Plain Node, no shell: works the same on Windows, macOS and Linux.
 */
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";

if (process.env.PRISMA_SKIP_POSTINSTALL_GENERATE) {
  console.log("[postinstall] PRISMA_SKIP_POSTINSTALL_GENERATE is set: skipping prisma generate.");
  process.exit(0);
}

let cli;
try {
  cli = createRequire(import.meta.url).resolve("prisma/build/index.js");
} catch {
  console.log("[postinstall] prisma CLI not installed (production-only install?): skipping prisma generate.");
  process.exit(0);
}

const env = { ...process.env };
if (!env.DATABASE_URL) env.DATABASE_URL = "postgresql://placeholder:placeholder@localhost:5432/placeholder";

const result = spawnSync(process.execPath, [cli, "generate"], { stdio: "inherit", env });
if (result.status !== 0) {
  console.error("[postinstall] prisma generate failed. Run `pnpm db:generate` after fixing the error above.");
}
process.exit(result.status ?? 1);
