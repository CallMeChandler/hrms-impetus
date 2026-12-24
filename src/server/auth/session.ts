import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { getDb, type Tx } from "../db";
import { sessions, users } from "../db/schema";
import { randomToken, sha256Hex } from "../lib/crypto";
import { isProd } from "../env";
import { buildContext, type Ctx } from "./context";
export { revokeUserSessions } from "./session-revoke";

export const SESSION_COOKIE = "ir_session";
const SESSION_DAYS = 7;
const IDLE_HOURS = 12;

export async function requestMeta() {
  const h = await headers();
  const fwd = h.get("x-forwarded-for")?.split(",")[0]?.trim();
  return { ip: fwd || h.get("x-real-ip") || null, userAgent: h.get("user-agent")?.slice(0, 300) ?? null };
}

export async function createSession(db: Tx, userId: string, elevate = false) {
  const token = randomToken(32);
  const meta = await requestMeta();
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400_000);
  await db.insert(sessions).values({
    id: sha256Hex(token),
    userId,
    expiresAt,
    ip: meta.ip,
    userAgent: meta.userAgent,
    elevatedUntil: elevate ? new Date(Date.now() + 10 * 60_000) : null,
  });
  await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, userId));
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: isProd(),
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
    priority: "high",
  });
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) {
    const db = await getDb();
    await db.update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.id, sha256Hex(token)));
  }
  jar.delete(SESSION_COOKIE);
}

/**
 * Resolve the current request's session. Every request re-validates against the database, so
 * deactivation and revocation take effect immediately.
 */
export const getContext = cache(async (): Promise<Ctx | null> => {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token || token.length > 100) return null;
  const db = await getDb();
  const id = sha256Hex(token);
  const s = await db.query.sessions.findFirst({ where: eq(sessions.id, id) });
  const now = Date.now();
  if (!s || s.revokedAt || s.expiresAt.getTime() < now) return null;
  if (now - s.lastSeenAt.getTime() > IDLE_HOURS * 3600_000) return null;
  if (now - s.lastSeenAt.getTime() > 5 * 60_000) {
    await db.update(sessions).set({ lastSeenAt: new Date() }).where(eq(sessions.id, id));
  }
  const meta = await requestMeta();
  return buildContext(db, s.userId, { sessionId: s.id, elevatedUntil: s.elevatedUntil, ip: meta.ip });
});

/** For pages and layouts: redirects to /login when not signed in. */
export async function requireContext(): Promise<Ctx> {
  const ctx = await getContext();
  if (!ctx) redirect("/login");
  return ctx;
}
