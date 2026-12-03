import { defineConfig } from 'drizzle-kit'

// `drizzle-kit generate` → ./drizzle-sqlite. Migrations are applied automatically at
// runtime by openDb() (src/lib/db/open.ts). Legacy Postgres migrations: drizzle-pg-legacy/.
export default defineConfig({
  schema: './src/lib/db/schema.ts',
  out: './drizzle-sqlite',
  dialect: 'sqlite',
})
