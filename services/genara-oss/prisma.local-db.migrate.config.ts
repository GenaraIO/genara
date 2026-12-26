import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "../../databases/local-db/prisma/schema.prisma",
  migrations: {
    path: "../../databases/local-db/prisma/migrations",
  },
  datasource: {
    url: process.env["LOCAL_DB_DATABASE_URL"] || "file:./data/local-db.db",
  },
});
