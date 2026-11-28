import { afterAll, beforeEach } from "vitest";
import { assertTestDatabase } from "./guard";

assertTestDatabase(process.env.DATABASE_URL);

beforeEach(async () => {
  const { prisma } = await import("@/server/db");
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE "session", "account", "verification", "user", "student_system_id_counter" RESTART IDENTITY CASCADE',
  );
});

afterAll(async () => {
  const { prisma } = await import("@/server/db");
  await prisma.$disconnect();
});
