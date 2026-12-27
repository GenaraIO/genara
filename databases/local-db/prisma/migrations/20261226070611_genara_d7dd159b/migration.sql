-- CreateTable
CREATE TABLE "project_slug" (
    "project_id" TEXT NOT NULL PRIMARY KEY,
    "slug" TEXT NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "project_slug_slug_key" ON "project_slug"("slug");
