-- Class materials: links that an instructor or an administrator shares with a section's registered students. This only ADDS a type and a
-- table: no existing table or row is changed, and the previous version of the application keeps working after it is applied. The
-- application also runs without this table: until it exists, materials are simply not shown (src/features/materials).

-- CreateEnum
CREATE TYPE "MaterialKind" AS ENUM ('SLIDES', 'VIDEO', 'READING', 'OTHER');

-- CreateTable
CREATE TABLE "section_material" (
    "id" TEXT NOT NULL,
    "section_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "note" TEXT,
    "kind" "MaterialKind" NOT NULL DEFAULT 'OTHER',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "section_material_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "section_material_section_id_created_at_idx" ON "section_material"("section_id", "created_at");

-- AddForeignKey
ALTER TABLE "section_material" ADD CONSTRAINT "section_material_section_id_fkey" FOREIGN KEY ("section_id") REFERENCES "section"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Rules the database holds itself, whatever the application does:
ALTER TABLE "section_material" ADD CONSTRAINT "section_material_title_chk" CHECK (char_length(btrim("title")) BETWEEN 1 AND 120 AND char_length("title") <= 120);
ALTER TABLE "section_material" ADD CONSTRAINT "section_material_note_chk" CHECK ("note" IS NULL OR (char_length(btrim("note")) >= 1 AND char_length("note") <= 300));
-- a link is always https, so a stored address can never run a script or open a local file;
ALTER TABLE "section_material" ADD CONSTRAINT "section_material_url_chk" CHECK ("url" LIKE 'https://_%' AND char_length("url") <= 2000);

-- To undo this migration (forgets every material):
--   DROP TABLE "section_material";
--   DROP TYPE "MaterialKind";
