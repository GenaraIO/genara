import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "../../databases/genara-db/prisma/schema.prisma",
  migrations: {
    path: "../../databases/genara-db/prisma/migrations",
  },
  datasource: {
    url: process.env["GENARA_DB_DATABASE_URL"],
  },
});
