-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
-- CreateTable
CREATE TABLE "new_endpoint" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "project_id" TEXT NOT NULL,
    "service_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "description" TEXT,
    "query_param_datatype_id" TEXT,
    "path_param_datatype_id" TEXT,
    "body_datatype_id" TEXT,
    "header_datatype_id" TEXT,
    "form_datatype_id" TEXT,
    "created_at" DATETIME NOT NULL,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "endpoint_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "endpoint_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "service" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "endpoint_body_datatype_id_fkey" FOREIGN KEY ("body_datatype_id") REFERENCES "data_type" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_endpoint" ("id", "project_id", "service_id", "name", "method", "path", "description", "query_param_datatype_id", "path_param_datatype_id", "body_datatype_id", "header_datatype_id", "form_datatype_id", "created_at", "updated_at") SELECT "id", "project_id", "service_id", "name", "method", "path", "description", "query_param_datatype_id", "path_param_datatype_id", "body_datatype_id", "header_datatype_id", "form_datatype_id", "created_at", "updated_at" FROM "endpoint";
DROP TABLE "endpoint";
ALTER TABLE "new_endpoint" RENAME TO "endpoint";
-- CreateIndex
CREATE INDEX "endpoint_project_id_idx" ON "endpoint"("project_id");
-- CreateIndex
CREATE INDEX "endpoint_body_datatype_id_idx" ON "endpoint"("body_datatype_id");
-- CreateIndex
CREATE UNIQUE INDEX "endpoint_service_id_method_path_key" ON "endpoint"("service_id", "method", "path");
PRAGMA foreign_key_check;
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
