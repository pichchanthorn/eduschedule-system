import { afterEach, describe, expect, it, vi } from "vitest";
import { guardedAttempt, type Bucket, type Outcome } from "@/server/rate-limit/attempts";
import { FakeRateLimitStore } from "../support/fake-store";

const bucket = (key: string, max: number, onSuccess: Bucket["onSuccess"] = "reset"): Bucket => ({ key, max, windowSeconds: 60, onSuccess });
const fail = () => "failure" as Outcome;
const ok = () => "success" as Outcome;

afterEach(() => vi.restoreAllMocks());

describe("guardedAttempt", () => {
  it("runs directly when there is nothing to guard", async () => {
    const store = new FakeRateLimitStore();
    const r = await guardedAttempt(store, [], async () => "x", ok);
    expect(r).toEqual({ blocked: false, value: "x" });
    expect(store.hitLog).toHaveLength(0);
  });

  it("allows exactly `max` failures, then blocks WITHOUT running the action", async () => {
    const store = new FakeRateLimitStore();
    const run = vi.fn(async () => "bad");
    for (let i = 0; i < 3; i++) expect((await guardedAttempt(store, [bucket("a", 3)], run, fail)).blocked).toBe(false);
    const fourth = await guardedAttempt(store, [bucket("a", 3)], run, fail);
    expect(fourth.blocked).toBe(true);
    expect(run).toHaveBeenCalledTimes(3);
  });

  it("is atomic under parallel guesses: only `max` of 50 simultaneous attempts get through", async () => {
    const store = new FakeRateLimitStore();
    let executed = 0;
    const results = await Promise.all(
      Array.from({ length: 50 }, () =>
        guardedAttempt(store, [bucket("a", 5)], async () => {
          executed += 1;
          await new Promise((r) => setTimeout(r, 1)); // slow action: a check-then-act design would let everyone in
          return "bad";
        }, fail),
      ),
    );
    expect(executed).toBe(5);
    expect(results.filter((r) => r.blocked)).toHaveLength(45);
  });

  it("applies each bucket's onSuccess rule: reset, refund or keep", async () => {
    const store = new FakeRateLimitStore();
    await store.hit("acct", 60);
    await store.hit("acct", 60); // 2 earlier failures
    await store.hit("ip", 60);
    await store.hit("ip", 60); // 2 earlier failures
    await store.hit("signup", 60);

    await guardedAttempt(store, [bucket("acct", 10, "reset"), bucket("ip", 10, "refund"), bucket("signup", 10, "keep")], async () => 1, ok);

    expect(await store.peek("acct")).toBe(0); // reset: the legitimate owner got in
    expect(await store.peek("ip")).toBe(2); // refund: this attempt's own count came back, earlier failures stay
    expect(await store.peek("signup")).toBe(2); // keep: successes count too
  });

  it("keeps the count on failure, and refunds everything on a neutral outcome", async () => {
    const store = new FakeRateLimitStore();
    await guardedAttempt(store, [bucket("a", 10)], async () => 1, fail);
    expect(await store.peek("a")).toBe(1);
    await guardedAttempt(store, [bucket("a", 10)], async () => 1, () => "neutral");
    expect(await store.peek("a")).toBe(1); // the neutral attempt's own hit was handed back
  });

  it("classifies and rethrows errors from the action", async () => {
    const store = new FakeRateLimitStore();
    const boom = new Error("boom");
    const seen: unknown[] = [];
    await expect(
      guardedAttempt(store, [bucket("a", 5)], async () => { throw boom; }, (r) => { seen.push(r); return "neutral"; }),
    ).rejects.toBe(boom);
    expect(seen).toEqual([{ error: boom }]);
    expect(await store.peek("a")).toBe(0);
  });

  it("when blocked by one bucket, hands the attempt back to the buckets that were not exceeded", async () => {
    const store = new FakeRateLimitStore();
    for (let i = 0; i < 2; i++) await guardedAttempt(store, [bucket("acct", 2), bucket("ip", 100)], async () => 1, fail);
    const blocked = await guardedAttempt(store, [bucket("acct", 2), bucket("ip", 100)], async () => 1, fail);
    expect(blocked.blocked).toBe(true);
    expect(await store.peek("ip")).toBe(2); // not 3: the blocked attempt never ran
  });

  it("reports the longest wait among exceeded buckets", async () => {
    const store = new FakeRateLimitStore();
    const short: Bucket = { key: "s", max: 0, windowSeconds: 30, onSuccess: "reset" };
    const long: Bucket = { key: "l", max: 0, windowSeconds: 900, onSuccess: "reset" };
    const r = await guardedAttempt(store, [short, long], async () => 1, ok);
    expect(r).toEqual({ blocked: true, retryAfterSeconds: 900 });
  });

  it("starts a fresh window after expiry", async () => {
    const store = new FakeRateLimitStore();
    for (let i = 0; i < 3; i++) await guardedAttempt(store, [bucket("a", 3)], async () => 1, fail);
    expect((await guardedAttempt(store, [bucket("a", 3)], async () => 1, fail)).blocked).toBe(true);
    store.advance(61);
    expect((await guardedAttempt(store, [bucket("a", 3)], async () => 1, fail)).blocked).toBe(false);
  });

  it("never turns a finished request into an error when bookkeeping fails", async () => {
    const store = new FakeRateLimitStore();
    vi.spyOn(store, "reset").mockRejectedValue(new Error("db down"));
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const r = await guardedAttempt(store, [bucket("a", 5, "reset")], async () => "logged in", ok);
    expect(r).toEqual({ blocked: false, value: "logged in" });
    expect(log).toHaveBeenCalled();
  });

  it("fails closed: a store error before the action propagates and the action never runs", async () => {
    const store = new FakeRateLimitStore();
    vi.spyOn(store, "hit").mockRejectedValue(new Error("db down"));
    const run = vi.fn(async () => 1);
    await expect(guardedAttempt(store, [bucket("a", 5)], run, ok)).rejects.toThrow("db down");
    expect(run).not.toHaveBeenCalled();
  });
});
