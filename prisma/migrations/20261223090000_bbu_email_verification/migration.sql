-- A learner can prove that they study at BBU with a code sent to their school email. This only ADDS a table: no existing table or row
-- is changed, and the previous version of the application keeps working after it is applied. The application reads this table only
-- while the feature is on (BBU_EMAIL_VERIFICATION), so it also runs without it as long as the feature stays off.

-- CreateTable
CREATE TABLE "bbu_email_verification" (
    "user_id" TEXT NOT NULL,
    "pending_email" TEXT,
    "code_hash" TEXT,
    "code_expires_at" TIMESTAMP(3),
    "code_attempts" INTEGER NOT NULL DEFAULT 0,
    "verified_email" TEXT,
    "verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bbu_email_verification_pkey" PRIMARY KEY ("user_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "bbu_email_verification_verified_email_key" ON "bbu_email_verification"("verified_email");

-- AddForeignKey
ALTER TABLE "bbu_email_verification" ADD CONSTRAINT "bbu_email_verification_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Rules the database holds itself, whatever the application does:
-- a waiting code is complete or absent;
ALTER TABLE "bbu_email_verification" ADD CONSTRAINT "bbu_email_verification_pending_chk" CHECK (
  ("pending_email" IS NULL) = ("code_hash" IS NULL) AND ("pending_email" IS NULL) = ("code_expires_at" IS NULL)
);
-- a verified address always has its date, and no code is waiting any more;
ALTER TABLE "bbu_email_verification" ADD CONSTRAINT "bbu_email_verification_verified_chk" CHECK (
  ("verified_email" IS NULL) = ("verified_at" IS NULL) AND ("verified_email" IS NULL OR "pending_email" IS NULL)
);
-- addresses are stored in lowercase, so one mailbox can never count as two;
ALTER TABLE "bbu_email_verification" ADD CONSTRAINT "bbu_email_verification_lowercase_chk" CHECK (
  "pending_email" = lower("pending_email") AND "verified_email" = lower("verified_email")
);
-- and nobody gets more than five tries at one code.
ALTER TABLE "bbu_email_verification" ADD CONSTRAINT "bbu_email_verification_attempts_chk" CHECK ("code_attempts" BETWEEN 0 AND 5);

-- To undo this migration (forgets who verified a school email):
--   DROP TABLE "bbu_email_verification";
