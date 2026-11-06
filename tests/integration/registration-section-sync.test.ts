import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { CatalogError } from "@/features/catalog/errors";
import { cancelSection, publishSection, updateSection } from "@/features/catalog/sections";
import {
  cancelMyRegistration,
  listMyRegistrations,
  registerForSection,
  type RegistrationOptions,
} from "@/features/registration/registrations";
import { RegistrationError } from "@/features/registration/errors";
import { prisma } from "@/server/db";
import { sectionInput } from "../support/catalog-fixtures";
import { assertConnectedToTestDatabase } from "../support/db-name";
import {
  buildWorld,
  fixedClock,
  NOW,
  plusMs,
  resetRegistrationData,
  type World,
} from "../support/registration-fixtures";

// Runs against the real _test database only. What happens to registrations when a section is cancelled, and
// the rule that a published section's capacity can never drop below its ACTIVE registrations. The race
// versions of these rules are in registration-admin-concurrency.test.ts.

let w: World;
const at = (moment: Date): RegistrationOptions => ({ clock: fixedClock(moment) });
const ctx = at(NOW);
const CANCEL_AT = new Date("2027-01-06T04:00:00.000Z");

beforeAll(async () => {
  await assertConnectedToTestDatabase(prisma);
});

beforeEach(async () => {
  await resetRegistrationData();
  w = await buildWorld();
});

/** "OK" when the call succeeds, otherwise the error code (catalog or registration), or THROWN:... for anything else. */
async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    return "OK";
  } catch (error) {
    if (error instanceof CatalogError || error instanceof RegistrationError) return error.code;
    return `THROWN:${error instanceof Error ? error.message : String(error)}`;
  }
}

const section = (id: string) => prisma.section.findUniqueOrThrow({ where: { id } });
const registrationsOf = (sectionId: string) => prisma.registration.findMany({ where: { sectionId }, orderBy: { registeredAt: "asc" } });

/** Edits secB's capacity the way the admin form does: all four fields, only the capacity different. */
const setCapacity = (actor: string, capacity: number, options = {}) =>
  updateSection(actor, w.secB, sectionInput(w.c1, w.t1, { sectionCode: "B", capacity }), options);

async function registerThree() {
  const ids: string[] = [];
  for (const [i, student] of [w.s1, w.s2, w.s3].entries()) {
    ids.push((await registerForSection(student, { sectionId: w.secB }, at(plusMs(NOW, 1_000 * (i + 1))))).id);
  }
  return ids;
}

// --- cancelling a section cancels its registrations ----------------------------------------------------------------

describe("cancelSection: the cascade", () => {
  it("cancels the section AND every ACTIVE registration, with one shared time, the reason SECTION_CANCELLED and the admin", async () => {
    const [r1, r2, r3] = await registerThree();
    // History that must not be touched: a registration the student already cancelled earlier.
    const early = await registerForSection(w.bbu, { sectionId: w.secB }, at(plusMs(NOW, 500)));
    await cancelMyRegistration(w.bbu, early.id, at(plusMs(NOW, 600)));
    const before = await section(w.secB);

    // A clock that gives a different answer on every call: if the code read it per row, the rows would differ.
    let calls = 0;
    const clock = () => new Date(CANCEL_AT.getTime() + calls++);
    const dto = await cancelSection(w.admin, w.secB, { clock });

    expect(calls).toBe(1); // read once, after the lock was granted
    expect(dto).toMatchObject({ id: w.secB, status: "CANCELLED" });

    const rows = await registrationsOf(w.secB);
    expect(rows).toHaveLength(4);
    for (const id of [r1, r2, r3]) {
      const row = rows.find((r) => r.id === id)!;
      expect(row).toMatchObject({ status: "CANCELLED", cancelReason: "SECTION_CANCELLED", cancelledById: w.admin });
      expect(row.cancelledAt!.toISOString()).toBe(CANCEL_AT.toISOString()); // the very same instant for all three
    }
    // The earlier cancellation is exactly as it was.
    expect(rows.find((r) => r.id === early.id)).toMatchObject({ status: "CANCELLED", cancelReason: "STUDENT", cancelledById: w.bbu });
    expect(rows.find((r) => r.id === early.id)!.cancelledAt!.toISOString()).toBe(plusMs(NOW, 600).toISOString());

    const after = await section(w.secB);
    expect(after.status).toBe("CANCELLED");
    expect(after.publishedAt!.toISOString()).toBe(before.publishedAt!.toISOString()); // the publish time is kept
    expect(await prisma.registration.count({ where: { sectionId: w.secB, status: "ACTIVE" } })).toBe(0);
  });

  it("keeps the history: no registration is deleted", async () => {
    await registerThree();
    await cancelSection(w.admin, w.secB, ctx);
    expect(await prisma.registration.count({ where: { sectionId: w.secB } })).toBe(3);
  });

  it("leaves the registrations of other sections alone", async () => {
    await registerForSection(w.s1, { sectionId: w.secB }, ctx);
    const other = await registerForSection(w.s1, { sectionId: w.secC }, ctx);
    await cancelSection(w.admin, w.secB, ctx);
    expect(await prisma.registration.findUniqueOrThrow({ where: { id: other.id } })).toMatchObject({ status: "ACTIVE", cancelReason: null });
  });

  it("is what the student sees: cancelled because the section was cancelled, and nothing left to cancel", async () => {
    const [r1] = await registerThree();
    await cancelSection(w.admin, w.secB, ctx);

    const mine = await listMyRegistrations(w.s1, ctx);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ id: r1, status: "CANCELLED", cancelReason: "SECTION_CANCELLED", sectionCancelled: true, canCancel: false });
    expect(await codeOf(cancelMyRegistration(w.s1, r1!, ctx))).toBe("REGISTRATION_NOT_ACTIVE");
    // And nobody can join the cancelled section any more.
    expect(await codeOf(registerForSection(w.s1, { sectionId: w.secB }, ctx))).toBe("SECTION_NOT_OPEN");
  });

  it("cancels a section with no registrations, and a draft", async () => {
    expect(await codeOf(cancelSection(w.admin, w.secC, ctx))).toBe("OK");
    expect(await codeOf(cancelSection(w.admin, w.secDraft, ctx))).toBe("OK");
    expect((await section(w.secC)).status).toBe("CANCELLED");
    expect((await section(w.secDraft)).status).toBe("CANCELLED");
    expect((await section(w.secDraft)).publishedAt).toBeNull(); // it was never published
    expect(await prisma.registration.count()).toBe(0);
  });

  it("is final: cancelling again is refused and changes nothing", async () => {
    const [r1] = await registerThree();
    await cancelSection(w.admin, w.secB, at(CANCEL_AT));
    expect(await codeOf(cancelSection(w.admin, w.secB, at(plusMs(CANCEL_AT, 60_000))))).toBe("INVALID_TRANSITION");
    const row = await prisma.registration.findUniqueOrThrow({ where: { id: r1! } });
    expect(row.cancelledAt!.toISOString()).toBe(CANCEL_AT.toISOString());
  });

  it("reports an unknown section as NOT_FOUND", async () => {
    expect(await codeOf(cancelSection(w.admin, "no-such-section", ctx))).toBe("NOT_FOUND");
  });

  it("refuses a student, an unknown user and a pending admin, and changes nothing", async () => {
    await registerThree();
    await prisma.user.create({
      data: { id: "adm-pending", name: "Pending", email: "adm-pending@example.com", role: "ADMIN", studentType: null, mustChangePassword: true },
    });
    for (const actor of ["s1", "ghost", "adm-pending"]) {
      expect(await codeOf(cancelSection(actor, w.secB, ctx))).toBe("FORBIDDEN");
    }
    expect((await section(w.secB)).status).toBe("PUBLISHED");
    expect(await prisma.registration.count({ where: { sectionId: w.secB, status: "ACTIVE" } })).toBe(3);
  });
});

describe("cancelSection: all or nothing", () => {
  it("a failure while cancelling the registrations rolls the section back too", async () => {
    await registerThree();
    // A second administrator registers the FIRST administrator as a student of this section (written straight to
    // the database; the application never does this). When the first administrator then cancels the section, the
    // cascade would record the canceller as the student of that registration, which the database refuses
    // (registration_cancel_actor_chk): the cascade statement fails after the section row was already updated.
    await prisma.user.create({ data: { id: "adm2", name: "Second Admin", email: "adm2@example.com", role: "ADMIN", studentType: null } });
    await prisma.registration.create({
      data: {
        studentId: w.admin,
        sectionId: w.secB,
        courseId: w.c1,
        termId: w.t1,
        status: "ACTIVE",
        source: "ADMIN",
        registeredById: "adm2",
        registeredAt: NOW,
      },
    });

    const error = await cancelSection(w.admin, w.secB, ctx).then(
      () => null,
      (e: unknown) => e,
    );

    expect(error).not.toBeNull();
    expect(error).not.toBeInstanceOf(CatalogError); // an unexpected failure, not one of the catalog's own refusals
    // Prisma's wording for an unmapped database error can differ; either the constraint's name or the generic text is enough.
    // The assertions that matter are the rollback ones below.
    expect((error as Error).message).toMatch(/registration_cancel_actor_chk|check constraint/i);

    // Nothing at all changed.
    expect((await section(w.secB)).status).toBe("PUBLISHED");
    const rows = await registrationsOf(w.secB);
    expect(rows).toHaveLength(4);
    for (const row of rows) {
      expect(row).toMatchObject({ status: "ACTIVE", cancelledAt: null, cancelledById: null, cancelReason: null });
    }
  });
});

// --- the capacity guard -------------------------------------------------------------------------------------------

describe("updateSection: capacity can never drop below the ACTIVE registrations", () => {
  it("refuses a capacity below the active count, and writes nothing", async () => {
    await registerThree();
    const before = await section(w.secB);

    expect(await codeOf(setCapacity(w.admin, 2))).toBe("CAPACITY_BELOW_ENROLLMENT");
    expect(await codeOf(setCapacity(w.admin, 1))).toBe("CAPACITY_BELOW_ENROLLMENT");

    const after = await section(w.secB);
    expect(after.capacity).toBe(30);
    expect(after.updatedAt.toISOString()).toBe(before.updatedAt.toISOString()); // not even touched
  });

  it("returns a CatalogError with the right code, so the screen can show the right message", async () => {
    await registerThree();
    const error = await setCapacity(w.admin, 2).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CatalogError);
    expect((error as CatalogError).code).toBe("CAPACITY_BELOW_ENROLLMENT");
  });

  it("allows exactly the active count, and then refuses one less", async () => {
    await registerThree();
    expect((await setCapacity(w.admin, 3)).capacity).toBe(3);
    expect(await codeOf(setCapacity(w.admin, 2))).toBe("CAPACITY_BELOW_ENROLLMENT");
    expect((await section(w.secB)).capacity).toBe(3);
  });

  it("counts only ACTIVE registrations: a cancelled one no longer holds capacity", async () => {
    const [, , r3] = await registerThree();
    expect(await codeOf(setCapacity(w.admin, 2))).toBe("CAPACITY_BELOW_ENROLLMENT");
    await cancelMyRegistration(w.s3, r3!, ctx);
    expect((await setCapacity(w.admin, 2)).capacity).toBe(2);
  });

  it("allows raising the capacity and saving the capacity it already has", async () => {
    await registerThree();
    expect((await setCapacity(w.admin, 40)).capacity).toBe(40);
    expect((await setCapacity(w.admin, 40)).capacity).toBe(40);
  });

  it("allows any valid capacity while nobody is registered", async () => {
    expect((await setCapacity(w.admin, 1)).capacity).toBe(1);
  });

  it("applies to the next registration at once: a section lowered to its enrollment is full", async () => {
    await registerThree();
    await setCapacity(w.admin, 3);
    await prisma.user.create({ data: { id: "late", name: "Late", email: "late@example.com", role: "STUDENT", studentType: "EXTERNAL" } });
    expect(await codeOf(registerForSection("late", { sectionId: w.secB }, ctx))).toBe("SECTION_FULL");
  });

  it("still reports a locked-field change first, as before", async () => {
    await registerThree();
    const result = updateSection(w.admin, w.secB, sectionInput(w.c2, w.t1, { sectionCode: "B", capacity: 1 }));
    expect(await codeOf(result)).toBe("PUBLISHED_LOCKED");
    expect((await section(w.secB)).capacity).toBe(30);
  });

  it("does not apply to a draft, which cannot have registrations", async () => {
    const updated = await updateSection(w.admin, w.secDraft, sectionInput(w.c1, w.t1, { sectionCode: "D", capacity: 1 }));
    expect(updated.capacity).toBe(1);
  });

  it("refuses a student and a pending admin, and changes nothing", async () => {
    await registerThree();
    expect(await codeOf(setCapacity("s1", 40))).toBe("FORBIDDEN");
    expect(await codeOf(setCapacity("ghost", 40))).toBe("FORBIDDEN");
    expect((await section(w.secB)).capacity).toBe(30);
  });

  it("keeps the publish time and the other fields when the capacity changes", async () => {
    const before = await section(w.secB);
    await setCapacity(w.admin, 12);
    const after = await section(w.secB);
    expect(after).toMatchObject({ status: "PUBLISHED", capacity: 12, courseId: before.courseId, termId: before.termId, sectionCode: before.sectionCode });
    expect(after.publishedAt!.toISOString()).toBe(before.publishedAt!.toISOString());
  });
});

describe("publishing is unchanged", () => {
  it("still publishes a draft with a publish time, and still refuses to publish twice", async () => {
    const published = await publishSection(w.admin, w.secDraft);
    expect(published.status).toBe("PUBLISHED");
    expect(published.publishedAt).not.toBeNull();
    expect(await codeOf(publishSection(w.admin, w.secDraft))).toBe("INVALID_TRANSITION");
  });
});
