import type { RateLimitHit, RateLimitStore } from "@/server/rate-limit/store";

/**
 * In-memory stand-in for the PostgreSQL store, with a controllable clock. Single-threaded JS makes each
 * method atomic, mirroring the guarantee of the real store's single SQL statement.
 */
export class FakeRateLimitStore implements RateLimitStore {
  nowMs = 1_000_000;
  readonly buckets = new Map<string, { count: number; expiresAt: number }>();
  readonly hitLog: string[] = [];

  advance(seconds: number) {
    this.nowMs += seconds * 1000;
  }

  async hit(key: string, windowSeconds: number): Promise<RateLimitHit> {
    this.hitLog.push(key);
    const existing = this.buckets.get(key);
    if (!existing || existing.expiresAt <= this.nowMs) {
      this.buckets.set(key, { count: 1, expiresAt: this.nowMs + windowSeconds * 1000 });
      return { count: 1, retryAfterSeconds: windowSeconds };
    }
    existing.count += 1;
    return { count: existing.count, retryAfterSeconds: Math.max(1, Math.ceil((existing.expiresAt - this.nowMs) / 1000)) };
  }

  async refund(key: string): Promise<void> {
    const b = this.buckets.get(key);
    if (b && b.expiresAt > this.nowMs) b.count = Math.max(0, b.count - 1);
  }

  async reset(key: string): Promise<void> {
    this.buckets.delete(key);
  }

  async peek(key: string): Promise<number> {
    const b = this.buckets.get(key);
    return b && b.expiresAt > this.nowMs ? b.count : 0;
  }
}
