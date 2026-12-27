-- DropTable
DROP TABLE "relation";

-- CreateTable
CREATE TABLE "plugin_installation_cron_job" (
    "plugin_installation_id" TEXT NOT NULL,
    "cron_job_id" TEXT NOT NULL,

    PRIMARY KEY ("plugin_installation_id", "cron_job_id"),
    CONSTRAINT "plugin_installation_cron_job_plugin_installation_id_fkey" FOREIGN KEY ("plugin_installation_id") REFERENCES "plugin_installation" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "plugin_installation_cron_job_cron_job_id_fkey" FOREIGN KEY ("cron_job_id") REFERENCES "cron_job" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "plugin_installation_cron_job_cron_job_id_idx" ON "plugin_installation_cron_job"("cron_job_id");

-- CreateTable
CREATE TABLE "plugin_installation_database" (
    "plugin_installation_id" TEXT NOT NULL,
    "database_id" TEXT NOT NULL,

    PRIMARY KEY ("plugin_installation_id", "database_id"),
    CONSTRAINT "plugin_installation_database_plugin_installation_id_fkey" FOREIGN KEY ("plugin_installation_id") REFERENCES "plugin_installation" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "plugin_installation_database_database_id_fkey" FOREIGN KEY ("database_id") REFERENCES "database" ("id") ON DELETE NO ACTION ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "plugin_installation_database_database_id_idx" ON "plugin_installation_database"("database_id");

-- CreateTable
CREATE TABLE "plugin_installation_service" (
    "plugin_installation_id" TEXT NOT NULL,
    "service_id" TEXT NOT NULL,

    PRIMARY KEY ("plugin_installation_id", "service_id"),
    CONSTRAINT "plugin_installation_service_plugin_installation_id_fkey" FOREIGN KEY ("plugin_installation_id") REFERENCES "plugin_installation" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "plugin_installation_service_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "service" ("id") ON DELETE NO ACTION ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "plugin_installation_service_service_id_idx" ON "plugin_installation_service"("service_id");

-- CreateTable
CREATE TABLE "plugin_installation_tool" (
    "plugin_installation_id" TEXT NOT NULL,
    "external_tool_id" TEXT NOT NULL,

    PRIMARY KEY ("plugin_installation_id", "external_tool_id"),
    CONSTRAINT "plugin_installation_tool_plugin_installation_id_fkey" FOREIGN KEY ("plugin_installation_id") REFERENCES "plugin_installation" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "plugin_installation_tool_external_tool_id_fkey" FOREIGN KEY ("external_tool_id") REFERENCES "external_tool" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "plugin_installation_tool_external_tool_id_idx" ON "plugin_installation_tool"("external_tool_id");

-- CreateTable
CREATE TABLE "project_tag" (
    "project_id" TEXT NOT NULL,
    "tag" TEXT NOT NULL,

    PRIMARY KEY ("project_id", "tag"),
    CONSTRAINT "project_tag_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "project_tag_tag_idx" ON "project_tag"("tag");

-- CreateTable
CREATE TABLE "rule_set_suggestion" (
    "rule_set_id" TEXT NOT NULL,
    "field_name" TEXT NOT NULL,

    PRIMARY KEY ("rule_set_id", "field_name"),
    CONSTRAINT "rule_set_suggestion_rule_set_id_fkey" FOREIGN KEY ("rule_set_id") REFERENCES "rule_set" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "rule_set_suggestion_field_name_idx" ON "rule_set_suggestion"("field_name");

-- CreateTable
CREATE TABLE "workload_service" (
    "workload_id" TEXT NOT NULL,
    "service_id" TEXT NOT NULL,

    PRIMARY KEY ("workload_id", "service_id"),
    CONSTRAINT "workload_service_workload_id_fkey" FOREIGN KEY ("workload_id") REFERENCES "workload" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "workload_service_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "service" ("id") ON DELETE NO ACTION ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "workload_service_service_id_idx" ON "workload_service"("service_id");

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;

-- What the lists held moves into the new tables before their columns go; an id that names nothing any more stays behind.
INSERT INTO "plugin_installation_service" ("plugin_installation_id", "service_id")
SELECT DISTINCT p."id", s."id" FROM "plugin_installation" p, json_each(CASE WHEN json_valid(p."service_ids") THEN p."service_ids" ELSE '[]' END) j JOIN "service" s ON s."id" = j."value" AND s."project_id" = p."project_id";
INSERT INTO "plugin_installation_database" ("plugin_installation_id", "database_id")
SELECT DISTINCT p."id", d."id" FROM "plugin_installation" p, json_each(CASE WHEN json_valid(p."database_ids") THEN p."database_ids" ELSE '[]' END) j JOIN "database" d ON d."id" = j."value" AND d."project_id" = p."project_id";
INSERT INTO "plugin_installation_cron_job" ("plugin_installation_id", "cron_job_id")
SELECT DISTINCT p."id", c."id" FROM "plugin_installation" p, json_each(CASE WHEN json_valid(p."cron_job_ids") THEN p."cron_job_ids" ELSE '[]' END) j JOIN "cron_job" c ON c."id" = j."value" AND c."project_id" = p."project_id";
INSERT INTO "plugin_installation_tool" ("plugin_installation_id", "external_tool_id")
SELECT DISTINCT p."id", t."id" FROM "plugin_installation" p, json_each(CASE WHEN json_valid(p."tool_ids") THEN p."tool_ids" ELSE '[]' END) j JOIN "external_tool" t ON t."id" = j."value" AND t."project_id" = p."project_id";
INSERT INTO "project_tag" ("project_id", "tag")
SELECT DISTINCT p."id", j."value" FROM "project" p, json_each(CASE WHEN json_valid(p."tags") THEN p."tags" ELSE '[]' END) j WHERE j."type" = 'text' AND j."value" <> '';
INSERT INTO "rule_set_suggestion" ("rule_set_id", "field_name")
SELECT DISTINCT r."id", j."value" FROM "rule_set" r, json_each(CASE WHEN json_valid(r."suggest_for") THEN r."suggest_for" ELSE '[]' END) j WHERE j."type" = 'text' AND j."value" <> '';
INSERT INTO "workload_service" ("workload_id", "service_id")
SELECT DISTINCT w."id", s."id" FROM "workload" w, json_each(CASE WHEN json_valid(w."service_ids") THEN w."service_ids" ELSE '[]' END) j JOIN "service" s ON s."id" = j."value" AND s."project_id" = w."project_id";

-- No row means "every service" and "every database": a plugin whose chosen ones are all gone is switched off, not widened.
UPDATE "plugin_installation" SET "enabled" = false
WHERE (EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid("plugin_installation"."service_ids") THEN "plugin_installation"."service_ids" ELSE '[]' END)) AND "id" NOT IN (SELECT "plugin_installation_id" FROM "plugin_installation_service"))
   OR (EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid("plugin_installation"."database_ids") THEN "plugin_installation"."database_ids" ELSE '[]' END)) AND "id" NOT IN (SELECT "plugin_installation_id" FROM "plugin_installation_database"));
-- A workload goes with its last service.
DELETE FROM "workload" WHERE "id" NOT IN (SELECT "workload_id" FROM "workload_service");

-- The new foreign keys and value lists take no leftovers: a type or rule set that is gone, an architecture or engine option nobody knows.
UPDATE "endpoint" SET "query_param_datatype_id" = NULL WHERE "query_param_datatype_id" NOT IN (SELECT "id" FROM "data_type");
UPDATE "endpoint" SET "path_param_datatype_id" = NULL WHERE "path_param_datatype_id" NOT IN (SELECT "id" FROM "data_type");
UPDATE "endpoint" SET "header_datatype_id" = NULL WHERE "header_datatype_id" NOT IN (SELECT "id" FROM "data_type");
UPDATE "endpoint" SET "form_datatype_id" = NULL WHERE "form_datatype_id" NOT IN (SELECT "id" FROM "data_type");
UPDATE "field" SET "rule_set_id" = NULL WHERE "rule_set_id" NOT IN (SELECT "id" FROM "rule_set");
UPDATE "project" SET "architecture" = 'microservice' WHERE "architecture" NOT IN ('microservice', 'monolith', 'serverless', 'event-driven');
UPDATE "database" SET "validation" = NULL WHERE "validation" NOT IN ('strict', 'warn', 'off');

-- CreateTable
CREATE TABLE "new_actor" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "project_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "identity" TEXT NOT NULL,
    "role" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "actor_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_actor" ("id", "project_id", "name", "description", "identity", "role", "created_at", "updated_at") SELECT "id", "project_id", "name", "description", "identity_kind", "role", "created_at", "updated_at" FROM "actor";
DROP TABLE "actor";
ALTER TABLE "new_actor" RENAME TO "actor";
-- CreateIndex
CREATE UNIQUE INDEX "actor_project_id_name_key" ON "actor"("project_id", "name");
-- CreateTable
CREATE TABLE "new_connection" (
    "project_id" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "from_type" TEXT NOT NULL,
    "from_id" TEXT NOT NULL,
    "from_endpoint_key" TEXT,
    "to_type" TEXT NOT NULL,
    "to_id" TEXT NOT NULL,
    "to_endpoint_key" TEXT,
    "access" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,

    PRIMARY KEY ("project_id", "id"),
    CONSTRAINT "connection_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_connection" ("project_id", "id", "from_type", "from_id", "from_endpoint_key", "to_type", "to_id", "to_endpoint_key", "access", "created_at", "updated_at") SELECT "project_id", "id", "from_type", "from_id", "from_endpoint_key", "to_type", "to_id", "to_endpoint_key", "access", "created_at", "updated_at" FROM "connection";
DROP TABLE "connection";
ALTER TABLE "new_connection" RENAME TO "connection";
-- CreateIndex
CREATE INDEX "connection_project_id_from_id_idx" ON "connection"("project_id", "from_id");
-- CreateIndex
CREATE INDEX "connection_project_id_to_id_idx" ON "connection"("project_id", "to_id");
-- CreateTable
CREATE TABLE "new_cron_job" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "project_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "schedule" TEXT NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'UTC',
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "cron_job_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_cron_job" ("id", "project_id", "name", "description", "schedule", "timezone", "created_at", "updated_at") SELECT "id", "project_id", "name", "description", "schedule", "timezone", "created_at", "updated_at" FROM "cron_job";
DROP TABLE "cron_job";
ALTER TABLE "new_cron_job" RENAME TO "cron_job";
-- CreateIndex
CREATE INDEX "cron_job_project_id_idx" ON "cron_job"("project_id");
-- CreateIndex
CREATE UNIQUE INDEX "cron_job_project_id_name_key" ON "cron_job"("project_id", "name");
-- CreateTable
CREATE TABLE "new_data_type" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "project_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "declaration_style" TEXT,
    "declaration_style_plugin" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "data_type_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_data_type" ("id", "project_id", "name", "description", "declaration_style", "declaration_style_plugin", "created_at", "updated_at") SELECT "id", "project_id", "name", "description", "declaration_style", "declaration_style_plugin", "created_at", "updated_at" FROM "data_type";
DROP TABLE "data_type";
ALTER TABLE "new_data_type" RENAME TO "data_type";
-- CreateIndex
CREATE UNIQUE INDEX "data_type_project_id_name_key" ON "data_type"("project_id", "name");
-- CreateTable
CREATE TABLE "new_database" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "project_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "engine" TEXT NOT NULL DEFAULT 'postgresql',
    "kind" TEXT NOT NULL DEFAULT 'relational' CHECK ("kind" IN ('relational', 'collection', 'keyvalue', 'vector')),
    "validation" TEXT CHECK ("validation" IN ('strict', 'warn', 'off')),
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "database_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_database" ("id", "project_id", "name", "description", "engine", "kind", "validation", "created_at", "updated_at") SELECT "id", "project_id", "name", "description", "engine", "kind", "validation", "created_at", "updated_at" FROM "database";
DROP TABLE "database";
ALTER TABLE "new_database" RENAME TO "database";
-- CreateIndex
CREATE INDEX "database_project_id_idx" ON "database"("project_id");
-- CreateIndex
CREATE UNIQUE INDEX "database_project_id_name_key" ON "database"("project_id", "name");
-- CreateTable
CREATE TABLE "new_database_collection" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "project_id" TEXT NOT NULL,
    "database_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "data_type_id" TEXT,
    "timestamps" BOOLEAN NOT NULL DEFAULT true,
    "fields" JSONB NOT NULL,
    "indexes" JSONB NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "database_collection_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "database_collection_database_id_fkey" FOREIGN KEY ("database_id") REFERENCES "database" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_database_collection" ("id", "project_id", "database_id", "name", "description", "data_type_id", "timestamps", "fields", "indexes", "created_at", "updated_at") SELECT "id", "project_id", "database_id", "name", "description", "data_type_id", "timestamps", "fields", "indexes", "created_at", "updated_at" FROM "database_collection";
DROP TABLE "database_collection";
ALTER TABLE "new_database_collection" RENAME TO "database_collection";
-- CreateIndex
CREATE INDEX "database_collection_project_id_idx" ON "database_collection"("project_id");
-- CreateIndex
CREATE UNIQUE INDEX "database_collection_database_id_name_key" ON "database_collection"("database_id", "name");
-- CreateTable
CREATE TABLE "new_database_table" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "project_id" TEXT NOT NULL,
    "database_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "columns" JSONB NOT NULL,
    "foreign_keys" JSONB NOT NULL,
    "indexes" JSONB NOT NULL DEFAULT '[]',
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "database_table_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "database_table_database_id_fkey" FOREIGN KEY ("database_id") REFERENCES "database" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_database_table" ("id", "project_id", "database_id", "name", "description", "columns", "foreign_keys", "indexes", "created_at", "updated_at") SELECT "id", "project_id", "database_id", "name", "description", "columns", "foreign_keys", "indexes", "created_at", "updated_at" FROM "database_table";
DROP TABLE "database_table";
ALTER TABLE "new_database_table" RENAME TO "database_table";
-- CreateIndex
CREATE INDEX "database_table_project_id_idx" ON "database_table"("project_id");
-- CreateIndex
CREATE UNIQUE INDEX "database_table_database_id_name_key" ON "database_table"("database_id", "name");
-- CreateTable
CREATE TABLE "new_derivation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "project_id" TEXT NOT NULL,
    "data_type_id" TEXT NOT NULL,
    "base_data_type_id" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "derivation_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "derivation_data_type_id_fkey" FOREIGN KEY ("data_type_id") REFERENCES "data_type" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "derivation_base_data_type_id_fkey" FOREIGN KEY ("base_data_type_id") REFERENCES "data_type" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_derivation" ("id", "project_id", "data_type_id", "base_data_type_id", "position", "created_at", "updated_at") SELECT "id", "project_id", "data_type_id", "base_data_type_id", "position", "created_at", "updated_at" FROM "derivation";
DROP TABLE "derivation";
ALTER TABLE "new_derivation" RENAME TO "derivation";
-- CreateIndex
CREATE INDEX "derivation_project_id_idx" ON "derivation"("project_id");
-- CreateIndex
CREATE INDEX "derivation_base_data_type_id_idx" ON "derivation"("base_data_type_id");
-- CreateIndex
CREATE UNIQUE INDEX "derivation_data_type_id_base_data_type_id_key" ON "derivation"("data_type_id", "base_data_type_id");
-- CreateTable
CREATE TABLE "new_endpoint" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "project_id" TEXT NOT NULL,
    "service_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "method" TEXT NOT NULL CHECK ("method" IN ('GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS', 'HEAD')),
    "path" TEXT NOT NULL,
    "description" TEXT,
    "query_param_datatype_id" TEXT,
    "path_param_datatype_id" TEXT,
    "body_datatype_id" TEXT,
    "header_datatype_id" TEXT,
    "form_datatype_id" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "endpoint_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "endpoint_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "service" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "endpoint_body_datatype_id_fkey" FOREIGN KEY ("body_datatype_id") REFERENCES "data_type" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "endpoint_query_param_datatype_id_fkey" FOREIGN KEY ("query_param_datatype_id") REFERENCES "data_type" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "endpoint_path_param_datatype_id_fkey" FOREIGN KEY ("path_param_datatype_id") REFERENCES "data_type" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "endpoint_header_datatype_id_fkey" FOREIGN KEY ("header_datatype_id") REFERENCES "data_type" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "endpoint_form_datatype_id_fkey" FOREIGN KEY ("form_datatype_id") REFERENCES "data_type" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_endpoint" ("id", "project_id", "service_id", "name", "method", "path", "description", "query_param_datatype_id", "path_param_datatype_id", "body_datatype_id", "header_datatype_id", "form_datatype_id", "created_at", "updated_at") SELECT "id", "project_id", "service_id", "name", "method", "path", "description", "query_param_datatype_id", "path_param_datatype_id", "body_datatype_id", "header_datatype_id", "form_datatype_id", "created_at", "updated_at" FROM "endpoint";
DROP TABLE "endpoint";
ALTER TABLE "new_endpoint" RENAME TO "endpoint";
-- CreateIndex
CREATE INDEX "endpoint_project_id_idx" ON "endpoint"("project_id");
-- CreateIndex
CREATE INDEX "endpoint_query_param_datatype_id_idx" ON "endpoint"("query_param_datatype_id");
-- CreateIndex
CREATE INDEX "endpoint_path_param_datatype_id_idx" ON "endpoint"("path_param_datatype_id");
-- CreateIndex
CREATE INDEX "endpoint_body_datatype_id_idx" ON "endpoint"("body_datatype_id");
-- CreateIndex
CREATE INDEX "endpoint_header_datatype_id_idx" ON "endpoint"("header_datatype_id");
-- CreateIndex
CREATE INDEX "endpoint_form_datatype_id_idx" ON "endpoint"("form_datatype_id");
-- CreateIndex
CREATE UNIQUE INDEX "endpoint_service_id_method_path_key" ON "endpoint"("service_id", "method", "path");
-- CreateTable
CREATE TABLE "new_endpoint_response_association" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "project_id" TEXT NOT NULL,
    "http_status_code" INTEGER NOT NULL,
    "endpoint_id" TEXT NOT NULL,
    "data_type_id" TEXT,
    "is_predefined_data_type" BOOLEAN NOT NULL DEFAULT false,
    "is_array" BOOLEAN NOT NULL DEFAULT false,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "endpoint_response_association_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "endpoint_response_association_endpoint_id_fkey" FOREIGN KEY ("endpoint_id") REFERENCES "endpoint" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_endpoint_response_association" ("id", "project_id", "http_status_code", "endpoint_id", "data_type_id", "is_predefined_data_type", "is_array", "created_at", "updated_at") SELECT "id", "project_id", "http_status_code", "endpoint_id", "data_type_id", "is_predefined_data_type", "is_array", "created_at", "updated_at" FROM "endpoint_response_association";
DROP TABLE "endpoint_response_association";
ALTER TABLE "new_endpoint_response_association" RENAME TO "endpoint_response_association";
-- CreateIndex
CREATE INDEX "endpoint_response_association_data_type_id_idx" ON "endpoint_response_association"("data_type_id");
-- CreateIndex
CREATE INDEX "endpoint_response_association_endpoint_id_idx" ON "endpoint_response_association"("endpoint_id");
-- CreateIndex
CREATE INDEX "endpoint_response_association_project_id_idx" ON "endpoint_response_association"("project_id");
-- CreateTable
CREATE TABLE "new_enum_definition" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "project_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "kind" TEXT NOT NULL CHECK ("kind" IN ('string', 'number')),
    "members" JSONB NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "enum_definition_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_enum_definition" ("id", "project_id", "name", "description", "kind", "members", "created_at", "updated_at") SELECT "id", "project_id", "name", "description", "kind", "members", "created_at", "updated_at" FROM "enum_definition";
DROP TABLE "enum_definition";
ALTER TABLE "new_enum_definition" RENAME TO "enum_definition";
-- CreateIndex
CREATE INDEX "enum_definition_project_id_idx" ON "enum_definition"("project_id");
-- CreateIndex
CREATE UNIQUE INDEX "enum_definition_project_id_name_key" ON "enum_definition"("project_id", "name");
-- CreateTable
CREATE TABLE "new_environment_variables" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "project_id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "value" TEXT,
    "kind" TEXT NOT NULL DEFAULT 'plaintext' CHECK ("kind" IN ('plaintext', 'masked', 'secret', 'file')),
    "masked" BOOLEAN NOT NULL DEFAULT false,
    "file_name" TEXT,
    "applies_to_future_services" BOOLEAN NOT NULL DEFAULT true,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "environment_variables_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_environment_variables" ("id", "project_id", "key", "value", "kind", "masked", "file_name", "applies_to_future_services", "created_at", "updated_at") SELECT "id", "project_id", "key", "value", "kind", "masked", "file_name", "applies_to_future_services", "created_at", "updated_at" FROM "environment_variables";
DROP TABLE "environment_variables";
ALTER TABLE "new_environment_variables" RENAME TO "environment_variables";
-- CreateIndex
CREATE INDEX "environment_variables_project_id_idx" ON "environment_variables"("project_id");
-- CreateIndex
CREATE UNIQUE INDEX "environment_variables_project_id_key_key" ON "environment_variables"("project_id", "key");
-- CreateTable
CREATE TABLE "new_event" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "project_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "payload_data_type_id" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "event_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "event_payload_data_type_id_fkey" FOREIGN KEY ("payload_data_type_id") REFERENCES "data_type" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_event" ("id", "project_id", "name", "description", "payload_data_type_id", "created_at", "updated_at") SELECT "id", "project_id", "name", "description", "payload_data_type_id", "created_at", "updated_at" FROM "event";
DROP TABLE "event";
ALTER TABLE "new_event" RENAME TO "event";
-- CreateIndex
CREATE INDEX "event_project_id_idx" ON "event"("project_id");
-- CreateIndex
CREATE INDEX "event_payload_data_type_id_idx" ON "event"("payload_data_type_id");
-- CreateIndex
CREATE UNIQUE INDEX "event_project_id_name_key" ON "event"("project_id", "name");
-- CreateTable
CREATE TABLE "new_external_tool" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "project_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "external_tool_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_external_tool" ("id", "project_id", "name", "description", "created_at", "updated_at") SELECT "id", "project_id", "name", "description", "created_at", "updated_at" FROM "external_tool";
DROP TABLE "external_tool";
ALTER TABLE "new_external_tool" RENAME TO "external_tool";
-- CreateIndex
CREATE INDEX "external_tool_project_id_idx" ON "external_tool"("project_id");
-- CreateIndex
CREATE UNIQUE INDEX "external_tool_project_id_name_key" ON "external_tool"("project_id", "name");
-- CreateTable
CREATE TABLE "new_field" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "project_id" TEXT NOT NULL,
    "parent_data_type_id" TEXT NOT NULL,
    "data_type_id" TEXT NOT NULL,
    "is_predefined_data_type" BOOLEAN NOT NULL DEFAULT false,
    "data_type_plugin" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "is_required" BOOLEAN NOT NULL DEFAULT false,
    "is_nullable" BOOLEAN NOT NULL DEFAULT false,
    "is_array" BOOLEAN NOT NULL DEFAULT false,
    "constraints" JSONB,
    "enum_id" TEXT,
    "enum_values" JSONB,
    "rule_set_id" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "field_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "field_parent_data_type_id_fkey" FOREIGN KEY ("parent_data_type_id") REFERENCES "data_type" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "field_rule_set_id_fkey" FOREIGN KEY ("rule_set_id") REFERENCES "rule_set" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_field" ("id", "project_id", "parent_data_type_id", "data_type_id", "is_predefined_data_type", "data_type_plugin", "name", "description", "is_required", "is_nullable", "is_array", "constraints", "enum_id", "enum_values", "rule_set_id", "created_at", "updated_at") SELECT "id", "project_id", "parent_data_type_id", "data_type_id", "is_predefined_data_type", "data_type_plugin", "name", "description", "is_required", "is_nullable", "is_array", "constraints", "enum_id", "enum_values", "rule_set_id", "created_at", "updated_at" FROM "field";
DROP TABLE "field";
ALTER TABLE "new_field" RENAME TO "field";
-- CreateIndex
CREATE INDEX "field_data_type_id_idx" ON "field"("data_type_id");
-- CreateIndex
CREATE INDEX "field_project_id_idx" ON "field"("project_id");
-- CreateIndex
CREATE INDEX "field_rule_set_id_idx" ON "field"("rule_set_id");
-- CreateIndex
CREATE UNIQUE INDEX "field_parent_data_type_id_name_key" ON "field"("parent_data_type_id", "name");
-- CreateTable
CREATE TABLE "new_flow" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "project_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "nodes" JSONB NOT NULL DEFAULT '{}',
    "edges" JSONB NOT NULL DEFAULT '{}',
    "canvas_version" INTEGER NOT NULL DEFAULT 0,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "flow_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_flow" ("id", "project_id", "name", "description", "nodes", "edges", "canvas_version", "created_at", "updated_at") SELECT "id", "project_id", "name", "description", "nodes", "edges", "canvas_version", "created_at", "updated_at" FROM "flow";
DROP TABLE "flow";
ALTER TABLE "new_flow" RENAME TO "flow";
-- CreateIndex
CREATE UNIQUE INDEX "flow_project_id_name_key" ON "flow"("project_id", "name");
-- CreateTable
CREATE TABLE "new_plugin_installation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "project_id" TEXT NOT NULL,
    "plugin_id" TEXT NOT NULL,
    "version" TEXT NOT NULL DEFAULT '1.0.0',
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "config" JSONB NOT NULL,
    "service_config" JSONB NOT NULL DEFAULT '{}',
    "refinements" JSONB NOT NULL DEFAULT '[]',
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "plugin_installation_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_plugin_installation" ("id", "project_id", "plugin_id", "version", "enabled", "config", "service_config", "refinements", "created_at", "updated_at") SELECT "id", "project_id", "plugin_id", "version", "enabled", "config", "service_config", "refinements", "created_at", "updated_at" FROM "plugin_installation";
DROP TABLE "plugin_installation";
ALTER TABLE "new_plugin_installation" RENAME TO "plugin_installation";
-- CreateIndex
CREATE INDEX "plugin_installation_project_id_idx" ON "plugin_installation"("project_id");
-- CreateIndex
CREATE UNIQUE INDEX "plugin_installation_project_id_plugin_id_key" ON "plugin_installation"("project_id", "plugin_id");
-- CreateTable
CREATE TABLE "new_predefined_data_type" (
    "name" TEXT NOT NULL PRIMARY KEY,
    "label" TEXT NOT NULL,
    "description" TEXT,
    "programming_language" TEXT NOT NULL DEFAULT 'universal',
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO "new_predefined_data_type" ("name", "label", "description", "programming_language", "sort_order", "created_at", "updated_at") SELECT "name", "label", "description", "programming_language", "sort_order", "created_at", "updated_at" FROM "predefined_data_type";
DROP TABLE "predefined_data_type";
ALTER TABLE "new_predefined_data_type" RENAME TO "predefined_data_type";
-- CreateTable
CREATE TABLE "new_project" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "architecture" TEXT NOT NULL DEFAULT 'microservice' CHECK ("architecture" IN ('microservice', 'monolith', 'serverless', 'event-driven')),
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    "deleted_at" DATETIME
);
INSERT INTO "new_project" ("id", "name", "description", "architecture", "created_at", "updated_at", "deleted_at") SELECT "id", "name", "description", "architecture", "created_at", "updated_at", "deleted_at" FROM "project";
DROP TABLE "project";
ALTER TABLE "new_project" RENAME TO "project";
-- CreateTable
CREATE TABLE "new_rule_set" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "project_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "field_type" TEXT NOT NULL,
    "description" TEXT,
    "constraints" JSONB NOT NULL DEFAULT '{}',
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "rule_set_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_rule_set" ("id", "project_id", "name", "field_type", "description", "constraints", "created_at", "updated_at") SELECT "id", "project_id", "name", "field_type", "description", "constraints", "created_at", "updated_at" FROM "rule_set";
DROP TABLE "rule_set";
ALTER TABLE "new_rule_set" RENAME TO "rule_set";
-- CreateIndex
CREATE INDEX "rule_set_project_id_idx" ON "rule_set"("project_id");
-- CreateTable
CREATE TABLE "new_service" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "project_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "base_url" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "service_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_service" ("id", "project_id", "name", "description", "base_url", "created_at", "updated_at") SELECT "id", "project_id", "name", "description", "base_url", "created_at", "updated_at" FROM "service";
DROP TABLE "service";
ALTER TABLE "new_service" RENAME TO "service";
-- CreateIndex
CREATE INDEX "service_project_id_idx" ON "service"("project_id");
-- CreateIndex
CREATE UNIQUE INDEX "service_project_id_name_key" ON "service"("project_id", "name");
-- CreateIndex
CREATE UNIQUE INDEX "service_project_id_base_url_key" ON "service"("project_id", "base_url");
-- CreateTable
CREATE TABLE "new_service_function" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "project_id" TEXT NOT NULL,
    "service_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "input_data_type_id" TEXT,
    "output_data_type_id" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "service_function_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "service_function_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "service" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "service_function_input_data_type_id_fkey" FOREIGN KEY ("input_data_type_id") REFERENCES "data_type" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "service_function_output_data_type_id_fkey" FOREIGN KEY ("output_data_type_id") REFERENCES "data_type" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_service_function" ("id", "project_id", "service_id", "name", "description", "input_data_type_id", "output_data_type_id", "created_at", "updated_at") SELECT "id", "project_id", "service_id", "name", "description", "input_data_type_id", "output_data_type_id", "created_at", "updated_at" FROM "service_function";
DROP TABLE "service_function";
ALTER TABLE "new_service_function" RENAME TO "service_function";
-- CreateIndex
CREATE INDEX "service_function_service_id_idx" ON "service_function"("service_id");
-- CreateIndex
CREATE INDEX "service_function_input_data_type_id_idx" ON "service_function"("input_data_type_id");
-- CreateIndex
CREATE INDEX "service_function_output_data_type_id_idx" ON "service_function"("output_data_type_id");
-- CreateIndex
CREATE UNIQUE INDEX "service_function_project_id_name_key" ON "service_function"("project_id", "name");
-- CreateTable
CREATE TABLE "new_variable_service_association" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "project_id" TEXT NOT NULL,
    "service_id" TEXT NOT NULL,
    "variable_id" TEXT NOT NULL,
    "override_value" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "variable_service_association_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "variable_service_association_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "service" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "variable_service_association_variable_id_fkey" FOREIGN KEY ("variable_id") REFERENCES "environment_variables" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_variable_service_association" ("id", "project_id", "service_id", "variable_id", "override_value", "created_at", "updated_at") SELECT "id", "project_id", "service_id", "variable_id", "override_value", "created_at", "updated_at" FROM "variable_service_association";
DROP TABLE "variable_service_association";
ALTER TABLE "new_variable_service_association" RENAME TO "variable_service_association";
-- CreateIndex
CREATE INDEX "variable_service_association_project_id_idx" ON "variable_service_association"("project_id");
-- CreateIndex
CREATE INDEX "variable_service_association_variable_id_idx" ON "variable_service_association"("variable_id");
-- CreateIndex
CREATE UNIQUE INDEX "variable_service_association_service_id_variable_id_key" ON "variable_service_association"("service_id", "variable_id");
-- CreateTable
CREATE TABLE "new_workload" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "project_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "workload_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_workload" ("id", "project_id", "name", "description", "created_at", "updated_at") SELECT "id", "project_id", "name", "description", "created_at", "updated_at" FROM "workload";
DROP TABLE "workload";
ALTER TABLE "new_workload" RENAME TO "workload";
-- CreateIndex
CREATE UNIQUE INDEX "workload_project_id_name_key" ON "workload"("project_id", "name");
PRAGMA foreign_key_check;
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
