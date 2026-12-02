import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/schema/index.ts",
  out: "./drizzle",
  dbCredentials: {
    url: process.env.DIRECT_URL ?? process.env.DATABASE_URL ?? "",
  },
  schemaFilter: ["public"],
  tablesFilter: ["!_lamarin_migrations", "*"],
  verbose: true,
  strict: true,
});
