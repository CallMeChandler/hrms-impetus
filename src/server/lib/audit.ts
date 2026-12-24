import "server-only";
import { and, eq, gte, sql } from "drizzle-orm";
import type { Tx } from "../db";
import { auditLogs, counters, rateLimitEvents } from "../db/schema";
import type { Ctx } from "../auth/context";

export async function audit(
  db: Tx,
  ctx: Pick<Ctx, "user" | "ip"> | null,
  entry: { action: string; entityType: string; entityId?: string | null; summary: string; metadata?: Record<string, unknown> },
) {
  await db.insert(auditLogs).values({
    actorUserId: ctx?.user.id ?? null,
    actorEmail: ctx?.user.email ?? null,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId ?? null,
    summary: entry.summary,
    metadata: entry.metadata ?? null,
    ip: ctx?.ip ?? null,
  });
}

/**
 * Sliding-window rate limit backed by the database (works across server instances).
 * Returns true when the action is allowed (and records it).
 */
export async function rateLimit(db: Tx, bucket: string, key: string, limit: number, windowSeconds: number) {
  const since = new Date(Date.now() - windowSeconds * 1000);
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(rateLimitEvents)
    .where(and(eq(rateLimitEvents.bucket, bucket), eq(rateLimitEvents.key, key), gte(rateLimitEvents.createdAt, since)));
  if (n >= limit) return false;
  await db.insert(rateLimitEvents).values({ bucket, key });
  return true;
}

export async function countRecent(db: Tx, bucket: string, key: string, windowSeconds: number) {
  const since = new Date(Date.now() - windowSeconds * 1000);
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(rateLimitEvents)
    .where(and(eq(rateLimitEvents.bucket, bucket), eq(rateLimitEvents.key, key), gte(rateLimitEvents.createdAt, since)));
  return n;
}

/** Atomically increments a named counter and returns the new value. */
export async function nextCounter(db: Tx, key: string): Promise<number> {
  const [row] = await db
    .insert(counters)
    .values({ key, value: 1 })
    .onConflictDoUpdate({ target: counters.key, set: { value: sql`${counters.value} + 1` } })
    .returning();
  return row.value;
}

export async function nextRef(db: Tx, prefix: string, year = new Date().getFullYear()) {
  const n = await nextCounter(db, `${prefix}/${year}`);
  return `IR/${prefix}/${year}/${String(n).padStart(4, "0")}`;
}
