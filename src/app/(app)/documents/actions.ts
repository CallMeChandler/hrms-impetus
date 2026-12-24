"use server";
import { z } from "zod";
import { action, zDate, zId, zOptText, zText } from "@/server/lib/action";
import * as D from "@/server/services/documents";

export const createDocAction = action(
  z.object({ templateId: zId, employeeId: zId, issueDate: zDate, inputs: z.record(z.string().max(60), z.string().max(2000)), requestId: zId.nullish() }),
  async (ctx, input, db) => {
    const r = await D.createDocumentDraft(ctx, db, input);
    return { data: { id: r.doc.id, missing: r.missing }, message: r.missing.length ? "Draft created. Some details were missing and are shown in square brackets." : "Draft created." };
  },
);

export const updateDocAction = action(
  z.object({
    id: zId,
    title: zText(120, "Title"),
    subject: zOptText(300),
    body: z.string().min(1, "The letter can't be empty").max(20000),
    issueDate: zDate,
    signatoryName: zOptText(120),
    signatoryTitle: zOptText(120),
  }),
  async (ctx, { id, ...input }, db) => {
    await D.updateDocumentDraft(ctx, db, id, input);
    return { data: null, message: "Draft saved." };
  },
);

export const discardDocAction = action(z.object({ id: zId }), async (ctx, { id }, db) => {
  await D.deleteDocumentDraft(ctx, db, id);
  return { data: null, message: "Draft discarded." };
});

export const publishDocAction = action(
  z.object({ id: zId, applyStamp: z.boolean(), applySignature: z.boolean(), confirmOfficial: z.boolean(), email: z.boolean() }),
  async (ctx, { id, ...input }, db) => {
    await D.publishDocument(ctx, db, id, input);
    return { data: null, message: "Document issued. The employee has been notified." };
  },
);

export const reviseDocAction = action(z.object({ id: zId, reason: zText(300, "Reason") }), async (ctx, { id, reason }, db) => {
  const r = await D.createDocumentRevision(ctx, db, id, reason);
  return { data: { id: r.id }, message: "Revision started." };
});

export const voidDocAction = action(z.object({ id: zId, reason: zText(300, "Reason") }), async (ctx, { id, reason }, db) => {
  await D.voidDocument(ctx, db, id, reason);
  return { data: null, message: "Document voided." };
});

export const requestDocAction = action(z.object({ type: z.string().max(40), purpose: zText(1000, "Purpose") }), async (ctx, input, db) => {
  await D.requestDocument(ctx, db, input);
  return { data: null, message: "Request sent to HR." };
});

export const cancelRequestAction = action(z.object({ id: zId }), async (ctx, { id }, db) => {
  await D.cancelDocumentRequest(ctx, db, id);
  return { data: null, message: "Request cancelled." };
});

export const declineRequestAction = action(z.object({ id: zId, note: zText(500, "Note") }), async (ctx, { id, note }, db) => {
  await D.rejectDocumentRequest(ctx, db, id, note);
  return { data: null, message: "Request declined. The employee has been told why." };
});

export const saveDocTemplateAction = action(
  z.object({
    id: zId.nullish(),
    type: z.string().max(40),
    name: zText(120, "Name"),
    subject: zOptText(300),
    body: z.string().min(1, "Write the letter text").max(20000),
    useLetterhead: z.boolean(),
    allowStamp: z.boolean(),
    allowSignature: z.boolean(),
    signatoryName: zOptText(120),
    signatoryTitle: zOptText(120),
  }),
  async (ctx, input, db) => {
    const t = await D.saveTemplate(ctx, db, input);
    return { data: { id: t.id }, message: "Template saved." };
  },
);

export const archiveDocTemplateAction = action(z.object({ id: zId, archived: z.boolean() }), async (ctx, { id, archived }, db) => {
  await D.setTemplateArchived(ctx, db, id, archived);
  return { data: null, message: archived ? "Template archived." : "Template restored." };
});

export const restoreDocTemplateVersionAction = action(z.object({ id: zId, version: z.number().int().min(1) }), async (ctx, { id, version }, db) => {
  await D.restoreTemplateVersion(ctx, db, id, version);
  return { data: null, message: `Version ${version} restored as the latest version.` };
});
