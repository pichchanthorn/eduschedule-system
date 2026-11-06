-- CreateEnum
CREATE TYPE "RegistrationStatus" AS ENUM ('ACTIVE', 'CANCELLED');

-- CreateEnum
CREATE TYPE "RegistrationSource" AS ENUM ('STUDENT', 'ADMIN');

-- CreateEnum
CREATE TYPE "RegistrationCancelReason" AS ENUM ('STUDENT', 'ADMIN', 'SECTION_CANCELLED');

-- CreateTable
CREATE TABLE "registration" (
    "id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "section_id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "term_id" TEXT NOT NULL,
    "status" "RegistrationStatus" NOT NULL DEFAULT 'ACTIVE',
    "source" "RegistrationSource" NOT NULL,
    "registered_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "registered_by_id" TEXT NOT NULL,
    "cancelled_at" TIMESTAMP(3),
    "cancelled_by_id" TEXT,
    "cancel_reason" "RegistrationCancelReason",
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "registration_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "registration_section_id_status_idx" ON "registration"("section_id", "status");

-- CreateIndex
CREATE INDEX "registration_student_id_status_idx" ON "registration"("student_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "section_id_course_id_term_id_key" ON "section"("id", "course_id", "term_id");

-- AddForeignKey
ALTER TABLE "registration" ADD CONSTRAINT "registration_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "registration" ADD CONSTRAINT "registration_registered_by_id_fkey" FOREIGN KEY ("registered_by_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "registration" ADD CONSTRAINT "registration_cancelled_by_id_fkey" FOREIGN KEY ("cancelled_by_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "registration" ADD CONSTRAINT "registration_section_id_course_id_term_id_fkey" FOREIGN KEY ("section_id", "course_id", "term_id") REFERENCES "section"("id", "course_id", "term_id") ON DELETE RESTRICT ON UPDATE RESTRICT;



-- ---------------------------------------------------------------------------
-- Hand-written integrity rules (not expressible in schema.prisma).
-- Decisions: docs/registration-decisions.md. History is kept: a registration is
-- never deleted; cancelling changes its status and fills the cancellation
-- columns. These rules hold whichever code path wrote the row.
-- ---------------------------------------------------------------------------

-- Duplicate prevention. Only ACTIVE rows count, so a cancelled registration stays
-- as history and the student may register again (a new row).

-- A student has at most one active registration in a section.
CREATE UNIQUE INDEX "registration_active_student_section_key"
  ON "registration"("student_id", "section_id")
  WHERE "status" = 'ACTIVE';

-- A student has at most one active registration for a course in a term, whichever
-- section it is in (decision Q1). The course and term columns are kept equal to the
-- section's by the composite foreign key above.
CREATE UNIQUE INDEX "registration_active_student_course_term_key"
  ON "registration"("student_id", "course_id", "term_id")
  WHERE "status" = 'ACTIVE';

-- An active registration has no cancellation data. A cancelled one has all of it:
-- when, by whom, and why.
ALTER TABLE "registration" ADD CONSTRAINT "registration_cancellation_chk" CHECK (
  (
    "status" = 'ACTIVE'
    AND "cancelled_at" IS NULL
    AND "cancelled_by_id" IS NULL
    AND "cancel_reason" IS NULL
  )
  OR (
    "status" = 'CANCELLED'
    AND "cancelled_at" IS NOT NULL
    AND "cancelled_by_id" IS NOT NULL
    AND "cancel_reason" IS NOT NULL
  )
);

-- Who registered matches how the registration was made: a student-made registration
-- was registered by that student, and an administrator-made one by someone else
-- (an administrator is never the student: an account is one or the other).
ALTER TABLE "registration" ADD CONSTRAINT "registration_source_registrar_chk" CHECK (
  ("source" = 'STUDENT') = ("registered_by_id" = "student_id")
);

-- Who cancelled matches why: a student cancelling their own registration is reason
-- STUDENT; every other reason (ADMIN, SECTION_CANCELLED) is someone other than the
-- student. Rows that are not cancelled have no reason and are not affected.
ALTER TABLE "registration" ADD CONSTRAINT "registration_cancel_actor_chk" CHECK (
  "cancel_reason" IS NULL
  OR (
    "cancelled_by_id" IS NOT NULL
    AND ("cancel_reason" = 'STUDENT') = ("cancelled_by_id" = "student_id")
  )
);
