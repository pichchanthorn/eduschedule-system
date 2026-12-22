-- Instructors: a list of the people who teach, so the application can refuse to give one person two classes at the same time.
--
-- ADDITIVE ONLY. It adds one table and one nullable column. It changes, drops and backfills nothing: every existing section keeps the
-- instructor name that was typed for it, and a typed name is never checked (two spellings can be one person, and two people can share a name).
--
-- To undo (by hand; the sections that point at an instructor lose their instructor):
--   ALTER TABLE "section" DROP COLUMN "instructor_id";   -- also drops section_instructor_one_chk
--   DROP TABLE "instructor";

-- CreateTable
CREATE TABLE "instructor" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "instructor_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "section" ADD COLUMN "instructor_id" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "instructor_email_key" ON "instructor"("email");

-- CreateIndex
CREATE INDEX "section_instructor_id_idx" ON "section"("instructor_id");

-- AddForeignKey
ALTER TABLE "section" ADD CONSTRAINT "section_instructor_id_fkey" FOREIGN KEY ("instructor_id") REFERENCES "instructor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand-written rules (Prisma cannot express them)
ALTER TABLE "instructor" ADD CONSTRAINT "instructor_name_chk" CHECK (char_length(btrim("name")) BETWEEN 1 AND 100);
-- Stored in lower case, so the unique index above ignores capitals.
ALTER TABLE "instructor" ADD CONSTRAINT "instructor_email_chk" CHECK ("email" IS NULL OR ("email" = lower(btrim("email")) AND char_length("email") BETWEEN 3 AND 254));
-- One row per person: two people may share a name only when their email addresses tell them apart. "No email" counts as a value of its own.
CREATE UNIQUE INDEX "instructor_name_email_key" ON "instructor" (lower(btrim("name")), coalesce("email", ''));
-- A section has an instructor from the list OR a typed name, never both, so the two can never disagree.
ALTER TABLE "section" ADD CONSTRAINT "section_instructor_one_chk" CHECK ("instructor_id" IS NULL OR "instructor_name" IS NULL);
