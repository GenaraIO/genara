-- CreateTable
CREATE TABLE "actor" (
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

-- CreateTable
CREATE TABLE "connection" (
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

-- CreateTable
CREATE TABLE "cron_job" (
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

-- CreateTable
CREATE TABLE "data_type" (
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

-- CreateTable
CREATE TABLE "database" (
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

-- CreateTable
CREATE TABLE "database_collection" (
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

-- CreateTable
CREATE TABLE "database_table" (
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

-- CreateTable
CREATE TABLE "derivation" (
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

-- CreateTable
CREATE TABLE "endpoint" (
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

-- CreateTable
CREATE TABLE "endpoint_response_association" (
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

-- CreateTable
CREATE TABLE "enum_definition" (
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

-- CreateTable
CREATE TABLE "environment_variables" (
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

-- CreateTable
CREATE TABLE "event" (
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

-- CreateTable
CREATE TABLE "external_tool" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "project_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "external_tool_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "field" (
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

-- CreateTable
CREATE TABLE "flow" (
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

-- CreateTable
CREATE TABLE "plugin_installation" (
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

-- CreateTable
CREATE TABLE "plugin_installation_cron_job" (
    "plugin_installation_id" TEXT NOT NULL,
    "cron_job_id" TEXT NOT NULL,

    PRIMARY KEY ("plugin_installation_id", "cron_job_id"),
    CONSTRAINT "plugin_installation_cron_job_plugin_installation_id_fkey" FOREIGN KEY ("plugin_installation_id") REFERENCES "plugin_installation" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "plugin_installation_cron_job_cron_job_id_fkey" FOREIGN KEY ("cron_job_id") REFERENCES "cron_job" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "plugin_installation_database" (
    "plugin_installation_id" TEXT NOT NULL,
    "database_id" TEXT NOT NULL,

    PRIMARY KEY ("plugin_installation_id", "database_id"),
    CONSTRAINT "plugin_installation_database_plugin_installation_id_fkey" FOREIGN KEY ("plugin_installation_id") REFERENCES "plugin_installation" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "plugin_installation_database_database_id_fkey" FOREIGN KEY ("database_id") REFERENCES "database" ("id") ON DELETE NO ACTION ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "plugin_installation_service" (
    "plugin_installation_id" TEXT NOT NULL,
    "service_id" TEXT NOT NULL,

    PRIMARY KEY ("plugin_installation_id", "service_id"),
    CONSTRAINT "plugin_installation_service_plugin_installation_id_fkey" FOREIGN KEY ("plugin_installation_id") REFERENCES "plugin_installation" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "plugin_installation_service_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "service" ("id") ON DELETE NO ACTION ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "plugin_installation_tool" (
    "plugin_installation_id" TEXT NOT NULL,
    "external_tool_id" TEXT NOT NULL,

    PRIMARY KEY ("plugin_installation_id", "external_tool_id"),
    CONSTRAINT "plugin_installation_tool_plugin_installation_id_fkey" FOREIGN KEY ("plugin_installation_id") REFERENCES "plugin_installation" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "plugin_installation_tool_external_tool_id_fkey" FOREIGN KEY ("external_tool_id") REFERENCES "external_tool" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "predefined_data_type" (
    "name" TEXT NOT NULL PRIMARY KEY,
    "label" TEXT NOT NULL,
    "description" TEXT,
    "programming_language" TEXT NOT NULL DEFAULT 'universal',
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "project" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "architecture" TEXT NOT NULL DEFAULT 'microservice' CHECK ("architecture" IN ('microservice', 'monolith', 'serverless', 'event-driven')),
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    "deleted_at" DATETIME
);

-- CreateTable
CREATE TABLE "project_tag" (
    "project_id" TEXT NOT NULL,
    "tag" TEXT NOT NULL,

    PRIMARY KEY ("project_id", "tag"),
    CONSTRAINT "project_tag_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "rule_set" (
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

-- CreateTable
CREATE TABLE "rule_set_suggestion" (
    "rule_set_id" TEXT NOT NULL,
    "field_name" TEXT NOT NULL,

    PRIMARY KEY ("rule_set_id", "field_name"),
    CONSTRAINT "rule_set_suggestion_rule_set_id_fkey" FOREIGN KEY ("rule_set_id") REFERENCES "rule_set" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "service" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "project_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "base_url" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "service_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "service_function" (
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

-- CreateTable
CREATE TABLE "variable_service_association" (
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

-- CreateTable
CREATE TABLE "workload" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "project_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "workload_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "workload_service" (
    "workload_id" TEXT NOT NULL,
    "service_id" TEXT NOT NULL,

    PRIMARY KEY ("workload_id", "service_id"),
    CONSTRAINT "workload_service_workload_id_fkey" FOREIGN KEY ("workload_id") REFERENCES "workload" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "workload_service_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "service" ("id") ON DELETE NO ACTION ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "actor_project_id_name_key" ON "actor"("project_id", "name");

-- CreateIndex
CREATE INDEX "connection_project_id_from_id_idx" ON "connection"("project_id", "from_id");

-- CreateIndex
CREATE INDEX "connection_project_id_to_id_idx" ON "connection"("project_id", "to_id");

-- CreateIndex
CREATE INDEX "cron_job_project_id_idx" ON "cron_job"("project_id");

-- CreateIndex
CREATE UNIQUE INDEX "cron_job_project_id_name_key" ON "cron_job"("project_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "data_type_project_id_name_key" ON "data_type"("project_id", "name");

-- CreateIndex
CREATE INDEX "database_project_id_idx" ON "database"("project_id");

-- CreateIndex
CREATE UNIQUE INDEX "database_project_id_name_key" ON "database"("project_id", "name");

-- CreateIndex
CREATE INDEX "database_collection_project_id_idx" ON "database_collection"("project_id");

-- CreateIndex
CREATE UNIQUE INDEX "database_collection_database_id_name_key" ON "database_collection"("database_id", "name");

-- CreateIndex
CREATE INDEX "database_table_project_id_idx" ON "database_table"("project_id");

-- CreateIndex
CREATE UNIQUE INDEX "database_table_database_id_name_key" ON "database_table"("database_id", "name");

-- CreateIndex
CREATE INDEX "derivation_project_id_idx" ON "derivation"("project_id");

-- CreateIndex
CREATE INDEX "derivation_base_data_type_id_idx" ON "derivation"("base_data_type_id");

-- CreateIndex
CREATE UNIQUE INDEX "derivation_data_type_id_base_data_type_id_key" ON "derivation"("data_type_id", "base_data_type_id");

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

-- CreateIndex
CREATE INDEX "endpoint_response_association_data_type_id_idx" ON "endpoint_response_association"("data_type_id");

-- CreateIndex
CREATE INDEX "endpoint_response_association_endpoint_id_idx" ON "endpoint_response_association"("endpoint_id");

-- CreateIndex
CREATE INDEX "endpoint_response_association_project_id_idx" ON "endpoint_response_association"("project_id");

-- CreateIndex
CREATE INDEX "enum_definition_project_id_idx" ON "enum_definition"("project_id");

-- CreateIndex
CREATE UNIQUE INDEX "enum_definition_project_id_name_key" ON "enum_definition"("project_id", "name");

-- CreateIndex
CREATE INDEX "environment_variables_project_id_idx" ON "environment_variables"("project_id");

-- CreateIndex
CREATE UNIQUE INDEX "environment_variables_project_id_key_key" ON "environment_variables"("project_id", "key");

-- CreateIndex
CREATE INDEX "event_project_id_idx" ON "event"("project_id");

-- CreateIndex
CREATE INDEX "event_payload_data_type_id_idx" ON "event"("payload_data_type_id");

-- CreateIndex
CREATE UNIQUE INDEX "event_project_id_name_key" ON "event"("project_id", "name");

-- CreateIndex
CREATE INDEX "external_tool_project_id_idx" ON "external_tool"("project_id");

-- CreateIndex
CREATE UNIQUE INDEX "external_tool_project_id_name_key" ON "external_tool"("project_id", "name");

-- CreateIndex
CREATE INDEX "field_data_type_id_idx" ON "field"("data_type_id");

-- CreateIndex
CREATE INDEX "field_project_id_idx" ON "field"("project_id");

-- CreateIndex
CREATE INDEX "field_rule_set_id_idx" ON "field"("rule_set_id");

-- CreateIndex
CREATE UNIQUE INDEX "field_parent_data_type_id_name_key" ON "field"("parent_data_type_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "flow_project_id_name_key" ON "flow"("project_id", "name");

-- CreateIndex
CREATE INDEX "plugin_installation_project_id_idx" ON "plugin_installation"("project_id");

-- CreateIndex
CREATE UNIQUE INDEX "plugin_installation_project_id_plugin_id_key" ON "plugin_installation"("project_id", "plugin_id");

-- CreateIndex
CREATE INDEX "plugin_installation_cron_job_cron_job_id_idx" ON "plugin_installation_cron_job"("cron_job_id");

-- CreateIndex
CREATE INDEX "plugin_installation_database_database_id_idx" ON "plugin_installation_database"("database_id");

-- CreateIndex
CREATE INDEX "plugin_installation_service_service_id_idx" ON "plugin_installation_service"("service_id");

-- CreateIndex
CREATE INDEX "plugin_installation_tool_external_tool_id_idx" ON "plugin_installation_tool"("external_tool_id");

-- CreateIndex
CREATE INDEX "project_tag_tag_idx" ON "project_tag"("tag");

-- CreateIndex
CREATE INDEX "rule_set_project_id_idx" ON "rule_set"("project_id");

-- CreateIndex
CREATE INDEX "rule_set_suggestion_field_name_idx" ON "rule_set_suggestion"("field_name");

-- CreateIndex
CREATE INDEX "service_project_id_idx" ON "service"("project_id");

-- CreateIndex
CREATE UNIQUE INDEX "service_project_id_name_key" ON "service"("project_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "service_project_id_base_url_key" ON "service"("project_id", "base_url");

-- CreateIndex
CREATE INDEX "service_function_service_id_idx" ON "service_function"("service_id");

-- CreateIndex
CREATE INDEX "service_function_input_data_type_id_idx" ON "service_function"("input_data_type_id");

-- CreateIndex
CREATE INDEX "service_function_output_data_type_id_idx" ON "service_function"("output_data_type_id");

-- CreateIndex
CREATE UNIQUE INDEX "service_function_project_id_name_key" ON "service_function"("project_id", "name");

-- CreateIndex
CREATE INDEX "variable_service_association_project_id_idx" ON "variable_service_association"("project_id");

-- CreateIndex
CREATE INDEX "variable_service_association_variable_id_idx" ON "variable_service_association"("variable_id");

-- CreateIndex
CREATE UNIQUE INDEX "variable_service_association_service_id_variable_id_key" ON "variable_service_association"("service_id", "variable_id");

-- CreateIndex
CREATE UNIQUE INDEX "workload_project_id_name_key" ON "workload"("project_id", "name");

-- CreateIndex
CREATE INDEX "workload_service_service_id_idx" ON "workload_service"("service_id");

