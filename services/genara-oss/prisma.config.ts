import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/history-db/schema.prisma",
  datasource: {
    url: process.env["DATABASE_URL"],
  },
});
