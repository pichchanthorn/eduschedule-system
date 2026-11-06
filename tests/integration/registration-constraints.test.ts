import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/server/db";
import { assertConnectedToTestDatabase } from "../support/db-name";

// Raw SQL on purpose: these prove the DATABASE itself enforces the registration migration (foreign keys,
// the two partial unique indexes and the three hand-written CHECK constraints), independent of any
// application code. The registration rules in the application come in a later group.
//
// Every rejection test asserts the exact constraint or index NAME, so a row cannot "pass" because it
// happened to break some other rule. Where one row necessarily breaks two rules, the test says so and
// accepts exactly those two names.

const CHECK_NAMES = [
  "registration_cancel_actor_chk",
  "registration_cancellation_chk",
  "registration_source_registrar_chk",
] as const;

const SECTION_FK = "registration_section_id_course_id_term_id_fkey";
const IDX_SECTION = "registration_active_student_section_key";
const IDX_COURSE_TERM = "registration_active_student_course_term_key";

// People: one administrator and two students (EXTERNAL needs no BBU data).
const ADMIN = "adm1";
const S1 = "s1";
const S2 = "s2";

// Sections. A and B are the same course (c1) in the same term (t1); C is another course in t1; D is c1 in t2.
const SECTIONS = {
  sA: { course: "c1", term: "t1" },
  sB: { course: "c1", term: "t1" },
  sC: { course: "c2", term: "t1" },
  sD: { course: "c1", term: "t2" },
} as const;
type SectionKey = keyof typeof SECTIONS;

beforeAll(async () => {
  // Defence in depth on top of the suffix guard in the shared setup: ask the SERVER which database this
  // connection really uses, before any test writes.
  await assertConnectedToTestDatabase(prisma);
});

beforeEach(async () => {
  // The shared setup already truncated the auth tables (which cascades to registration). Do the catalog too.
  await prisma.$executeRawUnsafe('TRUNCATE TABLE "registration", "section", "term", "course" RESTART IDENTITY CASCADE');

  await prisma.$executeRawUnsafe(
    `INSERT INTO "user" (id, name, email, role, student_type) VALUES
       ('${ADMIN}', 'Admin', '${ADMIN}@example.com', 'ADMIN', NULL),
       ('${S1}', 'Student One', '${S1}@example.com', 'STUDENT', 'EXTERNAL'),
       ('${S2}', 'Student Two', '${S2}@example.com', 'STUDENT', 'EXTERNAL')`,
  );
  for (const course of ["c1", "c2"]) {
    await prisma.$executeRawUnsafe(
      `INSERT INTO "course" (id, code, title_en, credits) VALUES ('${course}', 'CODE-${course}', 'Course ${course}', 3)`,
    );
  }
  for (const term of ["t1", "t2"]) {
    await prisma.$executeRawUnsafe(
      `INSERT INTO "term" (id, code, name_en, start_date, end_date, registration_opens_at, registration_closes_at)
       VALUES ('${term}', 'TERM-${term}', 'Term ${term}', '2027-01-10', '2027-05-30', '2026-12-01 00:00:00', '2027-01-20 00:00:00')`,
    );
  }
  for (const [key, { course, term }] of Object.entries(SECTIONS)) {
    await prisma.$executeRawUnsafe(
      `INSERT INTO "section" (id, course_id, term_id, section_code, capacity, status, published_at)
       VALUES ('${key}', '${course}', '${term}', 'CODE-${key}', 30, 'PUBLISHED', now())`,
    );
  }
});

// --- helpers (parameterised; values are test constants) ---------------------------------------------

type Source = "STUDENT" | "ADMIN";
type Status = "ACTIVE" | "CANCELLED";
type Reason = "STUDENT" | "ADMIN" | "SECTION_CANCELLED";

interface RegistrationOptions {
  student?: string;
  section?: SectionKey;
  /** Overrides the section's course or term, to test the composite foreign key. */
  courseId?: string;
  termId?: string;
  source?: Source;
  /** Default: the student for a STUDENT source, the administrator for an ADMIN source. */
  registeredBy?: string;
  status?: Status;
  cancelledAt?: string | null;
  cancelledBy?: string | null;
  reason?: Reason | null;
}

async function insertRegistration(id: string, o: RegistrationOptions = {}) {
  const student = o.student ?? S1;
  const section = o.section ?? "sA";
  const source = o.source ?? "STUDENT";
  const registeredBy = o.registeredBy ?? (source === "STUDENT" ? student : ADMIN);
  await prisma.$executeRawUnsafe(
    `INSERT INTO "registration"
       ("id", "student_id", "section_id", "course_id", "term_id", "status", "source", "registered_by_id",
        "cancelled_at", "cancelled_by_id", "cancel_reason")
     VALUES ($1, $2, $3, $4, $5, $6::"RegistrationStatus", $7::"RegistrationSource", $8,
             $9::timestamp, $10, $11::"RegistrationCancelReason")`,
    id,
    student,
    section,
    o.courseId ?? SECTIONS[section].course,
    o.termId ?? SECTIONS[section].term,
    o.status ?? "ACTIVE",
    source,
    registeredBy,
    o.cancelledAt ?? null,
    o.cancelledBy ?? null,
    o.reason ?? null,
  );
}

/** A valid CANCELLED registration: all three cancellation fields set, by the right kind of person for the reason. */
function cancelledBy(reason: Reason, student = S1): RegistrationOptions {
  return {
    student,
    status: "CANCELLED",
    cancelledAt: "2026-12-15 10:00:00",
    cancelledBy: reason === "STUDENT" ? student : ADMIN,
    reason,
  };
}

const rejectedBy = (...names: string[]) => new RegExp(names.join("|"));

async function count(where = "TRUE") {
  const rows = await prisma.$queryRawUnsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM "registration" WHERE ${where}`);
  return rows[0]!.n;
}

// --- the migration installed what it should ------------------------------------------------------------

describe("migration installs the registration objects", () => {
  it("has exactly the three hand-written CHECK constraints", async () => {
    const rows = await prisma.$queryRawUnsafe<{ conname: string }[]>(
      `SELECT conname FROM pg_constraint WHERE contype = 'c' AND conrelid = 'public.registration'::regclass`,
    );
    expect(rows.map((r) => r.conname).sort()).toEqual([...CHECK_NAMES].sort());
  });

  it("has both partial unique indexes, restricted to ACTIVE rows", async () => {
    // pg_indexes alone would not notice an index that lost its WHERE clause, or one that is no longer unique.
    const rows = await prisma.$queryRawUnsafe<{ name: string; unique: boolean; def: string; columns: string }[]>(
      `SELECT c.relname AS name, i.indisunique AS "unique", pg_get_indexdef(i.indexrelid) AS def,
              (SELECT string_agg(a.attname, ',' ORDER BY k.ord)
                 FROM unnest(i.indkey) WITH ORDINALITY AS k(attnum, ord)
                 JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum) AS columns
         FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
        WHERE i.indrelid = 'public.registration'::regclass AND i.indpred IS NOT NULL
        ORDER BY c.relname`,
    );
    expect(rows.map((r) => r.name)).toEqual([IDX_COURSE_TERM, IDX_SECTION]);
    const byName = Object.fromEntries(rows.map((r) => [r.name, r]));
    expect(byName[IDX_SECTION]!.columns).toBe("student_id,section_id");
    expect(byName[IDX_COURSE_TERM]!.columns).toBe("student_id,course_id,term_id");
    for (const row of rows) {
      expect(row.unique).toBe(true);
      expect(row.def).toMatch(/WHERE .*status.*ACTIVE/);
    }
  });

  it("has the composite section foreign key with RESTRICT on delete and on update", async () => {
    const rows = await prisma.$queryRawUnsafe<{ del: string; upd: string; cols: string; refcols: string }[]>(
      `SELECT c.confdeltype::text AS del, c.confupdtype::text AS upd,
              (SELECT string_agg(a.attname, ',' ORDER BY k.ord) FROM unnest(c.conkey) WITH ORDINALITY k(attnum, ord)
                 JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum) AS cols,
              (SELECT string_agg(a.attname, ',' ORDER BY k.ord) FROM unnest(c.confkey) WITH ORDINALITY k(attnum, ord)
                 JOIN pg_attribute a ON a.attrelid = c.confrelid AND a.attnum = k.attnum) AS refcols
         FROM pg_constraint c WHERE c.conname = '${SECTION_FK}'`,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toEqual({ del: "r", upd: "r", cols: "section_id,course_id,term_id", refcols: "id,course_id,term_id" });
  });

  it("has RESTRICT (not CASCADE or SET NULL) on delete for the three user foreign keys", async () => {
    const rows = await prisma.$queryRawUnsafe<{ conname: string; del: string }[]>(
      `SELECT conname, confdeltype::text AS del FROM pg_constraint
        WHERE contype = 'f' AND conrelid = 'public.registration'::regclass AND confrelid = 'public."user"'::regclass
        ORDER BY conname`,
    );
    expect(rows).toEqual([
      { conname: "registration_cancelled_by_id_fkey", del: "r" },
      { conname: "registration_registered_by_id_fkey", del: "r" },
      { conname: "registration_student_id_fkey", del: "r" },
    ]);
  });

  it("starts every test with no registrations (the shared truncation cascades)", async () => {
    expect(await count()).toBe(0);
  });

  it("gives a minimal row the documented defaults", async () => {
    await prisma.$executeRawUnsafe(
      `INSERT INTO "registration" (id, student_id, section_id, course_id, term_id, source, registered_by_id)
       VALUES ('r1', '${S1}', 'sA', 'c1', 't1', 'STUDENT', '${S1}')`,
    );
    const [row] = await prisma.$queryRawUnsafe<
      { status: string; cancelled_at: Date | null; cancelled_by_id: string | null; cancel_reason: string | null; registered_at: Date }[]
    >(`SELECT status, cancelled_at, cancelled_by_id, cancel_reason, registered_at FROM "registration" WHERE id = 'r1'`);
    expect(row).toMatchObject({ status: "ACTIVE", cancelled_at: null, cancelled_by_id: null, cancel_reason: null });
    expect(row!.registered_at).toBeInstanceOf(Date);
  });
});

// --- foreign keys ------------------------------------------------------------------------------------

describe("composite section foreign key: section, course and term always agree", () => {
  it("accepts a registration whose course and term match its section", async () => {
    await insertRegistration("r1", { section: "sA" });
    await insertRegistration("r2", { section: "sC", student: S2 });
    expect(await count()).toBe(2);
  });

  it("rejects a course that differs from the section's", async () => {
    await expect(insertRegistration("r1", { section: "sA", courseId: "c2" })).rejects.toThrow(rejectedBy(SECTION_FK));
  });

  it("rejects a term that differs from the section's", async () => {
    await expect(insertRegistration("r1", { section: "sA", termId: "t2" })).rejects.toThrow(rejectedBy(SECTION_FK));
  });

  it("rejects a course and term that belong to another section (the pair is not enough on its own)", async () => {
    // (c1, t2) is a real course and a real term, and sD is a real section of exactly that pair, but sA is not.
    await expect(insertRegistration("r1", { section: "sA", courseId: "c1", termId: "t2" })).rejects.toThrow(
      rejectedBy(SECTION_FK),
    );
  });

  it("rejects a section that does not exist", async () => {
    await expect(
      prisma.$executeRawUnsafe(
        `INSERT INTO "registration" (id, student_id, section_id, course_id, term_id, source, registered_by_id)
         VALUES ('r1', '${S1}', 'nope', 'c1', 't1', 'STUDENT', '${S1}')`,
      ),
    ).rejects.toThrow(rejectedBy(SECTION_FK));
  });

  it("refuses to change a section's course or term under an existing registration (ON UPDATE RESTRICT)", async () => {
    await insertRegistration("r1", { section: "sA" });
    await expect(prisma.$executeRawUnsafe(`UPDATE "section" SET "course_id" = 'c2' WHERE "id" = 'sA'`)).rejects.toThrow(
      rejectedBy(SECTION_FK),
    );
    await expect(prisma.$executeRawUnsafe(`UPDATE "section" SET "term_id" = 't2' WHERE "id" = 'sA'`)).rejects.toThrow(
      rejectedBy(SECTION_FK),
    );
  });

  it("lets a section without registrations change its course, and a section with them change its other columns", async () => {
    await insertRegistration("r1", { section: "sA" });
    await prisma.$executeRawUnsafe(`UPDATE "section" SET "course_id" = 'c2' WHERE "id" = 'sB'`); // no registrations on sB
    await prisma.$executeRawUnsafe(`UPDATE "section" SET "capacity" = 40, "status" = 'CANCELLED' WHERE "id" = 'sA'`);
    expect(await count()).toBe(1);
  });

  it("refuses to delete a section that has registrations (ON DELETE RESTRICT), cancelled ones included", async () => {
    await insertRegistration("r1", { section: "sA", ...cancelledBy("STUDENT") });
    await expect(prisma.$executeRawUnsafe(`DELETE FROM "section" WHERE "id" = 'sA'`)).rejects.toThrow(
      rejectedBy(SECTION_FK),
    );
  });
});

describe("user foreign keys", () => {
  it("rejects an unknown student", async () => {
    await expect(insertRegistration("r1", { student: "ghost", registeredBy: "ghost" })).rejects.toThrow(
      rejectedBy("registration_student_id_fkey", "registration_registered_by_id_fkey"),
    );
  });

  it("rejects an unknown registrar", async () => {
    await expect(insertRegistration("r1", { source: "ADMIN", registeredBy: "ghost" })).rejects.toThrow(
      rejectedBy("registration_registered_by_id_fkey"),
    );
  });

  it("rejects an unknown canceller", async () => {
    await expect(
      insertRegistration("r1", { status: "CANCELLED", cancelledAt: "2026-12-15 10:00:00", cancelledBy: "ghost", reason: "ADMIN" }),
    ).rejects.toThrow(rejectedBy("registration_cancelled_by_id_fkey"));
  });

  it("refuses to delete a student, a registrar or a canceller who is referenced", async () => {
    await insertRegistration("r1", { student: S1 });
    await expect(prisma.$executeRawUnsafe(`DELETE FROM "user" WHERE id = '${S1}'`)).rejects.toThrow(
      rejectedBy("registration_student_id_fkey", "registration_registered_by_id_fkey"),
    );

    await insertRegistration("r2", { student: S2, source: "ADMIN" });
    await expect(prisma.$executeRawUnsafe(`DELETE FROM "user" WHERE id = '${ADMIN}'`)).rejects.toThrow(
      rejectedBy("registration_registered_by_id_fkey"),
    );
  });
});

// --- duplicates: the two partial unique indexes ---------------------------------------------------------

describe("one active registration per student per section (registration_active_student_section_key)", () => {
  it("rejects a second ACTIVE registration for the same student in the same section", async () => {
    await insertRegistration("r1", { student: S1, section: "sA" });
    // The same student, section, course and term also break the course-and-term index, and PostgreSQL
    // reports whichever it checks first: either name proves that a duplicate was refused.
    await expect(insertRegistration("r2", { student: S1, section: "sA" })).rejects.toThrow(
      rejectedBy(IDX_SECTION, IDX_COURSE_TERM),
    );
    expect(await count()).toBe(1);
  });

  it("allows two different students in the same section", async () => {
    await insertRegistration("r1", { student: S1, section: "sA" });
    await insertRegistration("r2", { student: S2, section: "sA" });
    expect(await count("status = 'ACTIVE'")).toBe(2);
  });

  it("allows one cancelled and one active registration for the same student and section (re-registering)", async () => {
    await insertRegistration("r1", { section: "sA", ...cancelledBy("STUDENT") });
    await insertRegistration("r2", { section: "sA" });
    expect(await count("status = 'CANCELLED'")).toBe(1);
    expect(await count("status = 'ACTIVE'")).toBe(1);
  });

  it("allows any number of cancelled registrations for the same student and section (full history)", async () => {
    for (const id of ["r1", "r2", "r3"]) await insertRegistration(id, { section: "sA", ...cancelledBy("STUDENT") });
    expect(await count("status = 'CANCELLED'")).toBe(3);
  });

  it("frees the slot when a registration is cancelled, and blocks again once the new one is active", async () => {
    await insertRegistration("r1", { section: "sA" });
    await expect(insertRegistration("dup", { section: "sA" })).rejects.toThrow(rejectedBy(IDX_SECTION, IDX_COURSE_TERM));

    await prisma.$executeRawUnsafe(
      `UPDATE "registration" SET "status" = 'CANCELLED', "cancelled_at" = now(), "cancelled_by_id" = '${S1}',
              "cancel_reason" = 'STUDENT' WHERE "id" = 'r1'`,
    );
    await insertRegistration("r2", { section: "sA" }); // re-registering is allowed
    await expect(insertRegistration("dup2", { section: "sA" })).rejects.toThrow(rejectedBy(IDX_SECTION, IDX_COURSE_TERM));

    expect(await count()).toBe(2); // the cancelled row is kept as history
    expect(await count("id = 'r1' AND status = 'CANCELLED'")).toBe(1);
  });
});

describe("one active registration per student per course per term (registration_active_student_course_term_key)", () => {
  it("rejects a second section of the same course in the same term", async () => {
    await insertRegistration("r1", { section: "sA" });
    // Different section, so only the course-and-term index can be the one that refuses it.
    await expect(insertRegistration("r2", { section: "sB" })).rejects.toThrow(rejectedBy(IDX_COURSE_TERM));
    expect(await count()).toBe(1);
  });

  it("allows another course in the same term", async () => {
    await insertRegistration("r1", { section: "sA" });
    await insertRegistration("r2", { section: "sC" });
    expect(await count()).toBe(2);
  });

  it("allows the same course in another term", async () => {
    await insertRegistration("r1", { section: "sA" });
    await insertRegistration("r2", { section: "sD" });
    expect(await count()).toBe(2);
  });

  it("allows a different student to take the other section of the same course and term", async () => {
    await insertRegistration("r1", { student: S1, section: "sA" });
    await insertRegistration("r2", { student: S2, section: "sB" });
    expect(await count()).toBe(2);
  });

  it("allows switching sections: cancel one, then register in the other", async () => {
    await insertRegistration("r1", { section: "sA" });
    await prisma.$executeRawUnsafe(
      `UPDATE "registration" SET "status" = 'CANCELLED', "cancelled_at" = now(), "cancelled_by_id" = '${S1}',
              "cancel_reason" = 'STUDENT' WHERE "id" = 'r1'`,
    );
    await insertRegistration("r2", { section: "sB" });
    expect(await count("status = 'ACTIVE'")).toBe(1);
  });

  it("allows a cancelled registration next to an active one in another section of the same course and term", async () => {
    await insertRegistration("r1", { section: "sA", ...cancelledBy("ADMIN") });
    await insertRegistration("r2", { section: "sB" });
    expect(await count()).toBe(2);
  });

  it("would still refuse to turn a cancelled row back into a second active one (the application never does this)", async () => {
    await insertRegistration("r1", { section: "sA", ...cancelledBy("STUDENT") });
    await insertRegistration("r2", { section: "sB" });
    await expect(
      prisma.$executeRawUnsafe(
        `UPDATE "registration" SET "status" = 'ACTIVE', "cancelled_at" = NULL, "cancelled_by_id" = NULL,
                "cancel_reason" = NULL WHERE "id" = 'r1'`,
      ),
    ).rejects.toThrow(rejectedBy(IDX_COURSE_TERM));
  });

  it("is decided inside the database, so two parallel inserts cannot both succeed", async () => {
    const results = await Promise.allSettled([
      insertRegistration("r1", { section: "sA" }),
      insertRegistration("r2", { section: "sB" }),
      insertRegistration("r3", { section: "sA" }),
      insertRegistration("r4", { section: "sB" }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await count("status = 'ACTIVE'")).toBe(1);
  });
});

// --- CHECK constraints -------------------------------------------------------------------------------

describe("registration_cancellation_chk", () => {
  it("accepts an ACTIVE registration with no cancellation data", async () => {
    await insertRegistration("r1");
  });

  it("accepts a CANCELLED registration with all three cancellation fields", async () => {
    await insertRegistration("r1", cancelledBy("STUDENT"));
  });

  it("rejects an ACTIVE registration that has a cancellation time", async () => {
    await expect(insertRegistration("r1", { cancelledAt: "2026-12-15 10:00:00" })).rejects.toThrow(
      rejectedBy("registration_cancellation_chk"),
    );
  });

  it("rejects an ACTIVE registration that has a canceller but no reason", async () => {
    await expect(insertRegistration("r1", { cancelledBy: S1 })).rejects.toThrow(rejectedBy("registration_cancellation_chk"));
  });

  it("rejects a CANCELLED registration without a cancellation time", async () => {
    await expect(insertRegistration("r1", { ...cancelledBy("STUDENT"), cancelledAt: null })).rejects.toThrow(
      rejectedBy("registration_cancellation_chk"),
    );
  });

  it("rejects a CANCELLED registration without a reason", async () => {
    await expect(insertRegistration("r1", { ...cancelledBy("STUDENT"), reason: null })).rejects.toThrow(
      rejectedBy("registration_cancellation_chk"),
    );
  });

  it("rejects a CANCELLED registration without a canceller", async () => {
    // A reason with no canceller also breaks registration_cancel_actor_chk; either name proves the refusal.
    await expect(insertRegistration("r1", { ...cancelledBy("STUDENT"), cancelledBy: null })).rejects.toThrow(
      rejectedBy("registration_cancellation_chk", "registration_cancel_actor_chk"),
    );
  });

  it("rejects a CANCELLED registration with no cancellation data at all", async () => {
    await expect(insertRegistration("r1", { status: "CANCELLED" })).rejects.toThrow(rejectedBy("registration_cancellation_chk"));
  });

  it("rejects cancelling with only the status changed, and accepts the full cancellation", async () => {
    await insertRegistration("r1");
    await expect(
      prisma.$executeRawUnsafe(`UPDATE "registration" SET "status" = 'CANCELLED' WHERE "id" = 'r1'`),
    ).rejects.toThrow(rejectedBy("registration_cancellation_chk"));
    await prisma.$executeRawUnsafe(
      `UPDATE "registration" SET "status" = 'CANCELLED', "cancelled_at" = now(), "cancelled_by_id" = '${S1}',
              "cancel_reason" = 'STUDENT' WHERE "id" = 'r1'`,
    );
    expect(await count("status = 'CANCELLED'")).toBe(1);
  });
});

describe("registration_source_registrar_chk", () => {
  it("accepts a student registering themself", async () => {
    await insertRegistration("r1", { source: "STUDENT", registeredBy: S1 });
  });

  it("accepts an administrator registering a student", async () => {
    await insertRegistration("r1", { source: "ADMIN", registeredBy: ADMIN });
  });

  it("rejects a STUDENT-sourced registration made by someone else", async () => {
    await expect(insertRegistration("r1", { source: "STUDENT", registeredBy: ADMIN })).rejects.toThrow(
      rejectedBy("registration_source_registrar_chk"),
    );
    await expect(insertRegistration("r2", { source: "STUDENT", student: S1, registeredBy: S2 })).rejects.toThrow(
      rejectedBy("registration_source_registrar_chk"),
    );
  });

  it("rejects an ADMIN-sourced registration whose registrar is the student", async () => {
    await expect(insertRegistration("r1", { source: "ADMIN", student: S1, registeredBy: S1 })).rejects.toThrow(
      rejectedBy("registration_source_registrar_chk"),
    );
  });

  it("rejects an UPDATE that makes the source and the registrar disagree", async () => {
    await insertRegistration("r1", { source: "STUDENT" });
    await expect(prisma.$executeRawUnsafe(`UPDATE "registration" SET "source" = 'ADMIN' WHERE "id" = 'r1'`)).rejects.toThrow(
      rejectedBy("registration_source_registrar_chk"),
    );
  });
});

describe("registration_cancel_actor_chk", () => {
  it.each<[string, Reason, string]>([
    ["reason STUDENT, cancelled by the student", "STUDENT", S1],
    ["reason ADMIN, cancelled by an administrator", "ADMIN", ADMIN],
    ["reason SECTION_CANCELLED, cancelled by an administrator", "SECTION_CANCELLED", ADMIN],
  ])("accepts %s", async (_label, reason, by) => {
    await insertRegistration("r1", { student: S1, status: "CANCELLED", cancelledAt: "2026-12-15 10:00:00", cancelledBy: by, reason });
  });

  it.each<[string, Reason, string]>([
    ["reason STUDENT, cancelled by an administrator", "STUDENT", ADMIN],
    ["reason STUDENT, cancelled by another student", "STUDENT", S2],
    ["reason ADMIN, cancelled by the student", "ADMIN", S1],
    ["reason SECTION_CANCELLED, cancelled by the student", "SECTION_CANCELLED", S1],
  ])("rejects %s", async (_label, reason, by) => {
    await expect(
      insertRegistration("r1", { student: S1, status: "CANCELLED", cancelledAt: "2026-12-15 10:00:00", cancelledBy: by, reason }),
    ).rejects.toThrow(rejectedBy("registration_cancel_actor_chk"));
  });

  it("rejects an UPDATE that cancels with a reason that does not match who cancelled", async () => {
    await insertRegistration("r1", { student: S1 });
    await expect(
      prisma.$executeRawUnsafe(
        `UPDATE "registration" SET "status" = 'CANCELLED', "cancelled_at" = now(), "cancelled_by_id" = '${ADMIN}',
                "cancel_reason" = 'STUDENT' WHERE "id" = 'r1'`,
      ),
    ).rejects.toThrow(rejectedBy("registration_cancel_actor_chk"));
  });

  it("does not affect registrations that are not cancelled (no reason, nothing to compare)", async () => {
    await insertRegistration("r1");
    await insertRegistration("r2", { student: S2, source: "ADMIN" });
    expect(await count("status = 'ACTIVE'")).toBe(2);
  });
});

describe("enum columns", () => {
  it("rejects values that are not in the enums", async () => {
    await expect(
      prisma.$executeRawUnsafe(
        `INSERT INTO "registration" (id, student_id, section_id, course_id, term_id, source, registered_by_id)
         VALUES ('r1', '${S1}', 'sA', 'c1', 't1', 'ROBOT', '${S1}')`,
      ),
    ).rejects.toThrow(/RegistrationSource|invalid input value for enum/);
    await expect(
      prisma.$executeRawUnsafe(
        `INSERT INTO "registration" (id, student_id, section_id, course_id, term_id, status, source, registered_by_id)
         VALUES ('r2', '${S1}', 'sA', 'c1', 't1', 'PENDING', 'STUDENT', '${S1}')`,
      ),
    ).rejects.toThrow(/RegistrationStatus|invalid input value for enum/);
  });
});
