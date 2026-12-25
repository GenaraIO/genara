-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_endpoint_response_association" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "project_id" TEXT NOT NULL,
    "http_status_code" INTEGER NOT NULL,
    "endpoint_id" TEXT NOT NULL,
    "data_type_id" TEXT,
    "is_array" BOOLEAN NOT NULL DEFAULT false,
    "created_at" DATETIME NOT NULL,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "endpoint_response_association_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "endpoint_response_association_endpoint_id_fkey" FOREIGN KEY ("endpoint_id") REFERENCES "endpoint" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "endpoint_response_association_data_type_id_fkey" FOREIGN KEY ("data_type_id") REFERENCES "data_type" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_endpoint_response_association" ("created_at", "data_type_id", "endpoint_id", "http_status_code", "id", "is_array", "project_id", "updated_at") SELECT "created_at", "data_type_id", "endpoint_id", "http_status_code", "id", "is_array", "project_id", "updated_at" FROM "endpoint_response_association";
DROP TABLE "endpoint_response_association";
ALTER TABLE "new_endpoint_response_association" RENAME TO "endpoint_response_association";
CREATE INDEX "endpoint_response_association_project_id_idx" ON "endpoint_response_association"("project_id");
CREATE INDEX "endpoint_response_association_endpoint_id_idx" ON "endpoint_response_association"("endpoint_id");
CREATE INDEX "endpoint_response_association_data_type_id_idx" ON "endpoint_response_association"("data_type_id");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

