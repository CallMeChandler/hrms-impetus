import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { eq } from "drizzle-orm";
import * as schema from "@/server/db/schema";
import type { DB } from "@/server/db";
import { bootstrap } from "@/server/db/bootstrap";
import { buildContext, type Ctx } from "@/server/auth/context";

export async function createTestDb(): Promise<DB> {
  const client = new PGlite();
  const db = drizzle(client, { schema }) as unknown as DB;
  await migrate(db as never, { migrationsFolder: path.resolve(__dirname, "../drizzle") });
  await bootstrap(db);
  return db;
}

export async function ctxFor(db: DB, email: string, elevated = false): Promise<Ctx> {
  const u = await db.query.users.findFirst({ where: eq(schema.users.email, email) });
  if (!u) throw new Error(`no user ${email}`);
  const c = await buildContext(db, u.id, { elevatedUntil: elevated ? new Date(Date.now() + 600_000) : null });
  if (!c) throw new Error(`inactive ${email}`);
  return c;
}

export async function branchId(db: DB, code: "DEL" | "BLR") {
  const b = await db.query.branches.findFirst({ where: eq(schema.branches.code, code) });
  return b!.id;
}

export const SA = "admin@impetus-research.com";
export const SA2 = "aakarsh0324@gmail.com";
