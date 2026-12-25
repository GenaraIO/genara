-- DropTable
DROP TABLE "entity_version";

-- DropTable
DROP TABLE "local_plugin";

-- DropTable
DROP TABLE "project_git_target";

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
-- CreateTable
CREATE TABLE "new_project" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "architecture" TEXT NOT NULL DEFAULT 'microservice',
    "tags" JSONB NOT NULL DEFAULT '[]',
    "created_at" DATETIME NOT NULL,
    "updated_at" DATETIME NOT NULL,
    "deleted_at" DATETIME
);
INSERT INTO "new_project" ("id", "name", "slug", "description", "architecture", "tags", "created_at", "updated_at", "deleted_at") SELECT "id", "name", "slug", "description", "architecture", "tags", "created_at", "updated_at", "deleted_at" FROM "project";
DROP TABLE "project";
ALTER TABLE "new_project" RENAME TO "project";
-- CreateIndex
CREATE UNIQUE INDEX "project_slug_key" ON "project"("slug");
PRAGMA foreign_key_check;
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
