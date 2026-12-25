import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  datasource: {
    url: process.env["HISTORY_DB_DATABASE_URL"],
  },
});
