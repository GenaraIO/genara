import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "../../databases/history-db/prisma/schema.prisma",
  migrations: {
    path: "../../databases/history-db/prisma/migrations",
  },
  datasource: {
    url: process.env["HISTORY_DB_DATABASE_URL"] || "file:./data/history-db.db",
  },
});
