"use server";
import { z } from "zod";
import { action, zDate, zId, zOptText, zText } from "@/server/lib/action";
import { readOwnImport } from "@/server/services/files";
import * as S from "@/server/services/salary";
import { MONTHS } from "@/lib/dates";

const zLine = z.object({ label: z.string().max(60), amount: z.string().max(20), informational: z.boolean().optional() });
const zLines = z.array(zLine).max(30);
const zYear = z.number().int().min(2000).max(2100);
const zMonth = z.number().int().min(1).max(12);

const draftFields = {
  periodYear: zYear,
  periodMonth: zMonth,
  earnings: zLines,
  deductions: zLines,
  issueDate: zDate,
  notes: zOptText(500),
  designation: zOptText(80),
};

export const createSlipAction = action(z.object({ employeeId: zId, ...draftFields }), async (ctx, input, db) => {
  const slip = await S.createDraft(ctx, db, input);
  return { data: { id: slip.id }, message: "Draft saved." };
});

export const updateSlipAction = action(z.object({ id: zId, ...draftFields }), async (ctx, { id, ...input }, db) => {
  await S.updateDraft(ctx, db, id, input);
  return { data: { id }, message: "Draft saved." };
});

export const publishSlipAction = action(
  z.object({
    id: zId,
    applyStamp: z.boolean(),
    applySignature: z.boolean(),
    confirmOfficial: z.boolean(),
    email: z.enum(["none", "now", "scheduled"]),
    emailAt: z.string().datetime().nullish().transform((v) => v ?? null),
  }),
  async (ctx, { id, ...input }, db) => {
    const slip = await S.publishSlip(ctx, db, id, input);
    const emailed = input.email === "now" ? " It will be emailed in a minute." : input.email === "scheduled" ? " The email is scheduled." : "";
    return { data: { id: slip.id }, message: `Published to ${slip.employeeName}.${emailed}` };
  },
);

export const reviseSlipAction = action(z.object({ id: zId, reason: zText(300, "Reason") }), async (ctx, { id, reason }, db) => {
  const rev = await S.createRevision(ctx, db, id, reason);
  return { data: { id: rev.id }, message: `Revision ${rev.revision} started. Make the corrections and publish it to replace the original.` };
});

export const voidSlipAction = action(z.object({ id: zId, reason: zText(300, "Reason") }), async (ctx, { id, reason }, db) => {
  const was = await S.voidSlip(ctx, db, id, reason);
  return { data: null, message: was === "draft" ? "Draft discarded." : "Slip voided. The employee can no longer see it." };
});

export const scheduleMonthEmailsAction = action(z.object({ year: zYear, month: zMonth, at: z.string().datetime() }), async (ctx, input, db) => {
  const n = await S.scheduleMonthEmails(ctx, db, input);
  return { data: n, message: n ? `${n} salary slip ${n === 1 ? "email" : "emails"} scheduled for ${MONTHS[input.month - 1]} ${input.year}.` : "Every published slip for that month already has an email queued." };
});

export const saveSalaryTemplateAction = action(
  z.object({ id: zId.nullish(), name: zText(80, "Name"), earnings: zLines, deductions: zLines, archived: z.boolean().optional() }),
  async (ctx, input, db) => {
    const id = await S.saveTemplate(ctx, db, input);
    return { data: { id }, message: input.archived ? "Template archived." : "Template saved." };
  },
);

export const bulkCreateAction = action(
  z.object({
    employeeIds: z.array(zId).min(1, "Choose at least one employee").max(500),
    periodYear: zYear,
    periodMonth: zMonth,
    source: z.enum(["template", "previous"]),
    templateId: zId.nullish().transform((v) => v ?? null),
    issueDate: zDate,
  }),
  async (ctx, input, db) => S.bulkCreate(ctx, db, input),
);

const importFields = { fileId: zId, templateId: zId, periodYear: zYear, periodMonth: zMonth };

export const previewSalaryImportAction = action(z.object(importFields), async (ctx, { fileId, ...input }, db) => {
  const f = await readOwnImport(ctx, db, fileId);
  return S.previewImport(ctx, db, f.data, input);
});

export const commitSalaryImportAction = action(z.object({ ...importFields, issueDate: zDate }), async (ctx, { fileId, ...input }, db) => {
  const f = await readOwnImport(ctx, db, fileId);
  const results = await S.commitImport(ctx, db, f.data, input);
  const ok = results.filter((r) => r.ok).length;
  return { data: results, message: `${ok} ${ok === 1 ? "draft" : "drafts"} created.` };
});
