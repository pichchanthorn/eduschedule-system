-- Classrooms: a list of real rooms, so the application can refuse to book one room for two overlapping classes.
--
-- ADDITIVE ONLY. It adds one table and one nullable column. It changes, drops and backfills nothing: every existing meeting keeps the
-- room and building that were typed for it, and a typed room is never checked for double booking (two spellings can be one room).
--
-- To undo (by hand; the meetings that point at a classroom lose their place):
--   ALTER TABLE "section_meeting" DROP COLUMN "classroom_id";   -- also drops section_meeting_classroom_chk
--   DROP TABLE "classroom";

-- CreateTable
CREATE TABLE "classroom" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "building" TEXT,
    "capacity" INTEGER,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "classroom_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "section_meeting" ADD COLUMN "classroom_id" TEXT;

-- CreateIndex
CREATE INDEX "section_meeting_classroom_id_day_of_week_idx" ON "section_meeting"("classroom_id", "day_of_week");

-- AddForeignKey
ALTER TABLE "section_meeting" ADD CONSTRAINT "section_meeting_classroom_id_fkey" FOREIGN KEY ("classroom_id") REFERENCES "classroom"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand-written rules (Prisma cannot express them)
ALTER TABLE "classroom" ADD CONSTRAINT "classroom_name_chk" CHECK (char_length(btrim("name")) BETWEEN 1 AND 100);
ALTER TABLE "classroom" ADD CONSTRAINT "classroom_building_chk" CHECK ("building" IS NULL OR char_length(btrim("building")) BETWEEN 1 AND 100);
ALTER TABLE "classroom" ADD CONSTRAINT "classroom_capacity_chk" CHECK ("capacity" IS NULL OR "capacity" >= 1);
-- One row per real room: the same name in the same building, whatever the capitals. "No building" counts as a building of its own.
CREATE UNIQUE INDEX "classroom_building_name_key" ON "classroom" (lower(btrim(coalesce("building", ''))), lower(btrim("name")));
-- A meeting has a classroom from the list OR a typed place, never both, so the two can never disagree.
ALTER TABLE "section_meeting" ADD CONSTRAINT "section_meeting_classroom_chk" CHECK ("classroom_id" IS NULL OR ("room" IS NULL AND "building" IS NULL));
