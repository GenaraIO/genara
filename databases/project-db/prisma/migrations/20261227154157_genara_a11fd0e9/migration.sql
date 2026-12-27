-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
-- A row means "installed": what was switched off goes, its lists first, since no cascade runs while the foreign keys are off.
DELETE FROM "plugin_installation_cron_job" WHERE "plugin_installation_id" IN (SELECT "id" FROM "plugin_installation" WHERE NOT "enabled");
DELETE FROM "plugin_installation_database" WHERE "plugin_installation_id" IN (SELECT "id" FROM "plugin_installation" WHERE NOT "enabled");
DELETE FROM "plugin_installation_service" WHERE "plugin_installation_id" IN (SELECT "id" FROM "plugin_installation" WHERE NOT "enabled");
DELETE FROM "plugin_installation_tool" WHERE "plugin_installation_id" IN (SELECT "id" FROM "plugin_installation" WHERE NOT "enabled");
DELETE FROM "plugin_installation" WHERE NOT "enabled";
-- CreateTable
CREATE TABLE "new_plugin_installation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "project_id" TEXT NOT NULL,
    "plugin_id" TEXT NOT NULL,
    "version" TEXT NOT NULL DEFAULT '1.0.0',
    "config" JSONB NOT NULL,
    "service_config" JSONB NOT NULL DEFAULT '{}',
    "refinements" JSONB NOT NULL DEFAULT '[]',
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "plugin_installation_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_plugin_installation" ("id", "project_id", "plugin_id", "version", "config", "service_config", "refinements", "created_at", "updated_at") SELECT "id", "project_id", "plugin_id", "version", "config", "service_config", "refinements", "created_at", "updated_at" FROM "plugin_installation";
DROP TABLE "plugin_installation";
ALTER TABLE "new_plugin_installation" RENAME TO "plugin_installation";
-- CreateIndex
CREATE INDEX "plugin_installation_project_id_idx" ON "plugin_installation"("project_id");
-- CreateIndex
CREATE UNIQUE INDEX "plugin_installation_project_id_plugin_id_key" ON "plugin_installation"("project_id", "plugin_id");
PRAGMA foreign_key_check;
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
