"use server";
import { z } from "zod";
import { action, zId, zText } from "@/server/lib/action";
import * as O from "@/server/services/onboarding";

const kind = z.enum(["onboarding", "offboarding"]);

export const startChecklistAction = action(z.object({ employeeId: zId, templateId: zId }), async (ctx, input, db) => {
  await O.startChecklist(ctx, db, input);
  return { data: null, message: "Checklist started." };
});

export const toggleItemAction = action(z.object({ id: zId, done: z.boolean() }), async (ctx, { id, done }, db) => {
  await O.toggleItem(ctx, db, id, done);
  return null;
});

export const addItemAction = action(z.object({ checklistId: zId, title: zText(200, "Task") }), async (ctx, { checklistId, title }, db) => {
  await O.addItem(ctx, db, checklistId, title);
  return { data: null, message: "Task added." };
});

export const completeChecklistAction = action(z.object({ id: zId }), async (ctx, { id }, db) => {
  await O.completeChecklist(ctx, db, id);
  return { data: null, message: "Checklist complete." };
});

export const saveTemplateAction = action(
  z.object({ id: zId.nullish(), kind, name: zText(120, "Name"), items: z.array(z.object({ title: z.string().max(200), description: z.string().max(500).optional() })).max(60) }),
  async (ctx, input, db) => {
    await O.saveChecklistTemplate(ctx, db, input);
    return { data: null, message: "Checklist template saved." };
  },
);

export const archiveTemplateAction = action(z.object({ id: zId }), async (ctx, { id }, db) => {
  await O.archiveChecklistTemplate(ctx, db, id);
  return { data: null, message: "Template archived." };
});
