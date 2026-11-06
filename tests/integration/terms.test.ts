import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { utcToCambodiaLocal } from "@/domain/timezone";
import { CatalogError, type CatalogErrorCode } from "@/features/catalog/errors";
import { createTerm, findTerm, listTerms, updateTerm } from "@/features/catalog/terms";
import { prisma } from "@/server/db";
import { createAdminUser, createExternalStudent, resetCatalogTables, validTerm } from "../support/catalog-fixtures";
import { assertConnectedToTestDatabase } from "../support/db-name";

// Real PostgreSQL, real Prisma. These call the data functions directly, which is where the
// authorization, validation, time conversion and persistence rules live (the server actions are thin
// wrappers and are covered in term-actions.test.ts).

beforeAll(async () => {
  await assertConnectedToTestDatabase(prisma);
});

beforeEach(async () => {
  await resetCatalogTables();
});

async function catalogErrorOf(work: Promise<unknown>): Promise<CatalogError> {
  try {
    await work;
  } catch (error) {
    if (error instanceof CatalogError) return error;
    throw error;
  }
  throw new Error("Expected a CatalogError, but the call succeeded");
}

async function expectCode(work: Promise<unknown>, code: CatalogErrorCode) {
  expect((await catalogErrorOf(work)).code).toBe(code);
}

const termCount = () => prisma.term.count();

/** The columns exactly as PostgreSQL holds them, as text, so no driver or time-zone conversion can hide a problem. */
async function rawRows() {
  return prisma.$queryRawUnsafe<{ code: string; start_date: string; end_date: string; opens: string; closes: string }[]>(
    `SELECT code, start_date::text AS start_date, end_date::text AS end_date,
            registration_opens_at::text AS opens, registration_closes_at::text AS closes
       FROM term ORDER BY code`,
  );
}

describe("createTerm", () => {
  it("creates a term for an admin and returns only the safe fields", async () => {
    const admin = await createAdminUser();
    const created = await createTerm(admin.id, { ...validTerm, nameKm: "ឆមាសទី ១" });

    expect(created).toMatchObject({
      code: "2027-T1",
      nameEn: "Term 1, 2027",
      nameKm: "ឆមាសទី ១",
      startDate: "2027-01-10",
      endDate: "2027-05-30",
    });
    expect(created.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(Object.keys(created).sort()).toEqual([
      "code",
      "endDate",
      "id",
      "nameEn",
      "nameKm",
      "registrationClosesAt",
      "registrationOpensAt",
      "startDate",
    ]);
    expect(await termCount()).toBe(1);
  });

  it("stores registration times in UTC: 08:00 and 17:00 in Phnom Penh are 01:00 and 10:00 UTC", async () => {
    const admin = await createAdminUser();
    const created = await createTerm(admin.id, validTerm);

    expect(await rawRows()).toEqual([
      { code: "2027-T1", start_date: "2027-01-10", end_date: "2027-05-30", opens: "2026-12-01 01:00:00", closes: "2027-01-20 10:00:00" },
    ]);
    // The same instants come back out as ISO text.
    expect(created.registrationOpensAt).toBe("2026-12-01T01:00:00.000Z");
    expect(created.registrationClosesAt).toBe("2027-01-20T10:00:00.000Z");
  });

  it("moves a Cambodian early-morning time onto the previous UTC day", async () => {
    const admin = await createAdminUser();
    await createTerm(admin.id, { ...validTerm, registrationOpensAt: "2026-12-01T00:30", registrationClosesAt: "2026-12-01T06:59" });
    const [row] = await rawRows();
    expect(row).toMatchObject({ opens: "2026-11-30 17:30:00", closes: "2026-11-30 23:59:00" });
  });

  it("stores the term days exactly as typed, with no shift to another day", async () => {
    const admin = await createAdminUser();
    // Days at both ends of the year, where any time-zone shift would be easiest to see.
    await createTerm(admin.id, { ...validTerm, code: "A", startDate: "2027-01-01", endDate: "2027-12-31" });
    await createTerm(admin.id, { ...validTerm, code: "B", startDate: "2028-02-29", endDate: "2028-03-01" });
    const rows = await rawRows();
    expect(rows.map((row) => [row.code, row.start_date, row.end_date])).toEqual([
      ["A", "2027-01-01", "2027-12-31"],
      ["B", "2028-02-29", "2028-03-01"],
    ]);
  });

  it("stores trimmed text and NULL (not an empty string) for a blank Khmer name", async () => {
    const admin = await createAdminUser();
    await createTerm(admin.id, { ...validTerm, code: "  2027-T1 ", nameEn: " Name ", nameKm: "   " });
    const rows = await prisma.$queryRawUnsafe<{ code: string; name_en: string; name_km: string | null }[]>(
      `SELECT code, name_en, name_km FROM term`,
    );
    expect(rows).toEqual([{ code: "2027-T1", name_en: "Name", name_km: null }]);
  });

  it("generates the id itself and ignores any id or timestamp the caller sends", async () => {
    const admin = await createAdminUser();
    const created = await createTerm(admin.id, { ...validTerm, id: "attacker-chosen", createdAt: new Date(0) });
    expect(created.id).not.toBe("attacker-chosen");
    expect(await prisma.term.findUnique({ where: { id: "attacker-chosen" } })).toBeNull();
  });

  it("allows registration to close before the term starts, and also to run after it ends", async () => {
    const admin = await createAdminUser();
    await createTerm(admin.id, validTerm); // closes 20 Jan, term starts 10 Jan: overlaps the start
    await createTerm(admin.id, { ...validTerm, code: "EARLY", registrationOpensAt: "2026-09-01T08:00", registrationClosesAt: "2026-09-30T17:00" });
    await createTerm(admin.id, { ...validTerm, code: "LATE", registrationOpensAt: "2027-08-01T08:00", registrationClosesAt: "2027-08-15T17:00" });
    expect(await termCount()).toBe(3);
  });

  it("allows terms whose dates overlap", async () => {
    const admin = await createAdminUser();
    await createTerm(admin.id, { ...validTerm, code: "T1", startDate: "2027-01-10", endDate: "2027-05-30" });
    await createTerm(admin.id, { ...validTerm, code: "T2", startDate: "2027-03-01", endDate: "2027-08-31" });
    await createTerm(admin.id, { ...validTerm, code: "T3", startDate: "2027-01-10", endDate: "2027-05-30" }); // identical dates
    expect(await termCount()).toBe(3);
  });

  it("refuses a student and writes nothing", async () => {
    const student = await createExternalStudent();
    await expectCode(createTerm(student.id, validTerm), "FORBIDDEN");
    expect(await termCount()).toBe(0);
  });

  it("refuses an actor id that does not exist and writes nothing", async () => {
    await expectCode(createTerm("no-such-user", validTerm), "FORBIDDEN");
    expect(await termCount()).toBe(0);
  });

  it("refuses an admin who has not yet replaced a temporary password", async () => {
    const pending = await createAdminUser("admin-pending", { mustChangePassword: true });
    await expectCode(createTerm(pending.id, validTerm), "FORBIDDEN");
    expect(await termCount()).toBe(0);
  });

  it("checks authorization before validating, so a non-admin learns nothing about the rules", async () => {
    const student = await createExternalStudent();
    const error = await catalogErrorOf(createTerm(student.id, { startDate: "2027-02-30" }));
    expect(error.code).toBe("FORBIDDEN");
    expect(error.fieldErrors).toBeUndefined();
  });

  it("validates on the server even if the browser checks were bypassed", async () => {
    const admin = await createAdminUser();
    const error = await catalogErrorOf(createTerm(admin.id, {}));
    expect(error.code).toBe("VALIDATION");
    expect(error.fieldErrors).toEqual({
      code: "required",
      nameEn: "required",
      startDate: "invalidDate",
      endDate: "invalidDate",
      registrationOpensAt: "invalidDateTime",
      registrationClosesAt: "invalidDateTime",
    });
    expect(await termCount()).toBe(0);
  });

  it.each([
    ["an impossible date", { startDate: "2027-02-30" }, "startDate", "invalidDate"],
    ["an end date equal to the start date", { startDate: "2027-03-01", endDate: "2027-03-01" }, "endDate", "endDateAfterStart"],
    ["an end date before the start date", { startDate: "2027-06-01", endDate: "2027-05-30" }, "endDate", "endDateAfterStart"],
    ["a registration window that closes when it opens", { registrationClosesAt: "2026-12-01T08:00" }, "registrationClosesAt", "closeAfterOpen"],
    ["a registration window that closes before it opens", { registrationClosesAt: "2026-11-01T08:00" }, "registrationClosesAt", "closeAfterOpen"],
    ["a time with seconds", { registrationOpensAt: "2026-12-01T08:00:30" }, "registrationOpensAt", "invalidDateTime"],
    ["a time with a UTC marker", { registrationOpensAt: "2026-12-01T08:00Z" }, "registrationOpensAt", "invalidDateTime"],
    ["a control character in the code", { code: "T\t1" }, "code", "invalidCode"],
  ])("rejects %s before it can reach the database", async (_label, patch, field, message) => {
    const admin = await createAdminUser();
    const error = await catalogErrorOf(createTerm(admin.id, { ...validTerm, ...patch }));
    expect(error.code).toBe("VALIDATION");
    expect(error.fieldErrors).toEqual({ [field]: message });
    expect(await termCount()).toBe(0);
  });

  it("rejects a duplicate code with TERM_CODE_TAKEN and keeps one row", async () => {
    const admin = await createAdminUser();
    await createTerm(admin.id, validTerm);
    await expectCode(createTerm(admin.id, { ...validTerm, nameEn: "Another name" }), "TERM_CODE_TAKEN");
    expect(await termCount()).toBe(1);
  });

  it("lets only one of two simultaneous creates with the same code win", async () => {
    const admin = await createAdminUser();
    const results = await Promise.allSettled([createTerm(admin.id, validTerm), createTerm(admin.id, validTerm)]);

    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]!.reason).toBeInstanceOf(CatalogError);
    expect((rejected[0]!.reason as CatalogError).code).toBe("TERM_CODE_TAKEN");
    expect(await termCount()).toBe(1);
  });

  it("treats codes that differ only by letter case as different (matching is exact; no case rule is assumed)", async () => {
    const admin = await createAdminUser();
    await createTerm(admin.id, { ...validTerm, code: "fall27" });
    await createTerm(admin.id, { ...validTerm, code: "FALL27" });
    expect(await termCount()).toBe(2);
  });
});

describe("updateTerm", () => {
  it("changes every editable field, including the dates and the registration window", async () => {
    const admin = await createAdminUser();
    const { id } = await createTerm(admin.id, validTerm);

    const updated = await updateTerm(admin.id, id, {
      code: "2027-T1-REVISED",
      nameEn: "Revised name",
      nameKm: "ឈ្មោះថ្មី",
      startDate: "2027-02-01",
      endDate: "2027-06-15",
      registrationOpensAt: "2027-01-05T09:30",
      registrationClosesAt: "2027-01-30T16:00",
    });

    expect(updated).toEqual({
      id,
      code: "2027-T1-REVISED",
      nameEn: "Revised name",
      nameKm: "ឈ្មោះថ្មី",
      startDate: "2027-02-01",
      endDate: "2027-06-15",
      registrationOpensAt: "2027-01-05T02:30:00.000Z",
      registrationClosesAt: "2027-01-30T09:00:00.000Z",
    });
    expect(await findTerm(admin.id, id)).toEqual(updated);
    expect(await rawRows()).toEqual([
      { code: "2027-T1-REVISED", start_date: "2027-02-01", end_date: "2027-06-15", opens: "2027-01-05 02:30:00", closes: "2027-01-30 09:00:00" },
    ]);
    expect(await termCount()).toBe(1);
  });

  it("can clear the Khmer name back to NULL", async () => {
    const admin = await createAdminUser();
    const { id } = await createTerm(admin.id, { ...validTerm, nameKm: "ឆមាស" });
    expect((await updateTerm(admin.id, id, { ...validTerm, nameKm: "" })).nameKm).toBeNull();
  });

  it("allows saving a term that keeps its own code", async () => {
    const admin = await createAdminUser();
    const { id } = await createTerm(admin.id, validTerm);
    const updated = await updateTerm(admin.id, id, { ...validTerm, nameEn: "Renamed" });
    expect(updated.nameEn).toBe("Renamed");
  });

  it("rejects a code that another term already uses and leaves the term unchanged", async () => {
    const admin = await createAdminUser();
    await createTerm(admin.id, { ...validTerm, code: "A-1" });
    const second = await createTerm(admin.id, { ...validTerm, code: "B-2" });

    await expectCode(updateTerm(admin.id, second.id, { ...validTerm, code: "A-1", nameEn: "Changed" }), "TERM_CODE_TAKEN");
    expect(await findTerm(admin.id, second.id)).toMatchObject({ code: "B-2", nameEn: "Term 1, 2027" });
  });

  it("fails with NOT_FOUND for an unknown id and never creates a term", async () => {
    const admin = await createAdminUser();
    await expectCode(updateTerm(admin.id, "no-such-term", validTerm), "NOT_FOUND");
    expect(await termCount()).toBe(0);
  });

  it("refuses a student and leaves the term untouched", async () => {
    const admin = await createAdminUser();
    const student = await createExternalStudent();
    const { id } = await createTerm(admin.id, validTerm);

    await expectCode(updateTerm(student.id, id, { ...validTerm, nameEn: "Hijacked" }), "FORBIDDEN");
    expect(await findTerm(admin.id, id)).toMatchObject({ nameEn: "Term 1, 2027" });
  });

  it("rejects invalid input and leaves the term untouched", async () => {
    const admin = await createAdminUser();
    const { id } = await createTerm(admin.id, validTerm);

    const error = await catalogErrorOf(updateTerm(admin.id, id, { ...validTerm, endDate: "2027-01-10" }));
    expect(error.code).toBe("VALIDATION");
    expect(error.fieldErrors).toEqual({ endDate: "endDateAfterStart" });
    expect(await findTerm(admin.id, id)).toMatchObject({ startDate: "2027-01-10", endDate: "2027-05-30" });
  });

  it("round-trips: the stored UTC instants convert back to the Cambodia time the admin typed", async () => {
    const admin = await createAdminUser();
    const { id } = await createTerm(admin.id, validTerm);
    const term = await findTerm(admin.id, id);
    expect(utcToCambodiaLocal(new Date(term!.registrationOpensAt))).toBe(validTerm.registrationOpensAt);
    expect(utcToCambodiaLocal(new Date(term!.registrationClosesAt))).toBe(validTerm.registrationClosesAt);
  });
});

describe("listTerms and findTerm", () => {
  it("lists terms with the newest start date first", async () => {
    const admin = await createAdminUser();
    await createTerm(admin.id, { ...validTerm, code: "MID", startDate: "2027-01-10", endDate: "2027-05-30" });
    await createTerm(admin.id, { ...validTerm, code: "OLD", startDate: "2026-01-10", endDate: "2026-05-30" });
    await createTerm(admin.id, { ...validTerm, code: "NEW", startDate: "2028-01-10", endDate: "2028-05-30" });
    expect((await listTerms(admin.id)).map((term) => term.code)).toEqual(["NEW", "MID", "OLD"]);
  });

  it("breaks a tie on the start date by code", async () => {
    const admin = await createAdminUser();
    await createTerm(admin.id, { ...validTerm, code: "B-2" });
    await createTerm(admin.id, { ...validTerm, code: "A-1" });
    expect((await listTerms(admin.id)).map((term) => term.code)).toEqual(["A-1", "B-2"]);
  });

  it("returns an empty list when there are no terms", async () => {
    const admin = await createAdminUser();
    expect(await listTerms(admin.id)).toEqual([]);
  });

  it("finds a term by id, and returns null for an unknown id", async () => {
    const admin = await createAdminUser();
    const { id } = await createTerm(admin.id, validTerm);
    expect(await findTerm(admin.id, id)).toMatchObject({ id, code: "2027-T1" });
    expect(await findTerm(admin.id, "no-such-term")).toBeNull();
  });

  it("refuses a student for both list and find", async () => {
    const admin = await createAdminUser();
    const student = await createExternalStudent();
    const { id } = await createTerm(admin.id, validTerm);
    await expectCode(listTerms(student.id), "FORBIDDEN");
    await expectCode(findTerm(student.id, id), "FORBIDDEN");
  });
});
