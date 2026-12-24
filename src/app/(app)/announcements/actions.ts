"use server";
import { z } from "zod";
import { action, zId, zOptText, zText } from "@/server/lib/action";
import * as S from "@/server/services/announcements";
import { ANNOUNCEMENT_CATEGORIES } from "@/server/db/defaults";

const when = z.string().datetime().nullish().transform((v) => v ?? null);

export const saveAnnouncementAction = action(
  z.object({
    id: zId.nullish(),
    title: zText(200, "Title"),
    body: zText(10000, "Message"),
    category: z.string().refine((c) => c in ANNOUNCEMENT_CATEGORIES, "Choose a category"),
    branchIds: z.array(zId).max(50),
    departmentIds: z.array(zId).max(100),
    pinned: z.boolean(),
    requiresAck: z.boolean(),
    publishAt: when,
    expiresAt: when,
    attachmentFileIds: z.array(zId).max(10),
    status: z.enum(["draft", "published"]),
  }),
  async (ctx, input, db) => {
    const row = await S.saveAnnouncement(ctx, db, input);
    const scheduled = row.status === "published" && row.publishAt > new Date();
    return { data: { id: row.id }, message: row.status === "draft" ? "Draft saved." : scheduled ? "Scheduled." : "Published." };
  },
);

export const archiveAnnouncementAction = action(z.object({ id: zId }), async (ctx, { id }, db) => {
  await S.archiveAnnouncement(ctx, db, id);
  return { data: null, message: "Announcement archived." };
});

export const acknowledgeAction = action(z.object({ id: zId }), async (ctx, { id }, db) => {
  await S.acknowledge(ctx, db, id);
  return { data: null, message: "Thanks for confirming." };
});

export const ackReportAction = action(z.object({ id: zId }), async (ctx, { id }, db) => {
  const rows = (await S.ackReport(ctx, db, id)) ?? [];
  return rows.map((r) => ({ name: r.name, ackedAt: r.ackedAt ? r.ackedAt.toISOString() : null }));
});

export const saveLibraryDocAction = action(
  z.object({ title: zText(200, "Title"), category: zText(60, "Category"), description: zOptText(500), fileId: zId, version: zOptText(30), branchIds: z.array(zId).max(50), departmentIds: z.array(zId).max(100) }),
  async (ctx, input, db) => {
    await S.saveLibraryDoc(ctx, db, input);
    return { data: null, message: "Added to the library." };
  },
);

export const archiveLibraryDocAction = action(z.object({ id: zId }), async (ctx, { id }, db) => {
  await S.archiveLibraryDoc(ctx, db, id);
  return { data: null, message: "Removed from the library." };
});
