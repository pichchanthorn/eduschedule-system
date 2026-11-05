import type { PrismaClient } from "@/generated/prisma/client";
import type { RateLimitHit, RateLimitStore } from "./store";

// NOTE: `verification.expires_at` is `timestamp WITHOUT time zone` and Prisma stores UTC in it,
// so every comparison below is made against an explicit UTC "now": (now() AT TIME ZONE 'UTC').

/**
 * Rate-limit counters in PostgreSQL, shared by every app instance.
 *
 * Rows live in the existing `verification` table (a generic expiring key/value table), keyed by
 * its primary key with identifier "rate-limit". That avoids a schema change. A dedicated table is a
 * possible follow-up. `hit` is ONE atomic statement (INSERT .. ON CONFLICT DO UPDATE): concurrent
 * callers on any number of instances are serialized by the row lock, so counts never lose updates.
 */
export class PostgresRateLimitStore implements RateLimitStore {
  constructor(
    private readonly db: Pick<PrismaClient, "$queryRaw" | "$executeRaw">,
    private readonly options: { cleanupProbability?: number } = {},
  ) {}

  async hit(key: string, windowSeconds: number): Promise<RateLimitHit> {
    const rows = await this.db.$queryRaw<{ count: number; retry: number }[]>`
      INSERT INTO "verification" ("id", "identifier", "value", "expires_at")
      VALUES (${key}, 'rate-limit', '1', (now() AT TIME ZONE 'UTC') + make_interval(secs => ${windowSeconds}::double precision))
      ON CONFLICT ("id") DO UPDATE SET
        "value" = CASE WHEN "verification"."expires_at" <= (now() AT TIME ZONE 'UTC')
                       THEN '1' ELSE (("verification"."value")::int + 1)::text END,
        "expires_at" = CASE WHEN "verification"."expires_at" <= (now() AT TIME ZONE 'UTC')
                            THEN (now() AT TIME ZONE 'UTC') + make_interval(secs => ${windowSeconds}::double precision)
                            ELSE "verification"."expires_at" END,
        "updated_at" = (now() AT TIME ZONE 'UTC')
      WHERE "verification"."identifier" = 'rate-limit'
      RETURNING ("value")::int AS count,
                GREATEST(1, CEIL(EXTRACT(EPOCH FROM ("expires_at" - (now() AT TIME ZONE 'UTC')))))::int AS retry`;
    const row = rows[0];
    if (!row) throw new Error("rate-limit store: bucket id collides with a non rate-limit row");

    const p = this.options.cleanupProbability ?? 0.01;
    if (p > 0 && Math.random() < p) void this.cleanupExpired().catch(() => undefined);

    return { count: row.count, retryAfterSeconds: row.retry };
  }

  async refund(key: string): Promise<void> {
    await this.db.$executeRaw`
      UPDATE "verification"
      SET "value" = GREATEST(("value")::int - 1, 0)::text, "updated_at" = (now() AT TIME ZONE 'UTC')
      WHERE "id" = ${key} AND "identifier" = 'rate-limit' AND "expires_at" > (now() AT TIME ZONE 'UTC')`;
  }

  async reset(key: string): Promise<void> {
    await this.db.$executeRaw`DELETE FROM "verification" WHERE "id" = ${key} AND "identifier" = 'rate-limit'`;
  }

  async peek(key: string): Promise<number> {
    const rows = await this.db.$queryRaw<{ count: number }[]>`
      SELECT ("value")::int AS count FROM "verification"
      WHERE "id" = ${key} AND "identifier" = 'rate-limit' AND "expires_at" > (now() AT TIME ZONE 'UTC')`;
    return rows[0]?.count ?? 0;
  }

  /** Removes long-expired buckets so the table cannot grow without bound. Returns rows removed. */
  async cleanupExpired(): Promise<number> {
    return this.db.$executeRaw`
      DELETE FROM "verification"
      WHERE "identifier" = 'rate-limit' AND "expires_at" < (now() AT TIME ZONE 'UTC') - interval '1 hour'`;
  }
}
