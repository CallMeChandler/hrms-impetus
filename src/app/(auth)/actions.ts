"use server";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { getDb } from "@/server/db";
import { sessions } from "@/server/db/schema";
import { requestOtp, verifyOtp } from "@/server/auth/otp";
import { createSession, destroySession, getContext, requestMeta } from "@/server/auth/session";
import { audit } from "@/server/lib/audit";
import { toResult } from "@/server/lib/action";
import type { ActionResult } from "@/server/lib/action-types";

const emailSchema = z.object({ email: z.string().max(254) });
const verifySchema = z.object({ email: z.string().max(254), code: z.string().max(12) });

export async function requestLoginCode(input: z.infer<typeof emailSchema>): Promise<ActionResult<{ cooldownSeconds: number }>> {
  try {
    const { email } = emailSchema.parse(input);
    const db = await getDb();
    const { ip } = await requestMeta();
    const res = await requestOtp(db, email, "login", ip);
    if (!res.ok) return { ok: false, error: res.error };
    return { ok: true, data: { cooldownSeconds: res.cooldownSeconds } };
  } catch (err) {
    return toResult(err);
  }
}

export async function verifyLoginCode(input: z.infer<typeof verifySchema>): Promise<ActionResult<{ redirectTo: string }>> {
  try {
    const { email, code } = verifySchema.parse(input);
    const db = await getDb();
    const res = await verifyOtp(db, email, code, "login");
    if (!res.ok) return { ok: false, error: res.error };
    await createSession(db, res.userId);
    const { ip } = await requestMeta();
    const user = await db.query.users.findFirst({ where: (u, { eq }) => eq(u.id, res.userId) });
    await audit(db, user ? { user, ip } : null, { action: "auth.login", entityType: "user", entityId: res.userId, summary: "Signed in with email code" });
    return { ok: true, data: { redirectTo: "/" } };
  } catch (err) {
    return toResult(err);
  }
}

export async function logout(): Promise<ActionResult<null>> {
  await destroySession();
  return { ok: true, data: null };
}

/** Step-up: re-verify with a fresh OTP before sensitive actions. */
export async function requestStepUpCode(): Promise<ActionResult<{ email: string; cooldownSeconds: number }>> {
  const ctx = await getContext();
  if (!ctx) return { ok: false, error: "Your session has ended. Sign in again." };
  const db = await getDb();
  const res = await requestOtp(db, ctx.user.email, "stepup", ctx.ip);
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true, data: { email: ctx.user.email, cooldownSeconds: res.cooldownSeconds } };
}

export async function verifyStepUpCode(input: { code: string }): Promise<ActionResult<null>> {
  const ctx = await getContext();
  if (!ctx || !ctx.sessionId) return { ok: false, error: "Your session has ended. Sign in again." };
  const db = await getDb();
  const res = await verifyOtp(db, ctx.user.email, String(input.code ?? ""), "stepup");
  if (!res.ok) return { ok: false, error: res.error };
  if (res.userId !== ctx.user.id) return { ok: false, error: "That code belongs to a different account." };
  await db
    .update(sessions)
    .set({ elevatedUntil: new Date(Date.now() + 10 * 60_000) })
    .where(eq(sessions.id, ctx.sessionId));
  await audit(db, ctx, { action: "auth.step_up", entityType: "user", entityId: ctx.user.id, summary: "Re-verified identity for a sensitive action" });
  return { ok: true, data: null };
}
