-- System student IDs (EDU-BBU-YYYY-NNNNNN and EDU-EXT-YYYY-NNNNNN) and the optional University ID.
--
-- What this migration does, and what it deliberately does NOT do:
--   * It ADDS an immutable, database-generated "system_student_id" for every student. Existing students receive one too, numbered
--     by the year of their original account creation (Cambodia time), oldest first, separately for BBU and External students.
--   * It keeps every legacy ID exactly as it is: "student_code" keeps all its values and its unique index (it only stops being
--     recomputed), "external_student_id" and the "student_id_counter" table are untouched. Nothing is overwritten or deleted.
--   * The official BBU student ID column is renamed to "university_student_id" (a rename moves no data) and becomes OPTIONAL.
--     It is never used to build the system ID. BBU students are still verified by an administrator (the verification columns).
--   * New students no longer receive a legacy "EXT-YYYY-NNNN" ID: their only generated ID is the system ID.

-- ---------------------------------------------------------------------------------------------------------------
-- 1. Freeze the legacy student_code and make the University ID a separate, optional column
-- ---------------------------------------------------------------------------------------------------------------

-- "student_code" was GENERATED ALWAYS AS (COALESCE(bbu_student_id, external_student_id)). Once the University ID is editable (and
-- optional) that formula would silently change legacy values, so the expression is dropped: every stored value is kept as it is,
-- and so is its unique index. The column becomes an ordinary column that is never written again (see the freeze trigger below).
ALTER TABLE "user" ALTER COLUMN "student_code" DROP EXPRESSION;

-- The official BBU student ID becomes the University ID: same data, new name. Its unique index and blank check follow it.
ALTER TABLE "user" RENAME COLUMN "bbu_student_id" TO "university_student_id";
ALTER INDEX "user_bbu_student_id_key" RENAME TO "user_university_student_id_key";
ALTER TABLE "user" RENAME CONSTRAINT "user_bbu_student_id_not_blank_chk" TO "user_university_student_id_not_blank_chk";

-- A BBU student is verified by an administrator (when and by whom). The University ID is no longer required for that, and only a
-- BBU student can have one.
ALTER TABLE "user" DROP CONSTRAINT "user_bbu_verification_chk";
ALTER TABLE "user" ADD CONSTRAINT "user_bbu_verification_chk" CHECK (
  (
    "student_type" = 'BBU'
    AND "bbu_verified_at" IS NOT NULL
    AND "bbu_verified_by_id" IS NOT NULL
  )
  OR (
    "student_type" IS DISTINCT FROM 'BBU'
    AND "university_student_id" IS NULL
    AND "bbu_verified_at" IS NULL
    AND "bbu_verified_by_id" IS NULL
  )
);

-- ---------------------------------------------------------------------------------------------------------------
-- 2. The system student ID: counter, issuing function, column
-- ---------------------------------------------------------------------------------------------------------------

-- The last number issued for each student type and year. Only next_system_student_id() writes to it, and it only ever goes up.
CREATE TABLE "student_system_id_counter" (
    "student_type" "StudentType" NOT NULL,
    "year" INTEGER NOT NULL,
    "last_value" INTEGER NOT NULL,

    CONSTRAINT "student_system_id_counter_pkey" PRIMARY KEY ("student_type","year"),
    CONSTRAINT "student_system_id_counter_value_chk" CHECK ("last_value" >= 1 AND "year" BETWEEN 2000 AND 9999)
);

ALTER TABLE "user" ADD COLUMN "system_student_id" TEXT;
CREATE UNIQUE INDEX "user_system_student_id_key" ON "user"("system_student_id");

-- Issues the next ID of a type and year: EDU-BBU-2026-000001, EDU-EXT-2026-000001, ... The counter row is locked by the upsert until
-- the transaction that took the number ends, so two accounts created at the same time are serialized and can never receive the
-- same number. If that transaction rolls back, the increment rolls back with it: a number that was never committed is never
-- consumed (no gaps), and a number that was issued is never issued again (the counter only goes up). Six digits; past 999999 the
-- number simply gets longer.
CREATE FUNCTION next_system_student_id(p_type "StudentType", p_year integer) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE
  n integer;
BEGIN
  INSERT INTO "student_system_id_counter" ("student_type", "year", "last_value") VALUES (p_type, p_year, 1)
  ON CONFLICT ("student_type", "year") DO UPDATE SET "last_value" = "student_system_id_counter"."last_value" + 1
  RETURNING "last_value" INTO n;
  RETURN 'EDU-' || CASE p_type WHEN 'BBU' THEN 'BBU' ELSE 'EXT' END || '-' || p_year::text || '-' || lpad(n::text, 6, '0');
END
$$;

-- The year an account was created, in Cambodia time (created_at is stored in UTC). The same rule is used for new accounts and for
-- the backfill below, so an account created at 18:00 UTC on 31 December belongs to the next year, as it did on the wall clock.
CREATE FUNCTION cambodia_year_of(p_created_at timestamp) RETURNS integer
LANGUAGE sql IMMUTABLE AS $$
  SELECT EXTRACT(YEAR FROM ((p_created_at AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Phnom_Penh'))::integer
$$;

-- Every student gets an ID when the row is inserted, whichever code path inserts it (self sign-up through Better Auth, the
-- administrator's forms, provisioning, a test). Any value supplied by the caller is ignored: the ID can only come from here.
CREATE FUNCTION assign_system_student_id() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW."system_student_id" := next_system_student_id(NEW."student_type", cambodia_year_of(NEW."created_at"));
  RETURN NEW;
END
$$;

CREATE TRIGGER "user_assign_system_student_id"
BEFORE INSERT ON "user"
FOR EACH ROW
WHEN (NEW."role" = 'STUDENT' AND NEW."student_type" IS NOT NULL)
EXECUTE FUNCTION assign_system_student_id();

-- New students no longer get a legacy EXT-YYYY-NNNN ID. The function and the counter table stay (and so does every issued ID).
DROP TRIGGER "user_assign_external_student_id" ON "user";

-- ---------------------------------------------------------------------------------------------------------------
-- 3. Backfill the existing students (oldest first, per type, numbered within the year they were created, Cambodia time)
-- ---------------------------------------------------------------------------------------------------------------

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT "id", "student_type", "created_at" FROM "user"
    WHERE "role" = 'STUDENT' AND "student_type" IS NOT NULL AND "system_student_id" IS NULL
    ORDER BY "created_at", "id"
  LOOP
    UPDATE "user"
       SET "system_student_id" = next_system_student_id(r."student_type", cambodia_year_of(r."created_at"))
     WHERE "id" = r."id";
  END LOOP;
END
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- 4. Integrity rules and immutability
-- ---------------------------------------------------------------------------------------------------------------

-- Every student has a system ID of their own type; nobody else has one.
ALTER TABLE "user" ADD CONSTRAINT "user_system_student_id_chk" CHECK (
  (
    "role" = 'STUDENT' AND "student_type" = 'BBU'
    AND "system_student_id" ~ '^EDU-BBU-[0-9]{4}-[0-9]{6,}$'
  )
  OR (
    "role" = 'STUDENT' AND "student_type" = 'EXTERNAL'
    AND "system_student_id" ~ '^EDU-EXT-[0-9]{4}-[0-9]{6,}$'
  )
  OR ("role" <> 'STUDENT' AND "system_student_id" IS NULL)
);

-- The system ID and the legacy IDs can never be changed, by anyone, through any path (the application, an administrator's form,
-- a script, a direct UPDATE). Profile edits, suspension, reactivation and every other update leave them exactly as they are.
CREATE FUNCTION forbid_student_id_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'student IDs are immutable (system_student_id, student_code and external_student_id cannot be changed)'
    USING ERRCODE = 'integrity_constraint_violation';
END
$$;

CREATE TRIGGER "user_student_ids_immutable"
BEFORE UPDATE ON "user"
FOR EACH ROW
WHEN (
  OLD."system_student_id" IS DISTINCT FROM NEW."system_student_id"
  OR OLD."student_code" IS DISTINCT FROM NEW."student_code"
  OR OLD."external_student_id" IS DISTINCT FROM NEW."external_student_id"
)
EXECUTE FUNCTION forbid_student_id_change();
