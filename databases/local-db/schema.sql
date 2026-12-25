-- CreateTable
CREATE TABLE "local_plugin" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "path" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "plugin_id" TEXT,
    "created_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "project_folder" (
    "project_id" TEXT NOT NULL PRIMARY KEY,
    "path" TEXT NOT NULL
);

