-- Instructor accounts: an entry in the list of instructors can point at the account that person signs in with.
--
-- No row is changed. It adds one nullable column and widens two CHECK rules so that they also describe the new role; every row that
-- satisfied the old rules satisfies the new ones.

-- AlterTable
ALTER TABLE "instructor" ADD COLUMN "user_id" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "instructor_user_id_key" ON "instructor"("user_id");

-- AddForeignKey
ALTER TABLE "instructor" ADD CONSTRAINT "instructor_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand-written rules (Prisma cannot express them)

-- The account signs in with the instructor's email address, so an instructor with an account always has one.
ALTER TABLE "instructor" ADD CONSTRAINT "instructor_account_email_chk" CHECK ("user_id" IS NULL OR "email" IS NOT NULL);

-- Only students have a student type.
ALTER TABLE "user" DROP CONSTRAINT "user_role_student_type_chk";
ALTER TABLE "user" ADD CONSTRAINT "user_role_student_type_chk" CHECK (("role" = 'STUDENT') = ("student_type" IS NOT NULL));

-- A student is suspended with a time and a reason. An instructor's sign-in is turned off with a time. An administrator's never is.
ALTER TABLE "user" DROP CONSTRAINT "user_account_status_chk";
ALTER TABLE "user" ADD CONSTRAINT "user_account_status_chk" CHECK (
  "account_status" = 'ACTIVE'
  OR ("role" = 'STUDENT' AND "suspended_at" IS NOT NULL AND "suspension_reason" IS NOT NULL)
  OR ("role" = 'INSTRUCTOR' AND "suspended_at" IS NOT NULL)
);
