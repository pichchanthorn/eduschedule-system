import { execFileSync } from "node:child_process";
import pg from "pg";

/**
 * Builds a process invocation for `pnpm <args>` that works on Windows and POSIX without a shell string.
 *
 * On Windows pnpm is a `pnpm.cmd` shim: spawning "pnpm" fails with ENOENT, and spawning "pnpm.cmd" directly fails
 * with EINVAL (Node refuses to run .cmd/.bat files without a shell since CVE-2024-27980). So on Windows the shim is
 * run through `cmd.exe /d /s /c`. This is not `shell: true`: the executable is cmd.exe, and every argument is a
 * fixed literal passed as a separate array element; nothing from the environment or user input reaches the command
 * line (the database URL and secrets travel only in `env`). WSL/Linux/macOS run the plain `pnpm` binary.
 */
export function pnpmInvocation(
  args: readonly string[],
  platform: NodeJS.Platform = process.platform,
  comSpec: string | undefined = process.env.ComSpec,
): { command: string; args: string[] } {
  if (platform === "win32") {
    return { command: comSpec || "cmd.exe", args: ["/d", "/s", "/c", "pnpm.cmd", ...args] };
  }
  return { command: "pnpm", args: [...args] };
}

function runPnpm(args: readonly string[], options: { env: NodeJS.ProcessEnv }) {
  const invocation = pnpmInvocation(args);
  execFileSync(invocation.command, invocation.args, { env: options.env, stdio: "pipe" });
}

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
  runPnpm(["exec", "prisma", "migrate", "deploy"], { env });

  const client = new pg.Client({ connectionString: url });
  await client.connect();
  // The catalog tables are wiped too, so every run starts from an empty catalog and the specs can assert on it.
  await client.query(
    'TRUNCATE TABLE "section", "classroom", "instructor", "term", "course", "department", "student_id_counter", "student_system_id_counter", "session", "account", "verification", "user" RESTART IDENTITY CASCADE',
  );
  await client.end();

  // Create the admin through the real operator script (also exercises `pnpm admin:create`).
  runPnpm(["admin:create"], {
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
