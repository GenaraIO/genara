import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/genara-db/schema.prisma",
  datasource: {
    url: process.env["DATABASE_URL"],
  },
});
