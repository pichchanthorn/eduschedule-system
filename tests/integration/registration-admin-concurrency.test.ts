import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import { CatalogError } from "@/features/catalog/errors";
import { cancelSection, updateSection } from "@/features/catalog/sections";
import { adminCancelRegistration, adminRegisterStudent } from "@/features/registration/admin";
import { RegistrationError } from "@/features/registration/errors";
import { cancelMyRegistration, registerForSection } from "@/features/registration/registrations";
import { prisma } from "@/server/db";
import { sectionInput } from "../support/catalog-fixtures";
import { SECTION_LOCK_WAITERS, waitUntilBlocked, withDeadline, withLockHolder } from "../support/concurrency";
import { assertConnectedToTestDatabase } from "../support/db-name";
import {
  buildWorld,
  createCourse,
  createSection,
  createStudents,
  fixedClock,
  insertActiveRegistration,
  NOW,
  resetRegistrationData,
  type World,
} from "../support/registration-fixtures";

// Runs against the real _test database only.
//
// The same strategy as registration-concurrency.test.ts: a HOLDER transaction keeps the section row lock, the test
// starts the competing calls, waits (with a deadline) until PostgreSQL reports them blocked, and then releases the
// holder. At most 6 calls are blocked at a time, because each one holds a pooled connection (pool of 10). Larger
// workloads assert only invariants that every legal interleaving must satisfy.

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
  if (reason instanceof RegistrationError || reason instanceof CatalogError) return reason.code;
  return `THROWN:${reason instanceof Error ? reason.message : String(reason)}`;
}

function tally(results: readonly PromiseSettledResult<unknown>[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const result of results) out[outcome(result)] = (out[outcome(result)] ?? 0) + 1;
  return out;
}

/** Holds the section lock, starts `count` calls, waits until all are blocked on it, releases, and returns how each ended. */
async function runQueued(
  sectionId: string,
  count: number,
  makeCall: (index: number) => Promise<unknown>,
  inside: (tx: Prisma.TransactionClient) => Promise<void> = async () => {},
): Promise<PromiseSettledResult<unknown>[]> {
  let finished = false;
  // Wrapped in an object on purpose: returning a promise from an async function would make the body wait for it,
  // and the calls cannot finish until the holder is released AFTER the body returns.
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

// --- the section is cancelled -----------------------------------------------------------------------------------------

describe("registering while the section is cancelled", () => {
  it("administrator registrations queued behind a holder that cancels the section: SECTION_NOT_OPEN, no rows", async () => {
    const students = Array.from({ length: WAITERS }, (_, i) => `a${i}`);
    await createStudents(students);

    const results = await runQueued(
      w.secB,
      WAITERS,
      (i) => adminRegisterStudent(w.admin, { studentId: students[i]!, sectionId: w.secB }, ctx),
      async (tx) => {
        await tx.section.update({ where: { id: w.secB }, data: { status: "CANCELLED" } });
      },
    );

    expect(tally(results)).toEqual({ SECTION_NOT_OPEN: WAITERS });
    expect(await prisma.registration.count({ where: { sectionId: w.secB } })).toBe(0);
  });

  it("a section cancellation racing student and administrator registrations: a cancelled section never keeps an ACTIVE registration", async () => {
    for (let round = 0; round < 3; round++) {
      const course = await createCourse(`MIX-${round}`);
      const section = await createSection({ courseId: course.id, termId: w.t1, sectionCode: "A", capacity: 30 });
      const students = Array.from({ length: 4 }, (_, k) => `m${round}-${k}`);
      await createStudents(students);

      const calls = [
        () => cancelSection(w.admin, section.id, ctx),
        () => registerForSection(students[0]!, { sectionId: section.id }, ctx),
        () => adminRegisterStudent(w.admin, { studentId: students[1]!, sectionId: section.id }, ctx),
        () => registerForSection(students[2]!, { sectionId: section.id }, ctx),
        () => adminRegisterStudent(w.admin, { studentId: students[3]!, sectionId: section.id }, ctx),
      ];
      const results = await runQueued(section.id, calls.length, (i) => calls[i]!());

      // The cancellation always works; each registration either got in before it (and was cancelled by it) or was refused.
      expect(outcome(results[0]!)).toBe("OK");
      for (const registration of results.slice(1)) expect(["OK", "SECTION_NOT_OPEN"]).toContain(outcome(registration));

      expect((await prisma.section.findUniqueOrThrow({ where: { id: section.id } })).status).toBe("CANCELLED");
      expect(await activeCount(section.id)).toBe(0); // the invariant
      const rows = await prisma.registration.findMany({ where: { sectionId: section.id } });
      expect(rows).toHaveLength(results.slice(1).filter((r) => outcome(r) === "OK").length);
      for (const row of rows) {
        expect(row).toMatchObject({ status: "CANCELLED", cancelReason: "SECTION_CANCELLED", cancelledById: w.admin });
      }
    }
  });
});

// --- capacity against registering --------------------------------------------------------------------------------------

describe("lowering the capacity while someone registers", () => {
  it("one legal outcome or the other, and capacity is never below the active registrations", async () => {
    for (let round = 0; round < 3; round++) {
      const course = await createCourse(`CAP-${round}`);
      const section = await createSection({ courseId: course.id, termId: w.t1, sectionCode: "A", capacity: 5 });
      const enrolled = Array.from({ length: 4 }, (_, k) => `e${round}-${k}`);
      const newcomer = `n${round}`;
      await createStudents([...enrolled, newcomer]);
      for (const studentId of enrolled) {
        await insertActiveRegistration({ studentId, sectionId: section.id, courseId: course.id, termId: w.t1 });
      }

      // Four are active. Lowering the capacity to 4 and the fifth registration compete for the last seat.
      const results = await runQueued(section.id, 2, (i) =>
        i === 0
          ? updateSection(w.admin, section.id, sectionInput(course.id, w.t1, { sectionCode: "A", capacity: 4 }))
          : registerForSection(newcomer, { sectionId: section.id }, ctx),
      );

      const pair = [outcome(results[0]!), outcome(results[1]!)];
      const row = await prisma.section.findUniqueOrThrow({ where: { id: section.id } });
      const active = await activeCount(section.id);
      if (pair[0] === "OK") {
        // The capacity was lowered first, so the registration found the section full.
        expect(pair).toEqual(["OK", "SECTION_FULL"]);
        expect({ capacity: row.capacity, active }).toEqual({ capacity: 4, active: 4 });
      } else {
        // The registration came first, so lowering below the new enrollment was refused.
        expect(pair).toEqual(["CAPACITY_BELOW_ENROLLMENT", "OK"]);
        expect({ capacity: row.capacity, active }).toEqual({ capacity: 5, active: 5 });
      }
      expect(row.capacity).toBeGreaterThanOrEqual(active); // the invariant, either way
    }
  });
});

// --- two people act on the same thing ---------------------------------------------------------------------------------

describe("an administrator and a student acting on the same registration", () => {
  it("cancelling it at the same time: one succeeds, the other is REGISTRATION_NOT_ACTIVE, and the record is coherent", async () => {
    const registered = await registerForSection(w.s1, { sectionId: w.secB }, ctx);
    const results = await runQueued(w.secB, 2, (i) =>
      i === 0 ? adminCancelRegistration(w.admin, registered.id, ctx) : cancelMyRegistration(w.s1, registered.id, ctx),
    );

    expect(tally(results)).toEqual({ OK: 1, REGISTRATION_NOT_ACTIVE: 1 });
    const row = await prisma.registration.findUniqueOrThrow({ where: { id: registered.id } });
    if (outcome(results[0]!) === "OK") expect(row).toMatchObject({ status: "CANCELLED", cancelReason: "ADMIN", cancelledById: w.admin });
    else expect(row).toMatchObject({ status: "CANCELLED", cancelReason: "STUDENT", cancelledById: w.s1 });
  });

  it("registering the same student in the same section at the same time: one succeeds, the other is ALREADY_REGISTERED", async () => {
    await createStudents(["same"]);
    const results = await runQueued(w.secB, 2, (i) =>
      i === 0
        ? adminRegisterStudent(w.admin, { studentId: "same", sectionId: w.secB }, ctx)
        : registerForSection("same", { sectionId: w.secB }, ctx),
    );

    expect(tally(results)).toEqual({ OK: 1, ALREADY_REGISTERED: 1 });
    const rows = await prisma.registration.findMany({ where: { studentId: "same" } });
    expect(rows).toHaveLength(1);
    // The record says who made it, and says it consistently.
    if (outcome(results[0]!) === "OK") expect(rows[0]).toMatchObject({ source: "ADMIN", registeredById: w.admin });
    else expect(rows[0]).toMatchObject({ source: "STUDENT", registeredById: "same" });
  });

  it("registering the same student in two sections of one course and term, one by each: exactly one wins, whichever way they interleave", async () => {
    const course = await createCourse("PAIR");
    const first = await createSection({ courseId: course.id, termId: w.t1, sectionCode: "A", capacity: 30 });
    const second = await createSection({ courseId: course.id, termId: w.t1, sectionCode: "B", capacity: 30 });
    const students = Array.from({ length: 10 }, (_, i) => `x${i}`);
    await createStudents(students);

    for (const [i, student] of students.entries()) {
      // Different sections take different locks, so the unique index (not the lock) decides who wins.
      const byAdmin = () => adminRegisterStudent(w.admin, { studentId: student, sectionId: first.id }, ctx);
      const byStudent = () => registerForSection(student, { sectionId: second.id }, ctx);
      const results = await withDeadline(
        Promise.allSettled(i % 2 === 0 ? [byAdmin(), byStudent()] : [byStudent(), byAdmin()]),
        15_000,
        `parallel pair ${i}`,
      );
      expect(tally(results)).toEqual({ OK: 1, SAME_COURSE_REGISTERED: 1 });
      expect(await prisma.registration.count({ where: { studentId: student, status: "ACTIVE" } })).toBe(1);
    }
  });
});

// --- timeouts through the catalog --------------------------------------------------------------------------------------

describe("lock timeout", () => {
  it("a capacity edit, a section cancellation and an administrator registration give BUSY and write nothing, and the lock is not left stuck", async () => {
    const registered = await registerForSection(w.s1, { sectionId: w.secB }, ctx);
    await createStudents(["late"]);

    const results = await withLockHolder(w.secB, async () => {}, async () =>
      Promise.allSettled([
        updateSection(w.admin, w.secB, sectionInput(w.c1, w.t1, { sectionCode: "B", capacity: 10 }), { lockTimeoutMs: 300 }),
        cancelSection(w.admin, w.secB, { lockTimeoutMs: 300, clock: fixedClock(NOW) }),
        adminRegisterStudent(w.admin, { studentId: "late", sectionId: w.secB }, { ...ctx, lockTimeoutMs: 300 }),
      ]),
    );

    expect(results.map(outcome)).toEqual(["BUSY", "BUSY", "BUSY"]);
    expect(results[0]).toMatchObject({ status: "rejected", reason: expect.any(CatalogError) }); // the catalog speaks in catalog errors
    expect(results[2]).toMatchObject({ status: "rejected", reason: expect.any(RegistrationError) });

    const row = await prisma.section.findUniqueOrThrow({ where: { id: w.secB } });
    expect(row).toMatchObject({ status: "PUBLISHED", capacity: 30 });
    expect(await prisma.registration.findUniqueOrThrow({ where: { id: registered.id } })).toMatchObject({ status: "ACTIVE" });
    expect(await prisma.registration.count({ where: { studentId: "late" } })).toBe(0);

    // The holder has finished: the same calls now go through.
    expect(outcome((await Promise.allSettled([cancelSection(w.admin, w.secB, ctx)]))[0]!)).toBe("OK");
  });
});

// --- everything at once ------------------------------------------------------------------------------------------------

describe("a mixed workload", () => {
  it("finishes without deadlock and keeps every invariant, across several sections", async () => {
    const students = Array.from({ length: 12 }, (_, i) => `w${i}`);
    await createStudents(students);

    const infos = [] as { courseId: string; sectionId: string; preId: string }[];
    for (let k = 0; k < 3; k++) {
      const course = await createCourse(`MIXED-${k}`);
      const section = await createSection({ courseId: course.id, termId: w.t1, sectionCode: "A", capacity: 4 });
      const pre = await insertActiveRegistration({ studentId: students[0]!, sectionId: section.id, courseId: course.id, termId: w.t1 });
      infos.push({ courseId: course.id, sectionId: section.id, preId: pre.id });
    }

    const calls: Promise<unknown>[] = [];
    for (const [k, info] of infos.entries()) {
      for (let i = 2; i < 12; i++) {
        const student = students[i]!;
        calls.push(
          i % 2 === 0
            ? registerForSection(student, { sectionId: info.sectionId }, ctx)
            : adminRegisterStudent(w.admin, { studentId: student, sectionId: info.sectionId }, ctx),
        );
      }
      calls.push(adminCancelRegistration(w.admin, info.preId, ctx));
      if (k === 1) calls.push(updateSection(w.admin, info.sectionId, sectionInput(info.courseId, w.t1, { sectionCode: "A", capacity: 2 })));
      if (k === 2) calls.push(cancelSection(w.admin, info.sectionId, ctx));
    }

    // 35 calls through a pool of 10 connections: they queue, and every one of them must finish.
    const results = await withDeadline(Promise.allSettled(calls), 30_000, "the mixed workload finishes (no deadlock)");

    // REGISTRATION_NOT_ACTIVE: the section cancellation can cancel a registration before the administrator's own cancel of it.
    const legal = new Set(["OK", "SECTION_FULL", "SECTION_NOT_OPEN", "CAPACITY_BELOW_ENROLLMENT", "REGISTRATION_NOT_ACTIVE"]);
    for (const result of results) expect(legal, `unexpected outcome ${outcome(result)}`).toContain(outcome(result));

    for (const [k, info] of infos.entries()) {
      const row = await prisma.section.findUniqueOrThrow({ where: { id: info.sectionId } });
      const active = await activeCount(info.sectionId);
      expect(active, `section ${k}: active registrations never exceed capacity`).toBeLessThanOrEqual(row.capacity);
      if (k === 2) {
        expect(row.status).toBe("CANCELLED");
        expect(active).toBe(0); // a cancelled section keeps no ACTIVE registration
      }
    }
  });
});
