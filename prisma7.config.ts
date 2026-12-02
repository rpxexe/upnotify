// Prisma 7 configuration for Upnotify (Neon PostgreSQL)
import { defineConfig } from "prisma/config";

try {
  process.loadEnvFile?.(".env");
} catch {
  // .env is optional during CI builds or prisma generate
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: process.env["DIRECT_URL"] ?? process.env["DATABASE_URL"],
  },
});
