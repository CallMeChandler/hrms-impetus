import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import type { Tx } from "../db";
import { sessions } from "../db/schema";

/** Revoke every session of a user: used on deactivation, email change and permission removal. */
export async function revokeUserSessions(db: Tx, userId: string) {
  await db
    .update(sessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)));
}
