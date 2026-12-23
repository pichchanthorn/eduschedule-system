-- Attendance and scores: the class sessions of a section, one mark per student and session, the typed scores, and how a section is scored.
--
-- ADDITIVE ONLY. It adds four tables and two enum types. It changes, drops and backfills nothing, and no existing page reads the new tables,
-- so the previous version of the application keeps working after it is applied. The application's own older pages also work before it is
-- applied; only the attendance and score pages need it.
--
-- To undo (this deletes every attendance mark and score):
--   DROP TABLE "attendance_mark", "class_session", "section_score", "section_grading";
--   DROP TYPE "AttendanceCode"; DROP TYPE "ScoreComponent";

-- CreateEnum
CREATE TYPE "AttendanceCode" AS ENUM ('PRESENT', 'ABSENT', 'EXCUSED', 'LATE', 'DISCIPLINE', 'QUIT');

-- CreateEnum
CREATE TYPE "ScoreComponent" AS ENUM ('PARTICIPATION', 'QUIZ', 'LAB', 'MINI_PROJECT', 'MIDTERM', 'FINAL');

-- CreateTable
CREATE TABLE "section_grading" (
    "section_id" TEXT NOT NULL,
    "attendance_weight" INTEGER NOT NULL,
    "participation_weight" INTEGER NOT NULL,
    "quiz_weight" INTEGER NOT NULL,
    "lab_weight" INTEGER NOT NULL,
    "mini_project_weight" INTEGER NOT NULL,
    "midterm_weight" INTEGER NOT NULL,
    "final_weight" INTEGER NOT NULL,
    "planned_sessions" INTEGER NOT NULL,
    "absence_warning" INTEGER NOT NULL,
    "late_limit" INTEGER NOT NULL,
    "discipline_points" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "section_grading_pkey" PRIMARY KEY ("section_id")
);

-- CreateTable
CREATE TABLE "class_session" (
    "id" TEXT NOT NULL,
    "section_id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "slot" SMALLINT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "class_session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_mark" (
    "session_id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "code" "AttendanceCode" NOT NULL,
    "recorded_by_id" TEXT NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attendance_mark_pkey" PRIMARY KEY ("session_id","student_id")
);

-- CreateTable
CREATE TABLE "section_score" (
    "section_id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "component" "ScoreComponent" NOT NULL,
    "points" DECIMAL(5,2) NOT NULL,
    "recorded_by_id" TEXT NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "section_score_pkey" PRIMARY KEY ("section_id","student_id","component")
);

-- CreateIndex
CREATE UNIQUE INDEX "class_session_section_id_date_slot_key" ON "class_session"("section_id", "date", "slot");

-- CreateIndex
CREATE INDEX "attendance_mark_student_id_idx" ON "attendance_mark"("student_id");

-- CreateIndex
CREATE INDEX "section_score_student_id_idx" ON "section_score"("student_id");

-- AddForeignKey
ALTER TABLE "section_grading" ADD CONSTRAINT "section_grading_section_id_fkey" FOREIGN KEY ("section_id") REFERENCES "section"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_session" ADD CONSTRAINT "class_session_section_id_fkey" FOREIGN KEY ("section_id") REFERENCES "section"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_mark" ADD CONSTRAINT "attendance_mark_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "class_session"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_mark" ADD CONSTRAINT "attendance_mark_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_mark" ADD CONSTRAINT "attendance_mark_recorded_by_id_fkey" FOREIGN KEY ("recorded_by_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "section_score" ADD CONSTRAINT "section_score_section_id_fkey" FOREIGN KEY ("section_id") REFERENCES "section"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "section_score" ADD CONSTRAINT "section_score_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "section_score" ADD CONSTRAINT "section_score_recorded_by_id_fkey" FOREIGN KEY ("recorded_by_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Hand-written rules (Prisma cannot express them)
ALTER TABLE "class_session" ADD CONSTRAINT "class_session_slot_chk" CHECK ("slot" BETWEEN 1 AND 4);
ALTER TABLE "section_score" ADD CONSTRAINT "section_score_points_chk" CHECK ("points" BETWEEN 0 AND 100);
ALTER TABLE "section_grading" ADD CONSTRAINT "section_grading_weights_chk" CHECK (
  "attendance_weight" >= 0 AND "participation_weight" >= 0 AND "quiz_weight" >= 0 AND "lab_weight" >= 0
  AND "mini_project_weight" >= 0 AND "midterm_weight" >= 0 AND "final_weight" >= 0
  AND "attendance_weight" + "participation_weight" + "quiz_weight" + "lab_weight" + "mini_project_weight" + "midterm_weight" + "final_weight" = 100
);
ALTER TABLE "section_grading" ADD CONSTRAINT "section_grading_rules_chk" CHECK (
  "planned_sessions" BETWEEN 1 AND 100 AND "absence_warning" BETWEEN 1 AND 100 AND "late_limit" BETWEEN 1 AND 100 AND "discipline_points" BETWEEN 0 AND 100
);
