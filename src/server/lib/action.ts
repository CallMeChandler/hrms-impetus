import "server-only";
import { z } from "zod";
import { after } from "next/server";
import { getDb, type DB } from "../db";
import { AuthError, StepUpRequired, type Ctx } from "../auth/context";
import { getContext } from "../auth/session";
import { UserError } from "./errors";
export { UserError };

import type { ActionResult } from "./action-types";
export type { ActionResult };

export function toResult(err: unknown): ActionResult<never> {
  if (err instanceof StepUpRequired) return { ok: false, error: err.message, stepUp: true };
  if (err instanceof AuthError) return { ok: false, error: err.message };
  if (err instanceof UserError) return { ok: false, error: err.message, fieldErrors: err.fieldErrors };
  if (err instanceof z.ZodError) {
    const fieldErrors: Record<string, string> = {};
    for (const i of err.issues) {
      const k = i.path.join(".");
      if (!fieldErrors[k]) fieldErrors[k] = i.message;
    }
    return { ok: false, error: "Some fields need attention.", fieldErrors };
  }
  const pgCode = (err as { code?: string; cause?: { code?: string } })?.cause?.code ?? (err as { code?: string })?.code;
  if (pgCode === "23505") return { ok: false, error: "That would create a duplicate record." };
  console.error("[action] unexpected error:", err);
  return { ok: false, error: "Something went wrong on our side. Try again, and contact the admin if it keeps happening." };
}

/**
 * Wraps a server action: authenticates the caller, validates input with zod and maps errors into
 * a serialisable result. Every action must still check permissions inside `fn`.
 */
export function action<S extends z.ZodType, T>(
  schema: S,
  fn: (ctx: Ctx, input: z.infer<S>, db: DB) => Promise<T | { data: T; message: string }>,
) {
  return async (raw: z.input<S>): Promise<ActionResult<T>> => {
    try {
      const ctx = await getContext();
      if (!ctx) return { ok: false, error: "Your session has ended. Sign in again." };
      const input = schema.parse(raw);
      const db = await getDb();
      const out = await fn(ctx, input, db);
      // Serverless hosting has no background timer, so email that is due now (sign-up notices,
      // published salary slips) goes out once the response has been sent. Scheduled email waits
      // for the cron call.
      if (process.env.VERCEL || process.env.DISABLE_BACKGROUND_WORKER === "true") {
        after(async () => {
          const { processMailQueue } = await import("../jobs");
          await processMailQueue(db).catch((e) => console.error("[mail] send after action failed:", e instanceof Error ? e.message : e));
        });
      }
      if (out && typeof out === "object" && "message" in (out as object) && "data" in (out as object)) {
        const o = out as { data: T; message: string };
        return { ok: true, data: o.data, message: o.message };
      }
      return { ok: true, data: out as T };
    } catch (err) {
      return toResult(err);
    }
  };
}

/* Common zod helpers */
export const zId = z.string().uuid();
export const zDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date");
export const zOptDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .or(z.literal(""))
  .nullish()
  .transform((v) => v || null);
export const zOptText = (max = 500) =>
  z
    .string()
    .max(max)
    .nullish()
    .transform((v) => (v && v.trim() ? v.trim() : null));
export const zText = (max = 200, label = "This field") =>
  z
    .string()
    .trim()
    .min(1, `${label} is required`)
    .max(max, `${label} is too long`);
