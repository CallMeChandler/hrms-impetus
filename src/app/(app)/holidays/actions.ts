"use server";
import { z } from "zod";
import { action, zDate, zId, zOptText, zText } from "@/server/lib/action";
import { commitHolidayImport, deleteHoliday, previewHolidayImport, saveHoliday } from "@/server/services/holidays";
import { readOwnImport } from "@/server/services/files";

export const saveHolidayAction = action(
  z.object({ id: zId.nullish(), date: zDate, name: zText(120, "Name"), type: zOptText(60), description: zOptText(500), branchIds: z.array(zId).max(10) }),
  async (ctx, input, db) => {
    await saveHoliday(ctx, db, input);
    return { data: null, message: input.id ? "Holiday updated." : "Holiday added." };
  },
);

export const deleteHolidayAction = action(z.object({ id: zId }), async (ctx, { id }, db) => {
  await deleteHoliday(ctx, db, id);
  return { data: null, message: "Holiday removed." };
});

export const previewHolidayImportAction = action(z.object({ fileId: zId }), async (ctx, { fileId }, db) => {
  const f = await readOwnImport(ctx, db, fileId);
  return previewHolidayImport(ctx, db, f.data);
});

export const commitHolidayImportAction = action(
  z.object({
    rows: z
      .array(z.object({ date: zDate, name: zText(120, "Name"), type: zOptText(60), branchCodes: z.array(z.string().max(10)).max(10), reviewNote: zOptText(300) }))
      .min(1, "Choose at least one holiday")
      .max(500),
  }),
  async (ctx, { rows }, db) => {
    const r = await commitHolidayImport(ctx, db, rows);
    return { data: r, message: `${r.created} added, ${r.updated} updated.` };
  },
);
