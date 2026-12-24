/**
 * Applies database migrations and the one-time setup (branches, roles, leave types, 2027 holidays,
 * official assets). Safe to run repeatedly. The app also does this on first request.
 *   npm run db:migrate
 */
import { config } from "dotenv";
config({ path: ".env.local" });
config();

async function main() {
  const { getDb, closeDb } = await import("../src/server/db");
  await getDb();
  console.log(`Database ready (${process.env.DATABASE_URL ? "PostgreSQL" : "embedded PGlite"}).`);
  await closeDb();
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
