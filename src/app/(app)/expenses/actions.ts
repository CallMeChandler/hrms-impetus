"use server";
import { z } from "zod";
import { action, zDate, zId, zOptText, zText } from "@/server/lib/action";
import * as E from "@/server/services/expenses";
import { readOwnReceipt } from "@/server/services/files";
import { ocrReceipt } from "@/server/services/ocr";

const claim = z.object({
  title: zText(120, "Title"),
  categoryId: zId,
  amount: z.string().min(1, "Enter the amount").max(20),
  transactionDate: zDate,
  merchant: zOptText(120),
  purpose: zOptText(1000),
  projectRef: zOptText(120),
  invoiceNumber: zOptText(60),
  taxAmount: zOptText(20),
  gstin: zOptText(15),
  attachmentFileIds: z.array(zId).max(10),
});

export const saveClaimAction = action(z.object({ id: zId.nullish(), claim, submit: z.boolean() }), async (ctx, { id, claim: input, submit }, db) => {
  const c = await E.saveClaim(ctx, db, id ?? null, input, submit);
  const dup = c.duplicateReceiptOf || c.possibleDuplicateOf;
  return {
    data: { id: c.id },
    message: submit ? (dup ? "Submitted. It looks similar to another claim, so the reviewer will check it." : "Submitted for approval.") : "Draft saved.",
  };
});

export const deleteClaimAction = action(z.object({ id: zId }), async (ctx, { id }, db) => {
  await E.deleteDraft(ctx, db, id);
  return { data: null, message: "Draft deleted." };
});

export const reviewClaimAction = action(
  z.object({ id: zId, decision: z.enum(["approve", "reject", "clarify"]), comment: zOptText(1000), approvedAmount: zOptText(20), adjustmentReason: zOptText(500) }),
  async (ctx, { id, ...input }, db) => {
    await E.reviewClaim(ctx, db, id, input);
    return { data: null, message: input.decision === "approve" ? "Approved." : input.decision === "reject" ? "Rejected." : "Sent back for clarification." };
  },
);

export const reimburseClaimAction = action(z.object({ id: zId, paymentDate: zDate, paymentReference: zText(80, "Payment reference") }), async (ctx, { id, ...input }, db) => {
  await E.markReimbursed(ctx, db, id, input);
  return { data: null, message: "Marked as reimbursed. The employee has been notified." };
});

export const commentClaimAction = action(z.object({ id: zId, comment: zText(1000, "Comment") }), async (ctx, { id, comment }, db) => {
  await E.addComment(ctx, db, id, comment);
  return { data: null, message: "Comment added." };
});

/** Reads a receipt with local OCR. Never invents values: missing fields come back as null. */
export const readReceiptAction = action(z.object({ fileId: zId }), async (ctx, { fileId }, db) => {
  const stored = await readOwnReceipt(ctx, db, fileId);
  return ocrReceipt(stored.data, stored.file.mimeType);
});
