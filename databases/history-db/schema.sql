-- CreateTable
CREATE TABLE "entity_version" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "project_id" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'CHECKPOINT',
    "state" JSONB,
    "delta" JSONB,
    "action" TEXT NOT NULL,
    "actor_id" TEXT,
    "personal_access_token" TEXT,
    "entity_name" TEXT,
    "reverted_to_version" INTEGER,
    "correlation_id" TEXT,
    "event_id" TEXT,
    "diff" JSONB,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE UNIQUE INDEX "entity_version_project_id_entity_type_entity_id_version_key" ON "entity_version"("project_id", "entity_type", "entity_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "entity_version_event_id_key" ON "entity_version"("event_id");

