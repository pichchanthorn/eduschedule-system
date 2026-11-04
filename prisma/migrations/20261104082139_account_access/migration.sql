-- CreateEnum
CREATE TYPE "Role" AS ENUM ('ADMIN', 'STUDENT');

-- CreateEnum
CREATE TYPE "StudentType" AS ENUM ('BBU', 'EXTERNAL');

-- CreateTable
CREATE TABLE "user" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "email_verified" BOOLEAN NOT NULL DEFAULT false,
    "image" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "role" "Role" NOT NULL DEFAULT 'STUDENT',
    "student_type" "StudentType",
    "bbu_student_id" TEXT,
    "bbu_verified_at" TIMESTAMP(3),
    "bbu_verified_by_id" TEXT,
    "must_change_password" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "user_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "session" (
    "id" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "token" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "ip_address" TEXT,
    "user_agent" TEXT,
    "user_id" TEXT NOT NULL,

    CONSTRAINT "session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "account" (
    "id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "provider_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "access_token" TEXT,
    "refresh_token" TEXT,
    "id_token" TEXT,
    "access_token_expires_at" TIMESTAMP(3),
    "refresh_token_expires_at" TIMESTAMP(3),
    "scope" TEXT,
    "password" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "verification" (
    "id" TEXT NOT NULL,
    "identifier" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "verification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "user_email_key" ON "user"("email");

-- CreateIndex
CREATE UNIQUE INDEX "user_bbu_student_id_key" ON "user"("bbu_student_id");

-- CreateIndex
CREATE UNIQUE INDEX "session_token_key" ON "session"("token");

-- CreateIndex
CREATE INDEX "session_user_id_idx" ON "session"("user_id");

-- CreateIndex
CREATE INDEX "account_user_id_idx" ON "account"("user_id");

-- CreateIndex
CREATE INDEX "verification_identifier_idx" ON "verification"("identifier");

-- AddForeignKey
ALTER TABLE "user" ADD CONSTRAINT "user_bbu_verified_by_id_fkey" FOREIGN KEY ("bbu_verified_by_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "account" ADD CONSTRAINT "account_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Hand-written integrity rules (not expressible in schema.prisma).
-- They guarantee that BBU verification data can only exist on a BBU student
-- account that an admin has verified, regardless of which code path wrote it.
-- ---------------------------------------------------------------------------

-- Admins have no student type; students always have one.
ALTER TABLE "user" ADD CONSTRAINT "user_role_student_type_chk" CHECK (
  ("role" = 'ADMIN' AND "student_type" IS NULL)
  OR ("role" = 'STUDENT' AND "student_type" IS NOT NULL)
);

-- BBU students must carry a student ID, a verification time and a verifying admin.
-- Every other account must carry none of them.
ALTER TABLE "user" ADD CONSTRAINT "user_bbu_verification_chk" CHECK (
  (
    "student_type" = 'BBU'
    AND "bbu_student_id" IS NOT NULL
    AND "bbu_verified_at" IS NOT NULL
    AND "bbu_verified_by_id" IS NOT NULL
  )
  OR (
    "student_type" IS DISTINCT FROM 'BBU'
    AND "bbu_student_id" IS NULL
    AND "bbu_verified_at" IS NULL
    AND "bbu_verified_by_id" IS NULL
  )
);

-- A BBU student ID must not be blank.
ALTER TABLE "user" ADD CONSTRAINT "user_bbu_student_id_not_blank_chk" CHECK (
  "bbu_student_id" IS NULL OR length(btrim("bbu_student_id")) > 0
);

-- Emails are stored lowercase so uniqueness cannot be bypassed by letter case.
ALTER TABLE "user" ADD CONSTRAINT "user_email_lowercase_chk" CHECK ("email" = lower("email"));
