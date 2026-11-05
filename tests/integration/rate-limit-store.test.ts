import { describe, expect, it } from "vitest";
import { prisma } from "@/server/db";
import { PostgresRateLimitStore } from "@/server/rate-limit/postgres-store";

const store = new PostgresRateLimitStore(prisma, { cleanupProbability: 0 });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("PostgresRateLimitStore (real PostgreSQL)", () => {
  it("counts hits and reports the time left in the window", async () => {
    const a = await store.hit("rl:t:a", 600);
    const b = await store.hit("rl:t:a", 600);
    expect([a.count, b.count]).toEqual([1, 2]);
    expect(b.retryAfterSeconds).toBeGreaterThan(590);
    expect(b.retryAfterSeconds).toBeLessThanOrEqual(600);
    expect(await store.peek("rl:t:a")).toBe(2);
  });

  it("is ATOMIC: 60 concurrent hits produce exactly the counts 1..60, none lost or duplicated", async () => {
    const hits = await Promise.all(Array.from({ length: 60 }, () => store.hit("rl:t:concurrent", 600)));
    const counts = hits.map((h) => h.count).sort((x, y) => x - y);
    expect(counts).toEqual(Array.from({ length: 60 }, (_, i) => i + 1));
    expect(await store.peek("rl:t:concurrent")).toBe(60);
  });

  it("keeps buckets independent", async () => {
    await store.hit("rl:t:x", 600);
    await store.hit("rl:t:x", 600);
    expect((await store.hit("rl:t:y", 600)).count).toBe(1);
  });

  it("starts a fresh window once the old one has expired", async () => {
    await store.hit("rl:t:short", 1);
    await store.hit("rl:t:short", 1);
    await sleep(1300);
    expect(await store.peek("rl:t:short")).toBe(0);
    expect((await store.hit("rl:t:short", 1)).count).toBe(1);
  });

  it("stores expiry in UTC regardless of the database session time zone", async () => {
    await prisma.$executeRawUnsafe("SET TIME ZONE 'Asia/Phnom_Penh'");
    try {
      await store.hit("rl:t:tz", 600);
      const [row] = await prisma.$queryRawUnsafe<{ secs: number }[]>(
        `SELECT EXTRACT(EPOCH FROM ("expires_at" - (now() AT TIME ZONE 'UTC')))::int AS secs FROM "verification" WHERE "id" = 'rl:t:tz'`,
      );
      expect(row?.secs).toBeGreaterThan(590);
      expect(row?.secs).toBeLessThanOrEqual(600);
    } finally {
      await prisma.$executeRawUnsafe("RESET TIME ZONE");
    }
  });

  it("refund hands one back and never goes below zero; reset forgets the bucket", async () => {
    await store.hit("rl:t:r", 600);
    await store.hit("rl:t:r", 600);
    await store.refund("rl:t:r");
    expect(await store.peek("rl:t:r")).toBe(1);
    await store.refund("rl:t:r");
    await store.refund("rl:t:r");
    expect(await store.peek("rl:t:r")).toBe(0);
    await store.hit("rl:t:r", 600);
    await store.reset("rl:t:r");
    expect(await store.peek("rl:t:r")).toBe(0);
    await store.refund("rl:t:missing"); // no row: must not throw
  });

  it("cleanup removes only long-expired RATE-LIMIT rows", async () => {
    await prisma.$executeRawUnsafe(`
      INSERT INTO "verification" (id, identifier, value, expires_at) VALUES
        ('rl:t:old',    'rate-limit',         '3', (now() AT TIME ZONE 'UTC') - interval '2 hours'),
        ('rl:t:recent', 'rate-limit',         '3', (now() AT TIME ZONE 'UTC') - interval '5 minutes'),
        ('other:old',   'email-verification', 'x', (now() AT TIME ZONE 'UTC') - interval '2 hours')`);
    await store.hit("rl:t:live", 600);
    const removed = await store.cleanupExpired();
    expect(removed).toBe(1);
    const ids = (await prisma.verification.findMany({ select: { id: true } })).map((r) => r.id).sort();
    expect(ids).toEqual(["other:old", "rl:t:live", "rl:t:recent"]);
  });

  it("refuses to touch a non rate-limit row that happens to share an id", async () => {
    await prisma.$executeRawUnsafe(
      `INSERT INTO "verification" (id, identifier, value, expires_at) VALUES ('rl:t:clash', 'email-verification', 'secret-token', (now() AT TIME ZONE 'UTC') + interval '1 day')`,
    );
    await expect(store.hit("rl:t:clash", 600)).rejects.toThrow(/collides/);
    const row = await prisma.verification.findUniqueOrThrow({ where: { id: "rl:t:clash" } });
    expect(row.value).toBe("secret-token");
  });
});
