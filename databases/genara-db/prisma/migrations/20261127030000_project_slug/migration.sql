ALTER TABLE "project" ADD COLUMN "slug" TEXT NOT NULL DEFAULT '';
UPDATE "project" SET "slug" = "id" WHERE "slug" = '';
CREATE UNIQUE INDEX "project_slug_key" ON "project"("slug");
