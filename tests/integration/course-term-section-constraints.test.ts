import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/server/db";

// Raw SQL on purpose: these prove the DATABASE itself enforces the hand-written CHECK
// constraints in the course_term_section migration, independent of any application code
// (and independent of the generated Prisma client, which these tests never use for the new tables).
//
// Every rejection test asserts the exact constraint NAME, so a row cannot "pass" because it
// happened to violate some other rule. Every rejected row is otherwise valid.

const CHECK_NAMES = [
  "course_credits_min_chk",
  "course_code_not_blank_chk",
  "course_image_key_format_chk",
  "course_poster_exclusive_chk",
  "term_code_not_blank_chk",
  "term_dates_order_chk",
  "term_registration_window_order_chk",
  "section_capacity_min_chk",
  "section_code_not_blank_chk",
  "section_published_at_chk",
] as const;

type SectionStatus = "DRAFT" | "PUBLISHED" | "CANCELLED";

beforeAll(async () => {
  // Defence in depth on top of the suffix guard in the shared setup file: ask the SERVER which
  // database this connection really uses, and require it to match the configured URL, before
  // any test writes.
  const rows = await prisma.$queryRawUnsafe<{ name: string }[]>("SELECT current_database() AS name");
  const serverName = rows[0]?.name;
  const urlName = new URL(process.env.DATABASE_URL ?? "").pathname.replace(/^\//, "");
  if (!serverName || serverName !== urlName || !serverName.endsWith("_test")) {
    throw new Error(
      `Refusing to run: server database "${serverName}" does not match the configured test database "${urlName}" ending in "_test".`,
    );
  }
});

beforeEach(async () => {
  // The shared setup only truncates the auth tables. These tables are independent of them.
  await prisma.$executeRawUnsafe('TRUNCATE TABLE "section", "term", "course" RESTART IDENTITY CASCADE');
});

// --- helpers (parameterised; values are test constants) ---------------------------------------

async function insertCourse(id: string, over: { code?: string; credits?: number } = {}) {
  await prisma.$executeRawUnsafe(
    `INSERT INTO "course" ("id", "code", "title_en", "credits") VALUES ($1, $2, $3, $4)`,
    id,
    over.code ?? `C-${id}`,
    "Test course",
    over.credits ?? 3,
  );
}

async function insertTerm(
  id: string,
  over: { code?: string; start?: string; end?: string; opens?: string; closes?: string } = {},
) {
  await prisma.$executeRawUnsafe(
    `INSERT INTO "term" ("id", "code", "name_en", "start_date", "end_date", "registration_opens_at", "registration_closes_at")
     VALUES ($1, $2, $3, $4::date, $5::date, $6::timestamp, $7::timestamp)`,
    id,
    over.code ?? `T-${id}`,
    "Test term",
    over.start ?? "2027-01-10",
    over.end ?? "2027-05-30",
    over.opens ?? "2026-12-01 00:00:00",
    over.closes ?? "2027-01-20 00:00:00",
  );
}

async function insertSection(
  id: string,
  over: { code?: string; capacity?: number; status?: SectionStatus; published?: boolean } = {},
) {
  const status = over.status ?? "DRAFT";
  const published = over.published ?? status === "PUBLISHED";
  await prisma.$executeRawUnsafe(
    `INSERT INTO "section" ("id", "course_id", "term_id", "section_code", "capacity", "status", "published_at")
     VALUES ($1, 'c1', 't1', $2, $3, $4::"SectionStatus", ${published ? "now()" : "NULL"})`,
    id,
    over.code ?? `S-${id}`,
    over.capacity ?? 30,
    status,
  );
}

async function withParents() {
  await insertCourse("c1");
  await insertTerm("t1");
}

const rejectedBy = (name: string) => new RegExp(name);

// --- the constraints exist ---------------------------------------------------------------------

describe("migration installs the hand-written CHECK constraints", () => {
  it("has all twelve constraints on the right tables", async () => {
    const rows = await prisma.$queryRawUnsafe<{ conname: string; tbl: string }[]>(
      `SELECT conname, conrelid::regclass::text AS tbl FROM pg_constraint
       WHERE contype = 'c' AND conrelid::regclass::text IN ('course', 'term', 'section')`,
    );
    const found = rows.map((r) => `${r.tbl}.${r.conname}`).sort();
    expect(found).toEqual(
      [
        "course.course_credits_min_chk",
        "course.course_code_not_blank_chk",
        "course.course_image_key_format_chk",
        "course.course_poster_exclusive_chk",
        "term.term_code_not_blank_chk",
        "term.term_dates_order_chk",
        "term.term_registration_window_order_chk",
        "section.section_capacity_min_chk",
        "section.section_code_not_blank_chk",
        "section.section_published_at_chk",
        "section.section_instructor_chk", // added by the section_schedule migration
        "section.section_instructor_one_chk", // added by the instructors migration
      ].sort(),
    );
    expect(CHECK_NAMES).toHaveLength(10);
  });
});

// --- course ------------------------------------------------------------------------------------

describe("course_credits_min_chk", () => {
  it.each([0, -1])("rejects credits = %i", async (credits) => {
    await expect(insertCourse("c1", { credits })).rejects.toThrow(rejectedBy("course_credits_min_chk"));
  });

  it("accepts credits = 1 (the boundary) and larger", async () => {
    await insertCourse("c1", { credits: 1 });
    await insertCourse("c2", { credits: 6 });
  });

  it("rejects an UPDATE to 0 credits", async () => {
    await insertCourse("c1");
    await expect(prisma.$executeRawUnsafe(`UPDATE "course" SET "credits" = 0 WHERE "id" = 'c1'`)).rejects.toThrow(
      rejectedBy("course_credits_min_chk"),
    );
  });
});

describe("course_code_not_blank_chk", () => {
  it.each([["empty", ""], ["only spaces", "   "], ["leading space", " SAD101"], ["trailing space", "SAD101 "]])(
    "rejects a code that is %s",
    async (_label, code) => {
      await expect(insertCourse("c1", { code })).rejects.toThrow(rejectedBy("course_code_not_blank_chk"));
    },
  );

  it("accepts ordinary codes, including an inner space and mixed case (no format is enforced)", async () => {
    await insertCourse("c1", { code: "SAD101" });
    await insertCourse("c2", { code: "sad 102" });
  });
});

// --- term --------------------------------------------------------------------------------------

describe("term_code_not_blank_chk", () => {
  it.each([["empty", ""], ["only spaces", "   "], ["leading space", " 2027-T1"], ["trailing space", "2027-T1 "]])(
    "rejects a code that is %s",
    async (_label, code) => {
      await expect(insertTerm("t1", { code })).rejects.toThrow(rejectedBy("term_code_not_blank_chk"));
    },
  );

  it("accepts an ordinary code", async () => {
    await insertTerm("t1", { code: "2027-T1" });
  });
});

describe("term_dates_order_chk", () => {
  it("rejects start_date equal to end_date", async () => {
    await expect(insertTerm("t1", { start: "2027-03-01", end: "2027-03-01" })).rejects.toThrow(
      rejectedBy("term_dates_order_chk"),
    );
  });

  it("rejects start_date after end_date", async () => {
    await expect(insertTerm("t1", { start: "2027-06-01", end: "2027-05-30" })).rejects.toThrow(
      rejectedBy("term_dates_order_chk"),
    );
  });

  it("accepts start_date one day before end_date (the boundary)", async () => {
    await insertTerm("t1", { start: "2027-03-01", end: "2027-03-02" });
  });

  it("rejects an UPDATE that reverses the dates", async () => {
    await insertTerm("t1");
    await expect(
      prisma.$executeRawUnsafe(`UPDATE "term" SET "start_date" = '2027-12-31'::date WHERE "id" = 't1'`),
    ).rejects.toThrow(rejectedBy("term_dates_order_chk"));
  });
});

describe("term_registration_window_order_chk", () => {
  it("rejects opens_at equal to closes_at", async () => {
    await expect(
      insertTerm("t1", { opens: "2026-12-01 08:00:00", closes: "2026-12-01 08:00:00" }),
    ).rejects.toThrow(rejectedBy("term_registration_window_order_chk"));
  });

  it("rejects opens_at after closes_at", async () => {
    await expect(
      insertTerm("t1", { opens: "2027-01-20 00:00:00", closes: "2026-12-01 00:00:00" }),
    ).rejects.toThrow(rejectedBy("term_registration_window_order_chk"));
  });

  it("accepts a one-second window (the boundary)", async () => {
    await insertTerm("t1", { opens: "2026-12-01 08:00:00", closes: "2026-12-01 08:00:01" });
  });

  it("deliberately does NOT tie the window to the term dates (it may close before the term starts or after it ends)", async () => {
    await insertTerm("t1", {
      start: "2027-01-10",
      end: "2027-05-30",
      opens: "2026-10-01 00:00:00",
      closes: "2026-10-15 00:00:00",
    });
    await insertTerm("t2", {
      start: "2027-01-10",
      end: "2027-05-30",
      opens: "2027-06-01 00:00:00",
      closes: "2027-06-15 00:00:00",
    });
  });
});

// --- section -----------------------------------------------------------------------------------

describe("section_capacity_min_chk", () => {
  it.each([0, -5])("rejects capacity = %i", async (capacity) => {
    await withParents();
    await expect(insertSection("s1", { capacity })).rejects.toThrow(rejectedBy("section_capacity_min_chk"));
  });

  it("accepts capacity = 1 (the boundary)", async () => {
    await withParents();
    await insertSection("s1", { capacity: 1 });
  });

  it("rejects an UPDATE to 0 capacity", async () => {
    await withParents();
    await insertSection("s1");
    await expect(prisma.$executeRawUnsafe(`UPDATE "section" SET "capacity" = 0 WHERE "id" = 's1'`)).rejects.toThrow(
      rejectedBy("section_capacity_min_chk"),
    );
  });
});

describe("section_code_not_blank_chk", () => {
  it.each([["empty", ""], ["only spaces", "   "], ["leading space", " A"], ["trailing space", "A "]])(
    "rejects a code that is %s",
    async (_label, code) => {
      await withParents();
      await expect(insertSection("s1", { code })).rejects.toThrow(rejectedBy("section_code_not_blank_chk"));
    },
  );

  it("accepts ordinary codes", async () => {
    await withParents();
    await insertSection("s1", { code: "A" });
    await insertSection("s2", { code: "01" });
  });
});

describe("section_published_at_chk", () => {
  it("rejects a DRAFT that has a publish time", async () => {
    await withParents();
    await expect(insertSection("s1", { status: "DRAFT", published: true })).rejects.toThrow(
      rejectedBy("section_published_at_chk"),
    );
  });

  it("rejects a PUBLISHED section without a publish time", async () => {
    await withParents();
    await expect(insertSection("s1", { status: "PUBLISHED", published: false })).rejects.toThrow(
      rejectedBy("section_published_at_chk"),
    );
  });

  it("accepts a DRAFT without a time and a PUBLISHED section with one", async () => {
    await withParents();
    await insertSection("s1", { status: "DRAFT", published: false });
    await insertSection("s2", { status: "PUBLISHED", published: true });
  });

  it("accepts CANCELLED both ways: never published (no time) and published first (time kept)", async () => {
    await withParents();
    await insertSection("s1", { status: "CANCELLED", published: false });
    await insertSection("s2", { status: "CANCELLED", published: true });
  });

  it("rejects an UPDATE that clears the publish time of a PUBLISHED section", async () => {
    await withParents();
    await insertSection("s1", { status: "PUBLISHED" });
    await expect(
      prisma.$executeRawUnsafe(`UPDATE "section" SET "published_at" = NULL WHERE "id" = 's1'`),
    ).rejects.toThrow(rejectedBy("section_published_at_chk"));
  });

  it("rejects an UPDATE that sends a PUBLISHED section back to DRAFT while keeping its time", async () => {
    await withParents();
    await insertSection("s1", { status: "PUBLISHED" });
    await expect(
      prisma.$executeRawUnsafe(`UPDATE "section" SET "status" = 'DRAFT' WHERE "id" = 's1'`),
    ).rejects.toThrow(rejectedBy("section_published_at_chk"));
  });

  it("accepts cancelling a PUBLISHED section and keeping its publish time", async () => {
    await withParents();
    await insertSection("s1", { status: "PUBLISHED" });
    await prisma.$executeRawUnsafe(`UPDATE "section" SET "status" = 'CANCELLED' WHERE "id" = 's1'`);
    const rows = await prisma.$queryRawUnsafe<{ published_at: Date | null }[]>(
      `SELECT "published_at" FROM "section" WHERE "id" = 's1'`,
    );
    expect(rows[0]?.published_at).toBeInstanceOf(Date);
  });
});
