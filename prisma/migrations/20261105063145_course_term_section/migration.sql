-- CreateEnum
CREATE TYPE "SectionStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'CANCELLED');

-- CreateTable
CREATE TABLE "course" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "title_en" TEXT NOT NULL,
    "title_km" TEXT,
    "description" TEXT,
    "credits" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "course_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "term" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name_en" TEXT NOT NULL,
    "name_km" TEXT,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "registration_opens_at" TIMESTAMP(3) NOT NULL,
    "registration_closes_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "term_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "section" (
    "id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "term_id" TEXT NOT NULL,
    "section_code" TEXT NOT NULL,
    "capacity" INTEGER NOT NULL,
    "status" "SectionStatus" NOT NULL DEFAULT 'DRAFT',
    "published_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "section_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "course_code_key" ON "course"("code");

-- CreateIndex
CREATE UNIQUE INDEX "term_code_key" ON "term"("code");

-- CreateIndex
CREATE INDEX "section_term_id_status_idx" ON "section"("term_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "section_course_id_term_id_section_code_key" ON "section"("course_id", "term_id", "section_code");

-- AddForeignKey
ALTER TABLE "section" ADD CONSTRAINT "section_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "course"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "section" ADD CONSTRAINT "section_term_id_fkey" FOREIGN KEY ("term_id") REFERENCES "term"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------
-- Hand-written integrity rules (not expressible in schema.prisma).
-- They keep course, term and section data valid regardless of which code path
-- wrote it.
-- ---------------------------------------------------------------------------

-- course -------------------------------------------------------------------

-- A course is worth at least one whole credit.
ALTER TABLE "course" ADD CONSTRAINT "course_credits_min_chk" CHECK ("credits" >= 1);

-- A course code must not be blank or padded with spaces.
ALTER TABLE "course" ADD CONSTRAINT "course_code_not_blank_chk" CHECK (
  length(btrim("code")) > 0 AND "code" = btrim("code")
);

-- term ---------------------------------------------------------------------

-- A term code must not be blank or padded with spaces.
ALTER TABLE "term" ADD CONSTRAINT "term_code_not_blank_chk" CHECK (
  length(btrim("code")) > 0 AND "code" = btrim("code")
);

-- A term starts before it ends.
ALTER TABLE "term" ADD CONSTRAINT "term_dates_order_chk" CHECK ("start_date" < "end_date");

-- Registration opens before it closes. Deliberately NOT tied to the term dates:
-- registration normally opens before the term starts.
ALTER TABLE "term" ADD CONSTRAINT "term_registration_window_order_chk" CHECK (
  "registration_opens_at" < "registration_closes_at"
);

-- section ------------------------------------------------------------------

-- A section can hold at least one student.
ALTER TABLE "section" ADD CONSTRAINT "section_capacity_min_chk" CHECK ("capacity" >= 1);

-- A section code must not be blank or padded with spaces.
ALTER TABLE "section" ADD CONSTRAINT "section_code_not_blank_chk" CHECK (
  length(btrim("section_code")) > 0 AND "section_code" = btrim("section_code")
);

-- A draft has no publish time. A published section always has one.
-- A cancelled section may or may not: a time means it was published before it was
-- cancelled, so applications must never clear published_at when cancelling.
ALTER TABLE "section" ADD CONSTRAINT "section_published_at_chk" CHECK (
  ("status" = 'DRAFT' AND "published_at" IS NULL)
  OR ("status" = 'PUBLISHED' AND "published_at" IS NOT NULL)
  OR "status" = 'CANCELLED'
);
