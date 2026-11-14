import { describe, expect, it } from "vitest";
import { createConcurrencyGate } from "@/features/catalog/poster-upload/concurrency-gate";

class FullError extends Error {}
const make = (limit: number, maxQueue: number) => createConcurrencyGate({ limit, maxQueue, onFull: () => new FullError("full") });

/** A task that stays running until `release()` is called. */
function pending<T = void>() {
  let release!: (value: T) => void;
  let fail!: (error: unknown) => void;
  const promise = new Promise<T>((resolve, reject) => {
    release = resolve;
    fail = reject;
  });
  return { promise, release, fail };
}

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("concurrency gate", () => {
  it("runs a task and returns its result", async () => {
    const gate = make(2, 4);
    await expect(gate.run(async () => 42)).resolves.toBe(42);
    expect(gate.active).toBe(0);
    expect(gate.waiting).toBe(0);
  });

  it("never runs more than the limit at once; the next one waits and then runs", async () => {
    const gate = make(2, 4);
    const t1 = pending();
    const t2 = pending();
    const t3 = pending();
    let started = 0;
    const run = (t: { promise: Promise<void> }) =>
      gate.run(async () => {
        started++;
        await t.promise;
      });

    const p1 = run(t1);
    const p2 = run(t2);
    const p3 = run(t3);
    await tick();
    expect(started).toBe(2);
    expect(gate.active).toBe(2);
    expect(gate.waiting).toBe(1);

    t1.release();
    await p1;
    await tick();
    expect(started).toBe(3); // the slot passed straight to the waiting task
    expect(gate.active).toBe(2);
    expect(gate.waiting).toBe(0);

    t2.release();
    t3.release();
    await Promise.all([p2, p3]);
    expect(gate.active).toBe(0);
  });

  it("serves the line first in, first out", async () => {
    const gate = make(1, 3);
    const first = pending();
    const order: number[] = [];
    const p0 = gate.run(() => first.promise);
    const others = [1, 2, 3].map((n) => gate.run(async () => void order.push(n)));
    await tick();
    expect(gate.waiting).toBe(3);
    first.release();
    await Promise.all([p0, ...others]);
    expect(order).toEqual([1, 2, 3]);
  });

  it("refuses with the given error once the slots and the line are both full, without disturbing the others", async () => {
    const gate = make(1, 1);
    const t1 = pending();
    const t2 = pending();
    const p1 = gate.run(() => t1.promise);
    const p2 = gate.run(() => t2.promise);
    await expect(gate.run(async () => "never")).rejects.toBeInstanceOf(FullError);
    expect(gate.active).toBe(1);
    expect(gate.waiting).toBe(1);
    t1.release();
    t2.release();
    await Promise.all([p1, p2]);
    expect(gate.active).toBe(0);
  });

  it("with no line allowed (maxQueue 0), the call after the slots are full is refused at once", async () => {
    const gate = make(1, 0);
    const t1 = pending();
    const p1 = gate.run(() => t1.promise);
    await expect(gate.run(async () => "never")).rejects.toBeInstanceOf(FullError);
    t1.release();
    await p1;
  });

  it("a failing task frees its slot, and its error reaches its own caller only", async () => {
    const gate = make(1, 1);
    const t1 = pending();
    const p1 = gate.run(() => t1.promise);
    const p2 = gate.run(async () => "second");
    t1.fail(new Error("boom"));
    await expect(p1).rejects.toThrow("boom");
    await expect(p2).resolves.toBe("second");
    expect(gate.active).toBe(0);
    await expect(gate.run(async () => "after")).resolves.toBe("after");
  });

  it("a task that throws synchronously inside its function also frees the slot", async () => {
    const gate = make(1, 0);
    await expect(
      gate.run(() => {
        throw new Error("sync");
      }),
    ).rejects.toThrow("sync");
    expect(gate.active).toBe(0);
  });

  it.each([
    [0, 1],
    [-1, 1],
    [1.5, 1],
    [1, -1],
    [1, 0.5],
    [Number.NaN, 1],
  ])("rejects invalid settings (limit %s, maxQueue %s)", (limit, maxQueue) => {
    expect(() => make(limit, maxQueue)).toThrow(RangeError);
  });
});
