import "server-only";
import path from "node:path";
import { mkdirSync } from "node:fs";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema";
import { env } from "../env";

export type DB = PgDatabase<PgQueryResultHKT, typeof schema>;
/** A database handle or an open transaction (both expose the same query API). */
export type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0] | DB;

type Holder = { db?: DB; ready?: Promise<DB>; close?: () => Promise<void> };
const g = globalThis as unknown as { __irDb?: Holder };
const holder: Holder = (g.__irDb ??= {});

const MIGRATIONS_DIR = path.join(process.cwd(), "drizzle");

async function connect(): Promise<DB> {
  const { DATABASE_URL, PGLITE_DIR } = env();
  if (DATABASE_URL) {
    const { Pool } = await import("pg");
    const { drizzle } = await import("drizzle-orm/node-postgres");
    // Serverless instances each hold their own pool, so keep it small there.
    const pool = process.env.VERCEL
      ? new Pool({ connectionString: DATABASE_URL, max: 3, idleTimeoutMillis: 5_000 })
      : new Pool({ connectionString: DATABASE_URL, max: 10 });
    const db = drizzle(pool, { schema });
    // Apply pending migrations on boot, over a direct connection: a pooled (PgBouncer) connection
    // can run the lock and unlock on different server sessions and leave the lock held. The
    // session-level advisory lock keeps several instances starting at once from racing each other.
    const { Client } = await import("pg");
    const { migrate } = await import("drizzle-orm/node-postgres/migrator");
    const direct = new Client({ connectionString: process.env.DATABASE_URL_UNPOOLED || DATABASE_URL });
    await direct.connect();
    try {
      await direct.query("select pg_advisory_lock(724500)");
      await migrate(drizzle(direct, { schema }), { migrationsFolder: MIGRATIONS_DIR });
    } finally {
      await direct.query("select pg_advisory_unlock(724500)").catch(() => undefined);
      await direct.end().catch(() => undefined);
    }
    holder.close = () => pool.end();
    return db as unknown as DB;
  }
  if (process.env.VERCEL) {
    throw new Error("DATABASE_URL isn't set. On Vercel, connect the Neon database to the project.");
  }
  // Embedded Postgres (PGlite) for local development: no database server required.
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const dir = path.resolve(PGLITE_DIR);
  mkdirSync(dir, { recursive: true });
  const client = new PGlite(dir);
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: MIGRATIONS_DIR });
  holder.close = () => client.close();
  return db as unknown as DB;
}

/** Returns the shared database handle, connecting (and bootstrapping) on first use. */
export async function getDb(): Promise<DB> {
  if (holder.db) return holder.db;
  holder.ready ??= (async () => {
    const db = await connect();
    const { bootstrap } = await import("./bootstrap");
    await bootstrap(db);
    holder.db = db;
    return db;
  })().catch((err) => {
    holder.ready = undefined;
    throw err;
  });
  return holder.ready;
}

/** For tests: inject a database handle. */
export function setDbForTesting(db: DB) {
  holder.db = db;
  holder.ready = Promise.resolve(db);
}

export async function closeDb() {
  await holder.close?.();
  holder.db = undefined;
  holder.ready = undefined;
}

export { schema };
