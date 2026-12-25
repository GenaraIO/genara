-- CreateTable
CREATE TABLE "actor" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "project_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "identity_kind" TEXT NOT NULL,
    "role" TEXT,
    "created_at" DATETIME NOT NULL,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "actor_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "actor_project_id_name_key" ON "actor"("project_id", "name");

-- CreateTable
CREATE TABLE "connection" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "project_id" TEXT NOT NULL,
    "from_type" TEXT NOT NULL,
    "from_id" TEXT NOT NULL,
    "from_endpoint_key" TEXT,
    "to_type" TEXT NOT NULL,
    "to_id" TEXT NOT NULL,
    "to_endpoint_key" TEXT,
    "access" TEXT,
    "created_at" DATETIME NOT NULL,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "connection_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "connection_project_id_idx" ON "connection"("project_id");

-- CreateTable
CREATE TABLE "workload" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "project_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "service_ids" JSONB NOT NULL DEFAULT '[]',
    "created_at" DATETIME NOT NULL,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "workload_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "workload_project_id_name_key" ON "workload"("project_id", "name");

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
    "deny_all" BOOLEAN NOT NULL DEFAULT false,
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
-- CreateTable
CREATE TABLE "new_flow" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "project_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "nodes" JSONB NOT NULL DEFAULT '{}',
    "edges" JSONB NOT NULL DEFAULT '{}',
    "canvas_version" INTEGER NOT NULL DEFAULT 0,
    "created_at" DATETIME NOT NULL,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "flow_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_flow" ("id", "project_id", "name", "description", "nodes", "edges", "canvas_version", "created_at", "updated_at") SELECT "id", "project_id", "name", "description", "elements", "connectors", "canvas_version", "created_at", "updated_at" FROM "workflow";
DROP TABLE "workflow";
ALTER TABLE "new_flow" RENAME TO "flow";
-- CreateIndex
CREATE UNIQUE INDEX "flow_project_id_name_key" ON "flow"("project_id", "name");
-- CreateTable
CREATE TABLE "new_service_function" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "project_id" TEXT NOT NULL,
    "service_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "input_data_type_id" TEXT,
    "output_data_type_id" TEXT,
    "created_at" DATETIME NOT NULL,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "service_function_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "service_function_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "service" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "service_function_input_data_type_id_fkey" FOREIGN KEY ("input_data_type_id") REFERENCES "data_type" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "service_function_output_data_type_id_fkey" FOREIGN KEY ("output_data_type_id") REFERENCES "data_type" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_service_function" ("id", "project_id", "service_id", "name", "description", "created_at", "updated_at") SELECT "id", "project_id", "service_id", "name", "description", "created_at", "updated_at" FROM "process";
DROP TABLE "process";
ALTER TABLE "new_service_function" RENAME TO "service_function";
-- CreateIndex
CREATE INDEX "service_function_service_id_idx" ON "service_function"("service_id");
-- CreateIndex
CREATE INDEX "service_function_input_data_type_id_idx" ON "service_function"("input_data_type_id");
-- CreateIndex
CREATE INDEX "service_function_output_data_type_id_idx" ON "service_function"("output_data_type_id");
-- CreateIndex
CREATE UNIQUE INDEX "service_function_project_id_name_key" ON "service_function"("project_id", "name");
PRAGMA foreign_key_check;
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
