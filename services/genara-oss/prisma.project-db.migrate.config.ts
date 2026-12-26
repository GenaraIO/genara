import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "../../databases/project-db/prisma/schema.prisma",
  migrations: {
    path: "../../databases/project-db/prisma/migrations",
  },
  datasource: {
    url: process.env["PROJECT_DB_DATABASE_URL"] || "file:./data/project-db.db",
  },
});
