-- Section schedule: when a section meets, where, and who teaches it.
--
-- ADDITIVE ONLY. It adds one nullable column and one new table. It changes, drops and backfills nothing, so every existing
-- section keeps working: a section with no row in section_meeting simply has "no fixed time" and never conflicts with another.
--
-- To undo (by hand, only if nothing has been scheduled yet or the schedules are no longer wanted):
--   DROP TABLE "section_meeting";
--   ALTER TABLE "section" DROP COLUMN "instructor_name";

-- AlterTable
ALTER TABLE "section" ADD COLUMN "instructor_name" TEXT;

-- CreateTable
CREATE TABLE "section_meeting" (
    "id" TEXT NOT NULL,
    "section_id" TEXT NOT NULL,
    "day_of_week" SMALLINT NOT NULL,
    "start_time" TIME(0) NOT NULL,
    "end_time" TIME(0) NOT NULL,
    "room" TEXT,
    "building" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "section_meeting_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "section_meeting_section_id_idx" ON "section_meeting"("section_id");

-- CreateIndex
CREATE UNIQUE INDEX "section_meeting_section_id_day_of_week_start_time_key" ON "section_meeting"("section_id", "day_of_week", "start_time");

-- AddForeignKey
ALTER TABLE "section_meeting" ADD CONSTRAINT "section_meeting_section_id_fkey" FOREIGN KEY ("section_id") REFERENCES "section"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand-written checks (Prisma cannot express them)
ALTER TABLE "section_meeting" ADD CONSTRAINT "section_meeting_day_chk" CHECK ("day_of_week" BETWEEN 1 AND 7);
ALTER TABLE "section_meeting" ADD CONSTRAINT "section_meeting_time_chk" CHECK ("end_time" > "start_time");
ALTER TABLE "section_meeting" ADD CONSTRAINT "section_meeting_place_chk" CHECK (
  ("room" IS NULL OR char_length(btrim("room")) BETWEEN 1 AND 100)
  AND ("building" IS NULL OR char_length(btrim("building")) BETWEEN 1 AND 100)
);
ALTER TABLE "section" ADD CONSTRAINT "section_instructor_chk" CHECK ("instructor_name" IS NULL OR char_length(btrim("instructor_name")) BETWEEN 1 AND 100);
