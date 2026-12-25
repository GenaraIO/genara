-- CreateTable
CREATE TABLE "relation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "project_id" TEXT NOT NULL,
    "service_id" TEXT NOT NULL,
    "description" TEXT,
    "from_data_type_id" TEXT NOT NULL,
    "from_field_name" TEXT NOT NULL,
    "from_optional" BOOLEAN NOT NULL DEFAULT false,
    "to_data_type_id" TEXT NOT NULL,
    "to_field_name" TEXT NOT NULL,
    "to_optional" BOOLEAN NOT NULL DEFAULT false,
    "cardinality" TEXT NOT NULL,
    "on_delete" TEXT,
    "created_at" DATETIME NOT NULL,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "relation_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "relation_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "service" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "relation_from_data_type_id_fkey" FOREIGN KEY ("from_data_type_id") REFERENCES "data_type" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "relation_to_data_type_id_fkey" FOREIGN KEY ("to_data_type_id") REFERENCES "data_type" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "relation_service_id_idx" ON "relation"("service_id");

-- CreateIndex
CREATE INDEX "relation_from_data_type_id_idx" ON "relation"("from_data_type_id");

-- CreateIndex
CREATE INDEX "relation_to_data_type_id_idx" ON "relation"("to_data_type_id");

-- CreateIndex
CREATE INDEX "relation_project_id_idx" ON "relation"("project_id");

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
-- CreateTable
CREATE TABLE "new_endpoint_response_association" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "project_id" TEXT NOT NULL,
    "http_status_code" INTEGER NOT NULL,
    "endpoint_id" TEXT NOT NULL,
    "data_type_id" TEXT,
    "is_predefined_data_type" BOOLEAN NOT NULL DEFAULT false,
    "is_array" BOOLEAN NOT NULL DEFAULT false,
    "created_at" DATETIME NOT NULL,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "endpoint_response_association_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "endpoint_response_association_endpoint_id_fkey" FOREIGN KEY ("endpoint_id") REFERENCES "endpoint" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_endpoint_response_association" ("id", "project_id", "http_status_code", "endpoint_id", "data_type_id", "is_array", "created_at", "updated_at") SELECT "id", "project_id", "http_status_code", "endpoint_id", "data_type_id", "is_array", "created_at", "updated_at" FROM "endpoint_response_association";
DROP TABLE "endpoint_response_association";
ALTER TABLE "new_endpoint_response_association" RENAME TO "endpoint_response_association";
-- CreateIndex
CREATE INDEX "endpoint_response_association_project_id_idx" ON "endpoint_response_association"("project_id");
-- CreateIndex
CREATE INDEX "endpoint_response_association_endpoint_id_idx" ON "endpoint_response_association"("endpoint_id");
-- CreateIndex
CREATE INDEX "endpoint_response_association_data_type_id_idx" ON "endpoint_response_association"("data_type_id");
-- CreateTable
CREATE TABLE "new_project" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "architecture" TEXT NOT NULL DEFAULT 'microservice',
    "tags" JSONB NOT NULL DEFAULT '[]',
    "folder_path" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL,
    "updated_at" DATETIME NOT NULL,
    "deleted_at" DATETIME
);
INSERT INTO "new_project" ("id", "name", "slug", "description", "architecture", "folder_path", "created_at", "updated_at", "deleted_at") SELECT "id", "name", "slug", "description", "architecture", "folder_path", "created_at", "updated_at", "deleted_at" FROM "project";
DROP TABLE "project";
ALTER TABLE "new_project" RENAME TO "project";
-- CreateIndex
CREATE UNIQUE INDEX "project_slug_key" ON "project"("slug");
PRAGMA foreign_key_check;
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
