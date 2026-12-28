/*
  Warnings:

  - You are about to drop the column `service_config` on the `plugin_installation` table. All the data in the column will be lost.
  - You are about to drop the column `refinements` on the `plugin_installation` table. All the data in the column will be lost.
  - You are about to drop the `plugin_installation_cron_job` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `plugin_installation_database` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `plugin_installation_service` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `plugin_installation_tool` table. If the table is not empty, all the data it contains will be lost.

*/
-- CreateTable
CREATE TABLE "plugin_installation_element" (
    "plugin_installation_id" TEXT NOT NULL,
    "element_type" TEXT NOT NULL,
    "element_id" TEXT NOT NULL,
    "config" JSONB NOT NULL DEFAULT '{}',

    PRIMARY KEY ("plugin_installation_id", "element_type", "element_id"),
    CONSTRAINT "plugin_installation_element_plugin_installation_id_fkey" FOREIGN KEY ("plugin_installation_id") REFERENCES "plugin_installation" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "plugin_installation_element_element_type_element_id_idx" ON "plugin_installation_element"("element_type", "element_id");

-- What a plugin names comes along, with the settings of its services. What an empty list meant, the server writes after this.
INSERT INTO "plugin_installation_element" ("plugin_installation_id", "element_type", "element_id", "config")
SELECT s."plugin_installation_id", 'service', s."service_id", COALESCE((SELECT e."value" FROM json_each(p."service_config") e WHERE e."key" = s."service_id"), '{}')
FROM "plugin_installation_service" s JOIN "plugin_installation" p ON p."id" = s."plugin_installation_id";
INSERT INTO "plugin_installation_element" ("plugin_installation_id", "element_type", "element_id") SELECT "plugin_installation_id", 'database', "database_id" FROM "plugin_installation_database";
INSERT INTO "plugin_installation_element" ("plugin_installation_id", "element_type", "element_id") SELECT "plugin_installation_id", 'cronJob', "cron_job_id" FROM "plugin_installation_cron_job";
INSERT INTO "plugin_installation_element" ("plugin_installation_id", "element_type", "element_id") SELECT "plugin_installation_id", 'externalTool', "external_tool_id" FROM "plugin_installation_tool";
INSERT OR IGNORE INTO "plugin_installation_element" ("plugin_installation_id", "element_type", "element_id", "config")
SELECT p."id", 'field', json_extract(r."value", '$.fieldId'), json_object('type', json_extract(r."value", '$.type'))
FROM "plugin_installation" p, json_each(p."refinements") r WHERE json_extract(r."value", '$.fieldId') IN (SELECT "id" FROM "field");

-- DropTable
DROP TABLE "plugin_installation_cron_job";

-- DropTable
DROP TABLE "plugin_installation_database";

-- DropTable
DROP TABLE "plugin_installation_service";

-- DropTable
DROP TABLE "plugin_installation_tool";

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
-- CreateTable
CREATE TABLE "new_plugin_installation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "project_id" TEXT NOT NULL,
    "plugin_id" TEXT NOT NULL,
    "version" TEXT NOT NULL DEFAULT '1.0.0',
    "config" JSONB NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "plugin_installation_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_plugin_installation" ("id", "project_id", "plugin_id", "version", "config", "created_at", "updated_at") SELECT "id", "project_id", "plugin_id", "version", "config", "created_at", "updated_at" FROM "plugin_installation";
DROP TABLE "plugin_installation";
ALTER TABLE "new_plugin_installation" RENAME TO "plugin_installation";
-- CreateIndex
CREATE INDEX "plugin_installation_project_id_idx" ON "plugin_installation"("project_id");
-- CreateIndex
CREATE UNIQUE INDEX "plugin_installation_project_id_plugin_id_key" ON "plugin_installation"("project_id", "plugin_id");
PRAGMA foreign_key_check;
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
