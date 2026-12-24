"use server";
import { z } from "zod";
import { action } from "@/server/lib/action";
import { setPref } from "@/server/services/notifications";

export const setPrefAction = action(z.object({ type: z.string().max(40), inApp: z.boolean(), email: z.boolean() }), async (ctx, { type, inApp, email }, db) => {
  await setPref(ctx, db, type, inApp, email);
  return { data: null, message: "Saved." };
});
