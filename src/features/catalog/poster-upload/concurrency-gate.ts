import "server-only";

/**
 * Lets at most `limit` tasks run at once. Extra callers wait in line, up to `maxQueue` of them; one more than
 * that is refused straight away (with the error `onFull` makes) instead of piling up, so a burst of uploads can
 * never hold an unlimited number of images in memory.
 *
 * Slots are handed over directly: when a task ends and someone is waiting, the slot passes to the first in line
 * (first in, first out) without ever becoming free in between. A task that fails still frees its slot.
 */
export interface ConcurrencyGate {
  run<T>(task: () => Promise<T>): Promise<T>;
  /** Tasks running right now. */
  readonly active: number;
  /** Tasks waiting for a slot. */
  readonly waiting: number;
}

export interface ConcurrencyGateOptions {
  /** How many tasks may run at once (a whole number, at least 1). */
  limit: number;
  /** How many more may wait (a whole number, 0 or more). */
  maxQueue: number;
  /** The error thrown when both the slots and the line are full. */
  onFull: () => Error;
}

export function createConcurrencyGate({ limit, maxQueue, onFull }: ConcurrencyGateOptions): ConcurrencyGate {
  if (!Number.isInteger(limit) || limit < 1) throw new RangeError("limit must be a whole number of at least 1");
  if (!Number.isInteger(maxQueue) || maxQueue < 0) throw new RangeError("maxQueue must be a whole number, 0 or more");

  let active = 0;
  const queue: Array<() => void> = [];

  return {
    async run<T>(task: () => Promise<T>): Promise<T> {
      if (active < limit) {
        active++;
      } else {
        if (queue.length >= maxQueue) throw onFull();
        // Resolved by the task that finishes ahead of us, which hands its slot over (active stays as it is).
        await new Promise<void>((resolve) => queue.push(resolve));
      }
      try {
        return await task();
      } finally {
        const next = queue.shift();
        if (next) next();
        else active--;
      }
    },
    get active() {
      return active;
    },
    get waiting() {
      return queue.length;
    },
  };
}
