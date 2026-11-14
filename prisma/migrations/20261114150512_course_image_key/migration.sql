-- NULL means the course uses its automatic fallback poster.
ALTER TABLE "course"
ADD COLUMN "image_key" TEXT;

ALTER TABLE "course"
ADD CONSTRAINT "course_image_key_format_chk"
CHECK (
  "image_key" IS NULL OR (
    "image_key" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    AND length("image_key") <= 40
  )
);
