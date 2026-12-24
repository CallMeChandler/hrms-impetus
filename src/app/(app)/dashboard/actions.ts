"use server";
import { z } from "zod";
import { action } from "@/server/lib/action";
import { resetLayout, saveLayout } from "@/server/services/dashboard";

export const saveDashboardLayout = action(
  z.object({ layout: z.array(z.object({ id: z.string().max(40), visible: z.boolean() })).max(30) }),
  async (ctx, { layout }, db) => {
    await saveLayout(ctx, db, layout);
    return null;
  },
);

export const resetDashboardLayout = action(z.object({}), async (ctx, _i, db) => {
  await resetLayout(ctx, db);
  return { data: null, message: "Home layout reset." };
});
