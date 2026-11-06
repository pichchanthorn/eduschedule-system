import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import { classifyPersistenceError, RegistrationError } from "@/features/registration/errors";
import { withSectionLock } from "@/features/registration/locking";
import { cancelMyRegistration, registerForSection } from "@/features/registration/registrations";
import { prisma } from "@/server/db";
import { assertConnectedToTestDatabase } from "../support/db-name";
import {
  REGISTRATION_INSERT_WAITERS,
  SECTION_LOCK_WAITERS,
  sleep,
  waitUntilBlocked,
  withDeadline,
  withLockHolder,
  withOpenTransaction,
} from "../support/concurrency";
import {
  buildWorld,
  createCourse,
  createSection,
  createStudents,
  fixedClock,
  NOW,
  resetRegistrationData,
  type World,
} from "../support/registration-fixtures";

// Runs against the real _test database only.
//
// Strategy (see tests/support/concurrency.ts): a HOLDER transaction keeps the section row lock; the test
// starts the competing calls, waits with a deadline until PostgreSQL reports them blocked, then releases the
// holder. At most 6 calls are blocked at a time, because each one holds a pooled connection (pool of 10).
// Tests with more calls than that assert only invariants that every legal interleaving must satisfy.

const ctx = { clock: fixedClock(NOW) };
const WAITERS = 6;
let w: World;

beforeAll(async () => {
  await assertConnectedToTestDatabase(prisma);
});

beforeEach(async () => {
  await resetRegistrationData();
  w = await buildWorld();
});

function outcome(result: PromiseSettledResult<unknown>): string {
  if (result.status === "fulfilled") return "OK";
  const reason = result.reason as unknown;
  return reason instanceof RegistrationError ? reason.code : `THROWN:${reason instanceof Error ? reason.message : String(reason)}`;
}

function tally(results: readonly PromiseSettledResult<unknown>[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const result of results) out[outcome(result)] = (out[outcome(result)] ?? 0) + 1;
  return out;
}

/**
 * Holds the section lock, starts `count` calls, waits until all of them are blocked on the lock, checks that
 * none has finished, releases the holder, and returns how every call ended.
 */
async function runQueued(
  sectionId: string,
  count: number,
  makeCall: (index: number) => Promise<unknown>,
  inside: (tx: Prisma.TransactionClient) => Promise<void> = async () => {},
): Promise<PromiseSettledResult<unknown>[]> {
  let finished = false;
  // The promise is wrapped in an object on purpose: returning a promise from an async function would make the
  // body wait for it, and the calls cannot finish until the holder is released AFTER the body returns.
  const queued = await withLockHolder(sectionId, inside, async () => {
    const all = Promise.allSettled(Array.from({ length: count }, (_, index) => makeCall(index)));
    void all.then(() => {
      finished = true;
    });
    await waitUntilBlocked(count, SECTION_LOCK_WAITERS);
    expect(finished).toBe(false); // proof that they are really queued behind the lock
    return { all };
  });
  return withDeadline(queued.all, 15_000, "the queued calls finish after the holder releases the lock");
}

const activeCount = (sectionId: string) => prisma.registration.count({ where: { sectionId, status: "ACTIVE" } });

// --- capacity ------------------------------------------------------------------------------------------------------

describe("capacity under contention", () => {
  it("never lets more students in than there are seats, however the queued calls are ordered", async () => {
    const students = Array.from({ length: WAITERS }, (_, i) => `q${i}`);
    await createStudents(students);
    const section = await createSection({ courseId: w.c2, termId: w.t1, sectionCode: "CAP3", capacity: 3 });

    const results = await runQueued(section.id, WAITERS, (i) => registerForSection(students[i]!, { sectionId: section.id }, ctx));

    expect(tally(results)).toEqual({ OK: 3, SECTION_FULL: 3 });
    expect(await activeCount(section.id)).toBe(3);
  });

  it("stays within capacity under a burst larger than the connection pool (invariants only)", async () => {
    const students = Array.from({ length: 30 }, (_, i) => `b${i}`);
    await createStudents(students);

    for (let round = 0; round < 3; round++) {
      // A new course each round, so a student can register again without hitting the same-course rule.
      const course = await createCourse(`BURST-${round}`);
      const section = await createSection({ courseId: course.id, termId: w.t1, sectionCode: "A", capacity: 5 });
      const results = await withDeadline(
        Promise.allSettled(students.map((id) => registerForSection(id, { sectionId: section.id }, ctx))),
        25_000,
        `burst round ${round}`,
      );
      const counts = tally(results);
      expect(counts).toEqual({ OK: 5, SECTION_FULL: 25 });
      expect(await activeCount(section.id)).toBe(5);
    }
  });
});

// --- the same student ----------------------------------------------------------------------------------------------

describe("the same student in parallel", () => {
  it("registering twice in the same section: one succeeds, one is ALREADY_REGISTERED, one row", async () => {
    const results = await runQueued(w.secB, 2, () => registerForSection(w.s1, { sectionId: w.secB }, ctx));
    expect(tally(results)).toEqual({ OK: 1, ALREADY_REGISTERED: 1 });
    expect(await activeCount(w.secB)).toBe(1);
  });
});

// --- cross-section duplicate: the partial unique index decides --------------------------------------------------------
//
// Two registrations by one student for DIFFERENT sections of the same course and term take two different
// section locks, so the lock cannot serialize them. The unique index on (student, course, term) WHERE ACTIVE does.

describe("the same course and term in two different sections (the index, not the lock, decides)", () => {
  const whereIsTheStudent = () => prisma.registration.findMany({ where: { studentId: w.s1, status: "ACTIVE" }, select: { sectionId: true } });

  it("a rival registration that is still uncommitted makes the second insert wait, and then fail as SAME_COURSE_REGISTERED", async () => {
    const result = await withOpenTransaction(
      async (tx) => {
        // The "other request" has inserted its registration for secB but not committed yet.
        await tx.registration.create({
          data: { studentId: w.s1, sectionId: w.secB, courseId: w.c1, termId: w.t1, source: "STUDENT", registeredById: w.s1, registeredAt: NOW },
        });
      },
      async (controls) => {
        // Its checks cannot see the uncommitted row, so they pass; the INSERT then blocks on the unique index.
        const call = registerForSection(w.s1, { sectionId: w.secA }, ctx).then(
          () => "OK",
          (error: unknown) => (error instanceof RegistrationError ? error.code : `THROWN:${String(error)}`),
        );
        await waitUntilBlocked(1, REGISTRATION_INSERT_WAITERS);
        controls.release("commit"); // the rival commits: the waiting insert now violates the index
        return withDeadline(call, 10_000, "the blocked registration finishes after the rival commits");
      },
    );

    expect(result).toBe("SAME_COURSE_REGISTERED");
    expect(await whereIsTheStudent()).toEqual([{ sectionId: w.secB }]); // only the rival's row exists
  });

  it("if the rival rolls back instead, the waiting insert simply succeeds", async () => {
    const result = await withOpenTransaction(
      async (tx) => {
        await tx.registration.create({
          data: { studentId: w.s1, sectionId: w.secB, courseId: w.c1, termId: w.t1, source: "STUDENT", registeredById: w.s1, registeredAt: NOW },
        });
      },
      async (controls) => {
        const call = registerForSection(w.s1, { sectionId: w.secA }, ctx).then(
          () => "OK",
          (error: unknown) => (error instanceof RegistrationError ? error.code : `THROWN:${String(error)}`),
        );
        await waitUntilBlocked(1, REGISTRATION_INSERT_WAITERS);
        controls.release("rollback");
        return withDeadline(call, 10_000, "the blocked registration finishes after the rival rolls back");
      },
    );

    expect(result).toBe("OK");
    expect(await whereIsTheStudent()).toEqual([{ sectionId: w.secA }]);
  });

  it("two parallel registrations for the two sections: exactly one wins, whichever way they interleave", async () => {
    await createStudents(Array.from({ length: 10 }, (_, i) => `x${i}`));
    // Two large sections of one course, so capacity can never be the reason for a refusal in any round.
    const course = await createCourse("PAIR");
    const first = await createSection({ courseId: course.id, termId: w.t1, sectionCode: "A", capacity: 30 });
    const second = await createSection({ courseId: course.id, termId: w.t1, sectionCode: "B", capacity: 30 });
    for (let i = 0; i < 10; i++) {
      const student = `x${i}`;
      const results = await withDeadline(
        Promise.allSettled([
          registerForSection(student, { sectionId: first.id }, ctx),
          registerForSection(student, { sectionId: second.id }, ctx),
        ]),
        15_000,
        `parallel pair ${i}`,
      );
      // Both ways the loser is refused with the same code: found by the check, or by the database index.
      expect(tally(results)).toEqual({ OK: 1, SAME_COURSE_REGISTERED: 1 });
      expect(await prisma.registration.count({ where: { studentId: student, status: "ACTIVE" } })).toBe(1);
    }
  });
});

// --- the section changes while registrations wait ---------------------------------------------------------------

describe("the section changes while registrations are queued", () => {
  it("a section cancelled by the lock holder is seen by the queued registrations: SECTION_NOT_OPEN, no rows", async () => {
    const students = Array.from({ length: WAITERS }, (_, i) => `c${i}`);
    await createStudents(students);

    const results = await runQueued(
      w.secB,
      WAITERS,
      (i) => registerForSection(students[i]!, { sectionId: w.secB }, ctx),
      async (tx) => {
        await tx.section.update({ where: { id: w.secB }, data: { status: "CANCELLED" } });
      },
    );

    expect(tally(results)).toEqual({ SECTION_NOT_OPEN: WAITERS });
    expect(await prisma.registration.count({ where: { sectionId: w.secB } })).toBe(0);
  });

  it("a capacity lowered to the current enrollment by the lock holder is seen: SECTION_FULL", async () => {
    const students = Array.from({ length: 3 }, (_, i) => `d${i}`);
    await createStudents(students);
    await registerForSection(w.s1, { sectionId: w.secB }, ctx);
    await registerForSection(w.s2, { sectionId: w.secB }, ctx);

    const results = await runQueued(
      w.secB,
      3,
      (i) => registerForSection(students[i]!, { sectionId: w.secB }, ctx),
      async (tx) => {
        await tx.section.update({ where: { id: w.secB }, data: { capacity: 2 } }); // exactly the current two
      },
    );

    expect(tally(results)).toEqual({ SECTION_FULL: 3 });
    expect(await activeCount(w.secB)).toBe(2);
  });
});

// --- cancelling ---------------------------------------------------------------------------------------------------

describe("cancelling under contention", () => {
  it("two parallel cancels of the same registration: one succeeds, one is REGISTRATION_NOT_ACTIVE", async () => {
    const registered = await registerForSection(w.s1, { sectionId: w.secB }, ctx);
    const results = await runQueued(w.secB, 2, () => cancelMyRegistration(w.s1, registered.id, ctx));

    expect(tally(results)).toEqual({ OK: 1, REGISTRATION_NOT_ACTIVE: 1 });
    const row = await prisma.registration.findUniqueOrThrow({ where: { id: registered.id } });
    expect(row).toMatchObject({ status: "CANCELLED", cancelReason: "STUDENT", cancelledById: w.s1 });
  });

  it("the last seat: a cancel racing a registration never breaks capacity, in either order", async () => {
    for (let round = 0; round < 5; round++) {
      const course = await createCourse(`LAST-${round}`);
      const section = await createSection({ courseId: course.id, termId: w.t1, sectionCode: "A", capacity: 1 });
      const holder = `lh${round}`;
      const newcomer = `ln${round}`;
      await createStudents([holder, newcomer]);
      const registered = await registerForSection(holder, { sectionId: section.id }, ctx);

      const results = await withDeadline(
        Promise.allSettled([
          cancelMyRegistration(holder, registered.id, ctx),
          registerForSection(newcomer, { sectionId: section.id }, ctx),
        ]),
        15_000,
        `last seat round ${round}`,
      );

      const [cancelResult, registerResult] = results;
      expect(outcome(cancelResult!)).toBe("OK");
      expect(["OK", "SECTION_FULL"]).toContain(outcome(registerResult!)); // either order is legal
      const active = await activeCount(section.id);
      expect(active).toBeLessThanOrEqual(1); // capacity is never exceeded
      expect(active).toBe(outcome(registerResult!) === "OK" ? 1 : 0);
    }
  });
});

// --- timeouts and the real error shapes -----------------------------------------------------------------------------

describe("lock timeout", () => {
  it("returns BUSY, writes nothing, and leaves no stuck lock behind", async () => {
    const result = await withLockHolder(w.secB, async () => {}, async () => {
      const results = await Promise.allSettled([registerForSection(w.s1, { sectionId: w.secB }, { ...ctx, lockTimeoutMs: 300 })]);
      return tally(results);
    });
    expect(result).toEqual({ BUSY: 1 });
    expect(await prisma.registration.count()).toBe(0);

    // The holder has finished; the same call now goes through.
    expect(outcome((await Promise.allSettled([registerForSection(w.s1, { sectionId: w.secB }, ctx)]))[0]!)).toBe("OK");
  });

  it("pins the real error shapes: a raw statement is P2010, an ORM statement is P2039, both classified as LOCK_TIMEOUT", async () => {
    await withLockHolder(w.secB, async () => {}, async () => {
      const waiter = (work: (tx: Prisma.TransactionClient) => Promise<unknown>) =>
        prisma
          .$transaction(
            async (tx) => {
              await tx.$queryRaw`SELECT set_config('lock_timeout', ${"300ms"}, true)`;
              await work(tx);
            },
            { timeout: 10_000, maxWait: 10_000 },
          )
          .then(
            () => null,
            (error: unknown) => error,
          );

      const rawError = await waiter(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "section" WHERE "id" = ${w.secB} FOR UPDATE`;
      });
      expect(rawError).toBeInstanceOf(Prisma.PrismaClientKnownRequestError);
      expect((rawError as Prisma.PrismaClientKnownRequestError).code).toBe("P2010");
      expect(classifyPersistenceError(rawError)).toBe("LOCK_TIMEOUT");

      const ormError = await waiter(async (tx) => {
        await tx.section.update({ where: { id: w.secB }, data: { capacity: 77 } });
      });
      expect(ormError).toBeInstanceOf(Prisma.PrismaClientKnownRequestError);
      expect((ormError as Prisma.PrismaClientKnownRequestError).code).toBe("P2039");
      expect(classifyPersistenceError(ormError)).toBe("LOCK_TIMEOUT");
    });
  });
});

describe("transaction execution timeout", () => {
  it("is NOT reported as BUSY: it is rethrown as the raw expired-transaction error, and the lock is released", async () => {
    const error = await withSectionLock(w.secB, { transactionTimeoutMs: 200 }, async (tx) => {
      await sleep(800); // work that takes longer than the transaction is allowed to
      await tx.$queryRaw`SELECT 1`;
    }).then(
      () => null,
      (e: unknown) => e,
    );

    expect(error).not.toBeNull();
    expect(error).not.toBeInstanceOf(RegistrationError);
    expect(classifyPersistenceError(error)).toBe("TX_EXPIRED");
    expect((error as Prisma.PrismaClientKnownRequestError).code).toBe("P2028");

    // Nothing was left locked: a normal registration goes straight through.
    expect(outcome((await Promise.allSettled([registerForSection(w.s1, { sectionId: w.secB }, ctx)]))[0]!)).toBe("OK");
  });
});
