import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/server/db";
import { assertConnectedToTestDatabase } from "../support/db-name";

// The system student ID migration, rehearsed on realistic existing data. The OLD schema (every migration before this one) is built
// in a throw-away schema inside the test database, students are inserted the way they exist today, and then this migration is run
// on top. Nothing here touches the real tables of the test database, and the schema is dropped at the end.

const MIGRATION = "20261128120000_system_student_id";
const SCHEMA = "sysid_rehearsal";
const migrationsDir = path.join(process.cwd(), "prisma", "migrations");
const folders = readdirSync(migrationsDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
const sqlOf = (folder: string) => readFileSync(path.join(migrationsDir, folder, "migration.sql"), "utf8");

let client: pg.Client;
const q = <T extends pg.QueryResultRow = pg.QueryResultRow>(sql: string, params: unknown[] = []) => client.query<T>(sql, params);

/** The year of an instant in Cambodia (an independent implementation: Intl, not the SQL function under test). */
const cambodiaYear = (utc: string) => Number(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Phnom_Penh", year: "numeric" }).format(new Date(utc + "Z")));

interface Fixture {
  id: string;
  type: "BBU" | "EXTERNAL";
  at: string; // UTC, as stored
  suspended?: boolean;
}

// Inserted OUT of chronological order on purpose: numbering must follow the account creation time, not the insertion order.
// 16:59:59 UTC on 31 December is still that year in Cambodia (23:59:59); 17:00:00 UTC is already the next year (00:00:00).
const FIXTURES: Fixture[] = [
  { id: "e4", type: "EXTERNAL", at: "2026-11-20 09:00:00" },
  { id: "b4", type: "BBU", at: "2026-01-10 09:00:00" },
  { id: "b3", type: "BBU", at: "2025-12-31 17:00:00" },
  { id: "e1", type: "EXTERNAL", at: "2025-03-03 03:00:00" },
  { id: "b1", type: "BBU", at: "2025-06-01 10:00:00" },
  { id: "e2", type: "EXTERNAL", at: "2025-12-31 18:00:00" },
  { id: "b6", type: "BBU", at: "2026-02-01 12:00:00" }, // same instant as b5: ordered by id
  { id: "b5", type: "BBU", at: "2026-02-01 12:00:00" },
  { id: "e3", type: "EXTERNAL", at: "2026-02-01 12:00:00", suspended: true },
  { id: "b2", type: "BBU", at: "2025-12-31 16:59:59" },
];

/** What the migration must assign: per type, oldest first (ties by id), numbered within the Cambodia year. */
function expectedIds(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const type of ["BBU", "EXTERNAL"] as const) {
    const counters = new Map<number, number>();
    const ordered = FIXTURES.filter((f) => f.type === type).sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
    for (const f of ordered) {
      const year = cambodiaYear(f.at);
      const n = (counters.get(year) ?? 0) + 1;
      counters.set(year, n);
      out[f.id] = `EDU-${type === "BBU" ? "BBU" : "EXT"}-${year}-${String(n).padStart(6, "0")}`;
    }
  }
  return out;
}

async function columnsOfUser(): Promise<string[]> {
  const { rows } = await q<{ column_name: string }>(`SELECT column_name FROM information_schema.columns WHERE table_schema = $1 AND table_name = 'user' ORDER BY ordinal_position`, [SCHEMA]);
  return rows.map((r) => r.column_name);
}

/** A hash per user row over the given columns (NULL is told apart from the text 'null'). */
async function userHashes(columns: string[]): Promise<Record<string, string>> {
  const parts = columns.map((c) => `COALESCE("${c}"::text, '<null>')`).join(", ");
  const { rows } = await q<{ id: string; h: string }>(`SELECT "id", md5(concat_ws('|', ${parts})) AS h FROM "user" ORDER BY "id"`);
  return Object.fromEntries(rows.map((r) => [r.id, r.h]));
}

/** Count and content hash of every table except the ones this migration is allowed to change. */
async function otherTables(): Promise<Record<string, string>> {
  const { rows: tables } = await q<{ table_name: string }>(
    `SELECT table_name FROM information_schema.tables WHERE table_schema = $1 AND table_type = 'BASE TABLE' AND table_name NOT IN ('user', 'student_system_id_counter') ORDER BY table_name`,
    [SCHEMA],
  );
  const out: Record<string, string> = {};
  for (const { table_name } of tables) {
    const { rows } = await q<{ n: string; h: string }>(`SELECT count(*)::text AS n, md5(COALESCE(string_agg(x::text, '|' ORDER BY x::text), '')) AS h FROM "${table_name}" x`);
    out[table_name] = `${rows[0]!.n}:${rows[0]!.h}`;
  }
  return out;
}

let before: { columns: string[]; hashes: Record<string, string>; legacy: Record<string, { code: string | null; ext: string | null; uni: string | null }>; others: Record<string, string> };

beforeAll(async () => {
  await assertConnectedToTestDatabase(prisma);
  const url = process.env.DATABASE_URL!;
  client = new pg.Client({ connectionString: url, options: `-c search_path=${SCHEMA}` });
  const admin = new pg.Client({ connectionString: url });
  await admin.connect();
  await admin.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
  await admin.query(`CREATE SCHEMA ${SCHEMA}`);
  await admin.end();
  await client.connect();

  // 1. the schema as it is today (every migration before this one)
  for (const folder of folders.filter((f) => f < MIGRATION)) await client.query(sqlOf(folder));

  // 2. students as they exist today
  await q(`INSERT INTO "user" (id, name, email, role, student_type) VALUES ('adm', 'Admin', 'adm@example.com', 'ADMIN', NULL)`);
  for (const f of FIXTURES) {
    if (f.type === "BBU") {
      await q(
        `INSERT INTO "user" (id, name, email, role, student_type, bbu_student_id, bbu_verified_at, bbu_verified_by_id, created_at, updated_at)
         VALUES ($1, $2, $3, 'STUDENT', 'BBU', $4, $5, 'adm', $5, $5)`,
        [f.id, `Student ${f.id}`, `${f.id}@example.com`, `OFFICIAL-${f.id.toUpperCase()}`, f.at],
      );
    } else {
      await q(
        `INSERT INTO "user" (id, name, email, role, student_type, created_at, updated_at, account_status, suspended_at, suspension_reason)
         VALUES ($1, $2, $3, 'STUDENT', 'EXTERNAL', $4, $4, $5::"AccountStatus", $6, $7)`,
        [f.id, `Student ${f.id}`, `${f.id}@example.com`, f.at, f.suspended ? "SUSPENDED" : "ACTIVE", f.suspended ? f.at : null, f.suspended ? "POLICY_VIOLATION" : null],
      );
    }
  }

  // 3. what must survive
  const columns = await columnsOfUser();
  const { rows } = await q<{ id: string; student_code: string | null; external_student_id: string | null; bbu_student_id: string | null }>(`SELECT id, student_code, external_student_id, bbu_student_id FROM "user"`);
  before = {
    columns,
    hashes: await userHashes(columns),
    legacy: Object.fromEntries(rows.map((r) => [r.id, { code: r.student_code, ext: r.external_student_id, uni: r.bbu_student_id }])),
    others: await otherTables(),
  };

  // 4. this migration, on top
  await client.query(sqlOf(MIGRATION));
});

afterAll(async () => {
  await client?.end().catch(() => undefined);
  const admin = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await admin.connect();
  await admin.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
  await admin.end();
});

describe("the migration keeps everything that exists", () => {
  it("starts from the real old shape: legacy IDs exist, and a BBU student's ID is its student code", () => {
    expect(before.legacy["b1"]).toMatchObject({ code: "OFFICIAL-B1", uni: "OFFICIAL-B1", ext: null });
    expect(before.legacy["e1"]!.ext).toMatch(/^EXT-\d{4}-\d{4}$/);
    expect(before.legacy["e1"]!.code).toBe(before.legacy["e1"]!.ext);
    expect(before.legacy["adm"]).toEqual({ code: null, ext: null, uni: null });
  });

  it("leaves every existing column of every existing user exactly as it was (same values, same timestamps)", async () => {
    const mapped = before.columns.map((c) => (c === "bbu_student_id" ? "university_student_id" : c));
    expect(await userHashes(mapped)).toEqual(before.hashes);
  });

  it("keeps every legacy ID value: the student code, the external ID and the official BBU ID", async () => {
    const { rows } = await q<{ id: string; student_code: string | null; external_student_id: string | null; university_student_id: string | null }>(`SELECT id, student_code, external_student_id, university_student_id FROM "user"`);
    for (const r of rows) expect({ code: r.student_code, ext: r.external_student_id, uni: r.university_student_id }, r.id).toEqual(before.legacy[r.id]);
    expect(rows.length).toBe(FIXTURES.length + 1);
  });

  it("leaves every other table untouched (counts and content), including the legacy external ID counter", async () => {
    expect(await otherTables()).toEqual(before.others);
  });

  it("keeps the student code unique and searchable, as an ordinary column that is no longer computed", async () => {
    const { rows } = await q<{ attgenerated: string }>(`SELECT attgenerated FROM pg_attribute WHERE attrelid = '"user"'::regclass AND attname = 'student_code'`);
    expect(rows[0]!.attgenerated).toBe("");
    const idx = await q(`SELECT 1 FROM pg_indexes WHERE schemaname = $1 AND indexname = 'user_student_code_key'`, [SCHEMA]);
    expect(idx.rowCount).toBe(1);
    await expect(q(`INSERT INTO "user" (id, name, email, role, student_type, student_code, bbu_verified_at, bbu_verified_by_id) VALUES ('dup', 'D', 'dup@example.com', 'STUDENT', 'BBU', 'OFFICIAL-B1', now(), 'adm')`)).rejects.toThrow(/student_code|unique/i);
  });
});

describe("the new system IDs of existing students", () => {
  it("are assigned by creation year in Cambodia time, oldest first, separately for BBU and External, whatever the insertion order", async () => {
    const { rows } = await q<{ id: string; system_student_id: string }>(`SELECT id, system_student_id FROM "user" WHERE role = 'STUDENT'`);
    const actual = Object.fromEntries(rows.map((r) => [r.id, r.system_student_id]));
    expect(actual).toEqual(expectedIds());
  });

  it("puts an account created at 17:00 UTC on 31 December in the next year, and one at 16:59:59 in that year", async () => {
    const ids = expectedIds();
    expect(ids["b2"]).toBe("EDU-BBU-2025-000002"); // 2025-12-31 16:59:59 UTC = 23:59:59 in Cambodia
    expect(ids["b3"]).toBe("EDU-BBU-2026-000001"); // 2025-12-31 17:00:00 UTC = 00:00:00 on 1 January in Cambodia
    expect(ids["e2"]).toBe("EDU-EXT-2026-000001");
  });

  it("break a tie of creation time by id", async () => {
    const { rows } = await q<{ id: string; system_student_id: string }>(`SELECT id, system_student_id FROM "user" WHERE id IN ('b5', 'b6') ORDER BY system_student_id`);
    expect(rows.map((r) => r.id)).toEqual(["b5", "b6"]);
  });

  it("are not given to the administrator, and the counters hold exactly the last number issued", async () => {
    expect((await q(`SELECT system_student_id FROM "user" WHERE id = 'adm'`)).rows[0]!.system_student_id).toBeNull();
    const { rows } = await q<{ student_type: string; year: number; last_value: number }>(`SELECT student_type::text, year, last_value FROM student_system_id_counter ORDER BY student_type, year`);
    const issued = Object.values(expectedIds());
    const last = new Map<string, number>();
    for (const id of issued) {
      const [, t, y, n] = /^EDU-(BBU|EXT)-(\d{4})-(\d+)$/.exec(id)!;
      last.set(`${t === "BBU" ? "BBU" : "EXTERNAL"}-${y}`, Math.max(last.get(`${t === "BBU" ? "BBU" : "EXTERNAL"}-${y}`) ?? 0, Number(n)));
    }
    expect(Object.fromEntries(rows.map((r) => [`${r.student_type}-${r.year}`, r.last_value]))).toEqual(Object.fromEntries(last));
  });
});

describe("after the migration", () => {
  it("a new student gets the next number of its type and year, and no legacy external ID", async () => {
    await q(`INSERT INTO "user" (id, name, email, role, student_type, created_at) VALUES ('n1', 'N', 'n1@example.com', 'STUDENT', 'EXTERNAL', '2026-12-01 00:00:00')`);
    const { rows } = await q<{ system_student_id: string; external_student_id: string | null; student_code: string | null }>(`SELECT system_student_id, external_student_id, student_code FROM "user" WHERE id = 'n1'`);
    // three External students (e2, e3, e4) were created in 2026, so the next one is the fourth
    expect(rows[0]).toEqual({ system_student_id: "EDU-EXT-2026-000004", external_student_id: null, student_code: null });
  });

  it("ignores an ID supplied by the caller", async () => {
    await q(`INSERT INTO "user" (id, name, email, role, student_type, created_at, system_student_id) VALUES ('n2', 'N', 'n2@example.com', 'STUDENT', 'EXTERNAL', '2027-03-01 00:00:00', 'EDU-EXT-1999-999999')`);
    expect((await q(`SELECT system_student_id FROM "user" WHERE id = 'n2'`)).rows[0]!.system_student_id).toBe("EDU-EXT-2027-000001");
  });

  it("can never be changed, nor can the legacy IDs, but everything else can", async () => {
    await expect(q(`UPDATE "user" SET system_student_id = 'EDU-BBU-2026-999999' WHERE id = 'b4'`)).rejects.toThrow(/immutable/i);
    await expect(q(`UPDATE "user" SET system_student_id = NULL WHERE id = 'b4'`)).rejects.toThrow(/immutable|check/i);
    await expect(q(`UPDATE "user" SET student_code = 'CHANGED' WHERE id = 'b4'`)).rejects.toThrow(/immutable/i);
    await expect(q(`UPDATE "user" SET external_student_id = 'EXT-1999-0001' WHERE id = 'e1'`)).rejects.toThrow(/immutable/i);
    const kept = (await q(`SELECT system_student_id, student_code FROM "user" WHERE id = 'b4'`)).rows[0];
    await q(`UPDATE "user" SET name = 'Renamed', email = 'renamed@example.com', university_student_id = NULL WHERE id = 'b4'`);
    expect((await q(`SELECT system_student_id, student_code FROM "user" WHERE id = 'b4'`)).rows[0]).toEqual(kept);
  });

  it("makes the University ID optional for BBU students (still verified by an administrator) and only for them", async () => {
    await q(`INSERT INTO "user" (id, name, email, role, student_type, bbu_verified_at, bbu_verified_by_id) VALUES ('u-none', 'N', 'un@example.com', 'STUDENT', 'BBU', now(), 'adm')`);
    await expect(q(`INSERT INTO "user" (id, name, email, role, student_type) VALUES ('u-unverified', 'N', 'uu@example.com', 'STUDENT', 'BBU')`)).rejects.toThrow(/user_bbu_verification_chk/);
    await expect(q(`INSERT INTO "user" (id, name, email, role, student_type, university_student_id) VALUES ('u-ext', 'N', 'ue@example.com', 'STUDENT', 'EXTERNAL', 'X-1')`)).rejects.toThrow(/user_bbu_verification_chk/);
    await expect(q(`INSERT INTO "user" (id, name, email, role, student_type, university_student_id, bbu_verified_at, bbu_verified_by_id) VALUES ('u-blank', 'N', 'ub@example.com', 'STUDENT', 'BBU', '  ', now(), 'adm')`)).rejects.toThrow(/not_blank/);
    await expect(q(`INSERT INTO "user" (id, name, email, role, student_type, university_student_id, bbu_verified_at, bbu_verified_by_id) VALUES ('u-dup', 'N', 'ud@example.com', 'STUDENT', 'BBU', 'OFFICIAL-B1', now(), 'adm')`)).rejects.toThrow(/university_student_id|unique/i);
  });
});
