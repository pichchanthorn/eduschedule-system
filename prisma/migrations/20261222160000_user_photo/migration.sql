-- Profile photos move from files on the server's disk into the database, because the live site runs on a host without a disk that
-- can be written to. This only ADDS a table: no existing table or row is changed, and the previous version of the application keeps
-- working after it is applied.
--
-- Photos uploaded by an earlier version stay on that server's disk and are not copied; those people upload their photo again.

-- CreateTable
CREATE TABLE "user_photo" (
    "user_id" TEXT NOT NULL,
    "bytes" BYTEA NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_photo_pkey" PRIMARY KEY ("user_id")
);

-- AddForeignKey
ALTER TABLE "user_photo" ADD CONSTRAINT "user_photo_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A 512 x 512 WebP is far below 1 MiB; an empty picture is never stored.
ALTER TABLE "user_photo" ADD CONSTRAINT "user_photo_bytes_chk" CHECK (octet_length("bytes") BETWEEN 1 AND 1048576);

-- To undo this migration (deletes every profile photo):
--   DROP TABLE "user_photo";
--   UPDATE "user" SET "photo_file" = NULL;
