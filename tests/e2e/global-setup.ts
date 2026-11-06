import { execFileSync } from "node:child_process";
import pg from "pg";

export default async function globalSetup() {
  const url = process.env.E2E_DATABASE_URL;
  if (!url) throw new Error("E2E_DATABASE_URL is not set (database name must end in _e2e).");
  const dbName = new URL(url).pathname.replace(/^\//, "");
  if (!dbName.endsWith("_e2e")) throw new Error(`Refusing to wipe "${dbName}": name must end in "_e2e".`);

  // Ask the database SERVER which database this really is, before anything is written (migrating counts).
  const probe = new pg.Client({ connectionString: url });
  await probe.connect();
  const { rows } = await probe.query<{ name: string }>("SELECT current_database() AS name");
  await probe.end();
  if (rows[0]?.name !== dbName) {
    throw new Error(`Refusing to continue: the server reports database "${rows[0]?.name}", not "${dbName}".`);
  }

  const env = { ...process.env, DATABASE_URL: url };
  execFileSync("pnpm", ["exec", "prisma", "migrate", "deploy"], { env, stdio: "pipe" });

  const client = new pg.Client({ connectionString: url });
  await client.connect();
  // The catalog tables are wiped too, so every run starts from an empty catalog and the specs can assert on it.
  await client.query(
    'TRUNCATE TABLE "section", "term", "course", "session", "account", "verification", "user" RESTART IDENTITY CASCADE',
  );
  await client.end();

  // Create the admin through the real operator script (also exercises `pnpm admin:create`).
  execFileSync("pnpm", ["admin:create"], {
    stdio: "pipe",
    env: {
      ...env,
      BETTER_AUTH_SECRET: process.env.E2E_AUTH_SECRET!,
      BETTER_AUTH_URL: "http://localhost:3100",
      ADMIN_EMAIL: process.env.E2E_ADMIN_EMAIL!,
      ADMIN_NAME: "E2E Admin",
      ADMIN_PASSWORD: process.env.E2E_ADMIN_PASSWORD!,
    },
  });
}
