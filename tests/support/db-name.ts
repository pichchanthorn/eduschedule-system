import type { PrismaClient } from "@/generated/prisma/client";

/**
 * Call from a beforeAll BEFORE any test writes. It asks the database SERVER which database this
 * connection is really using and requires that to (a) match the database named in the configured URL
 * and (b) end in "_test". This is a second guard on top of the URL check in tests/support/guard.ts.
 */
export async function assertConnectedToTestDatabase(prisma: PrismaClient): Promise<string> {
  const rows = await prisma.$queryRawUnsafe<{ name: string }[]>("SELECT current_database() AS name");
  const serverName = rows[0]?.name;
  const urlName = new URL(process.env.DATABASE_URL ?? "").pathname.replace(/^\//, "");
  if (!serverName || serverName !== urlName || !serverName.endsWith("_test")) {
    throw new Error(
      `Refusing to run: server database "${serverName}" does not match the configured test database "${urlName}" ending in "_test".`,
    );
  }
  return serverName;
}
