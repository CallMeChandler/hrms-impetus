import "server-only";
import { and, asc, desc, eq, gte, inArray, lte, ne, notInArray, sql } from "drizzle-orm";
import type { Tx } from "../db";
import { branches, employees, expenseAttachments, expenseCategories, expenseClaims, expenseEvents, files, users } from "../db/schema";
import { AuthError, assertCan, branchFilter, can, getUserByEmployee, isSelf, usersWithPermission, type Ctx } from "../auth/context";
import { audit, nextRef } from "../lib/audit";
import { UserError } from "../lib/errors";
import { assertOwnUploads } from "./files";
import { notify } from "./notifications";
import { compareMoney, formatINR, isValidMoney, normalizeMoney } from "@/lib/money";
import { formatDate, todayIn } from "@/lib/dates";

export type ExpenseStatus = "draft" | "submitted" | "clarification" | "approved" | "rejected" | "reimbursed";

/** Allowed transitions. Anything else is rejected by the server. */
export const TRANSITIONS: Record<ExpenseStatus, ExpenseStatus[]> = {
  draft: ["submitted"],
  submitted: ["approved", "rejected", "clarification"],
  clarification: ["submitted"],
  approved: ["reimbursed"],
  rejected: [],
  reimbursed: [],
};

export function canTransition(from: ExpenseStatus, to: ExpenseStatus) {
  return TRANSITIONS[from]?.includes(to) ?? false;
}

export type ClaimInput = {
  title: string;
  categoryId: string;
  amount: string;
  transactionDate: string;
  merchant: string | null;
  purpose: string | null;
  projectRef: string | null;
  invoiceNumber: string | null;
  taxAmount: string | null;
  gstin: string | null;
  attachmentFileIds: string[];
};

function validate(input: ClaimInput) {
  const amount = input.amount.replace(/,/g, "").trim();
  if (!isValidMoney(amount) || compareMoney(amount, "0") <= 0) throw new UserError("Enter an amount greater than zero.", { amount: "Enter a valid amount" });
  if (input.taxAmount && (!isValidMoney(input.taxAmount.replace(/,/g, "")) || compareMoney(input.taxAmount.replace(/,/g, ""), amount) > 0)) {
    throw new UserError("The tax amount can't be more than the total.", { taxAmount: "Check the tax amount" });
  }
  if (input.transactionDate > todayIn()) throw new UserError("The transaction date can't be in the future.", { transactionDate: "Can't be in the future" });
  if (input.gstin && !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(input.gstin.toUpperCase())) {
    throw new UserError("That GSTIN doesn't look right. It should be 15 characters, like 07AAAAA0000A1Z5.", { gstin: "Check the GSTIN" });
  }
  return {
    title: input.title,
    categoryId: input.categoryId,
    amount: normalizeMoney(amount),
    transactionDate: input.transactionDate,
    merchant: input.merchant,
    purpose: input.purpose,
    projectRef: input.projectRef,
    invoiceNumber: input.invoiceNumber,
    taxAmount: input.taxAmount ? normalizeMoney(input.taxAmount.replace(/,/g, "")) : null,
    gstin: input.gstin?.toUpperCase() ?? null,
  };
}

async function event(tx: Tx, claimId: string, ctx: Ctx, action: string, from: string | null, to: string | null, comment: string | null) {
  await tx.insert(expenseEvents).values({ claimId, actorUserId: ctx.user.id, action, fromStatus: from, toStatus: to, comment });
}

async function setAttachments(tx: Tx, claimId: string, fileIds: string[]) {
  await tx.delete(expenseAttachments).where(eq(expenseAttachments.claimId, claimId));
  if (fileIds.length) await tx.insert(expenseAttachments).values([...new Set(fileIds)].map((fileId) => ({ claimId, fileId })));
}

export async function saveClaim(ctx: Ctx, db: Tx, id: string | null, input: ClaimInput, submit: boolean) {
  const emp = ctx.employee;
  if (!emp) throw new UserError("Only employees can submit expenses.");
  const values = validate(input);
  const cat = await db.query.expenseCategories.findFirst({ where: eq(expenseCategories.id, input.categoryId) });
  if (!cat || cat.archived) throw new UserError("Choose a category.", { categoryId: "Choose a category" });
  if (input.attachmentFileIds.length > 10) throw new UserError("Attach up to 10 files.");

  let existing: typeof expenseClaims.$inferSelect | undefined;
  if (id) {
    existing = await db.query.expenseClaims.findFirst({ where: eq(expenseClaims.id, id) });
    if (!existing || existing.employeeId !== emp.id) throw new UserError("This claim no longer exists.");
    if (!["draft", "clarification"].includes(existing.status)) throw new UserError("Submitted claims can't be edited unless the reviewer asks for clarification.");
  }
  const current = existing ? await db.select().from(expenseAttachments).where(eq(expenseAttachments.claimId, existing.id)) : [];
  const newFiles = input.attachmentFileIds.filter((f) => !current.some((c) => c.fileId === f));
  await assertOwnUploads(ctx, db, newFiles);
  if (submit && !input.attachmentFileIds.length) throw new UserError("Attach the bill or receipt before submitting.", { attachments: "Attach a receipt" });

  // Exact duplicate receipt on another active claim: block (prevents double reimbursement).
  let duplicateReceiptOf: string | null = null;
  if (input.attachmentFileIds.length) {
    const hashes = (await db.select({ sha: files.sha256 }).from(files).where(inArray(files.id, input.attachmentFileIds))).map((r) => r.sha);
    const dup = await db
      .select({ claimId: expenseClaims.id, refNo: expenseClaims.refNo, employeeId: expenseClaims.employeeId })
      .from(expenseAttachments)
      .innerJoin(files, eq(files.id, expenseAttachments.fileId))
      .innerJoin(expenseClaims, eq(expenseClaims.id, expenseAttachments.claimId))
      .where(and(inArray(files.sha256, hashes), notInArray(expenseClaims.status, ["rejected"]), existing ? ne(expenseClaims.id, existing.id) : undefined))
      .limit(1);
    if (dup.length) {
      if (dup[0].employeeId === emp.id) throw new UserError(`This receipt is already attached to your claim ${dup[0].refNo}.`, { attachments: "Duplicate receipt" });
      duplicateReceiptOf = dup[0].claimId;
    }
  }
  // Heuristic: same amount and date (and merchant if given) on another active claim of the employee.
  const possible = await db
    .select({ id: expenseClaims.id, merchant: expenseClaims.merchant })
    .from(expenseClaims)
    .where(
      and(
        eq(expenseClaims.employeeId, emp.id),
        eq(expenseClaims.amount, values.amount),
        eq(expenseClaims.transactionDate, values.transactionDate),
        notInArray(expenseClaims.status, ["rejected", "draft"]),
        existing ? ne(expenseClaims.id, existing.id) : undefined,
      ),
    );
  const possibleDuplicateOf =
    possible.find((p) => !values.merchant || !p.merchant || p.merchant.toLowerCase() === values.merchant.toLowerCase())?.id ?? null;

  return db.transaction(async (tx) => {
    let claim: typeof expenseClaims.$inferSelect;
    const status: ExpenseStatus = submit ? "submitted" : (existing?.status as ExpenseStatus) ?? "draft";
    if (existing) {
      [claim] = await tx
        .update(expenseClaims)
        .set({ ...values, status, possibleDuplicateOf, duplicateReceiptOf, submittedAt: submit ? new Date() : existing.submittedAt, updatedAt: new Date() })
        .where(eq(expenseClaims.id, existing.id))
        .returning();
    } else {
      const refNo = await nextRef(tx, "EXP");
      [claim] = await tx
        .insert(expenseClaims)
        .values({ ...values, refNo, employeeId: emp.id, status, possibleDuplicateOf, duplicateReceiptOf, submittedAt: submit ? new Date() : null })
        .returning();
      await event(tx, claim.id, ctx, "created", null, "draft", null);
    }
    await setAttachments(tx, claim.id, input.attachmentFileIds);
    if (submit) {
      await event(tx, claim.id, ctx, existing?.status === "clarification" ? "resubmitted" : "submitted", existing?.status ?? "draft", "submitted", null);
      await audit(tx, ctx, { action: "expense.submit", entityType: "expense_claim", entityId: claim.id, summary: `Submitted expense ${claim.refNo} for ${formatINR(claim.amount, { symbol: true })}` });
      const approvers = (await usersWithPermission(tx, "expenses.approve", emp.branchId)).filter((u) => u.id !== ctx.user.id).map((u) => u.id);
      await notify(tx, {
        userIds: approvers,
        type: "expense",
        title: `${emp.fullName} submitted an expense of ${formatINR(claim.amount, { symbol: true })}`,
        body: `${claim.title} (${cat.name})`,
        link: `/expenses/${claim.id}`,
        email: { subject: `Expense claim from ${emp.fullName}`, paragraphs: [`${emp.fullName} submitted "${claim.title}" for ${formatINR(claim.amount, { symbol: true })} (${cat.name}), dated ${formatDate(claim.transactionDate, "long")}.`], actionLabel: "Review claim" },
        createdBy: ctx.user.id,
      });
    }
    return claim;
  });
}

export async function deleteDraft(ctx: Ctx, db: Tx, id: string) {
  const c = await db.query.expenseClaims.findFirst({ where: eq(expenseClaims.id, id) });
  if (!c || !isSelf(ctx, c.employeeId)) throw new UserError("This claim no longer exists.");
  if (c.status !== "draft") throw new UserError("Only drafts can be deleted.");
  await db.delete(expenseClaims).where(and(eq(expenseClaims.id, id), eq(expenseClaims.status, "draft")));
}

export async function getClaim(ctx: Ctx, db: Tx, id: string) {
  const [row] = await db
    .select({ c: expenseClaims, categoryName: expenseCategories.name, employeeName: employees.fullName, employeeCode: employees.employeeCode, branchId: employees.branchId, branchName: branches.name })
    .from(expenseClaims)
    .innerJoin(employees, eq(employees.id, expenseClaims.employeeId))
    .innerJoin(branches, eq(branches.id, employees.branchId))
    .innerJoin(expenseCategories, eq(expenseCategories.id, expenseClaims.categoryId))
    .where(eq(expenseClaims.id, id));
  if (!row) return null;
  const own = isSelf(ctx, row.c.employeeId);
  const reviewer = !own && (can(ctx, "expenses.view", row.branchId) || can(ctx, "expenses.approve", row.branchId) || can(ctx, "expenses.reimburse", row.branchId));
  if (!own && !reviewer) return null;
  const attachments = await db
    .select({ id: files.id, name: files.originalName, mimeType: files.mimeType, size: files.size })
    .from(expenseAttachments)
    .innerJoin(files, eq(files.id, expenseAttachments.fileId))
    .where(eq(expenseAttachments.claimId, id));
  const events = await db
    .select({ e: expenseEvents, actor: users.displayName })
    .from(expenseEvents)
    .leftJoin(users, eq(users.id, expenseEvents.actorUserId))
    .where(eq(expenseEvents.claimId, id))
    .orderBy(asc(expenseEvents.createdAt));
  const dupOf = row.c.possibleDuplicateOf ?? row.c.duplicateReceiptOf;
  const dupRef = dupOf ? (await db.query.expenseClaims.findFirst({ where: eq(expenseClaims.id, dupOf) }))?.refNo ?? null : null;
  return {
    ...row,
    attachments,
    events,
    dupRef,
    own,
    can: {
      approve: reviewer && row.c.status === "submitted" && can(ctx, "expenses.approve", row.branchId),
      reject: reviewer && row.c.status === "submitted" && can(ctx, "expenses.reject", row.branchId),
      reimburse: reviewer && row.c.status === "approved" && can(ctx, "expenses.reimburse", row.branchId),
      edit: own && ["draft", "clarification"].includes(row.c.status),
    },
  };
}

export async function reviewClaim(
  ctx: Ctx,
  db: Tx,
  id: string,
  input: { decision: "approve" | "reject" | "clarify"; comment: string | null; approvedAmount: string | null; adjustmentReason: string | null },
) {
  const c = await db.query.expenseClaims.findFirst({ where: eq(expenseClaims.id, id) });
  if (!c) throw new UserError("This claim no longer exists.");
  const emp = (await db.query.employees.findFirst({ where: eq(employees.id, c.employeeId) }))!;
  if (isSelf(ctx, emp.id)) throw new AuthError("You can't review your own expense claim.");
  assertCan(ctx, input.decision === "reject" ? "expenses.reject" : "expenses.approve", emp.branchId);
  const to: ExpenseStatus = input.decision === "approve" ? "approved" : input.decision === "reject" ? "rejected" : "clarification";
  if (!canTransition(c.status as ExpenseStatus, to)) throw new UserError(`A ${c.status} claim can't be ${to}.`);
  if (input.decision !== "approve" && !input.comment) throw new UserError("Add a comment so the employee knows why.", { comment: "Required" });
  let approvedAmount: string | null = null;
  if (input.decision === "approve") {
    approvedAmount = input.approvedAmount ? normalizeMoney(input.approvedAmount.replace(/,/g, "")) : c.amount;
    if (compareMoney(approvedAmount, "0") <= 0 || compareMoney(approvedAmount, c.amount) > 0) {
      throw new UserError("The approved amount must be more than zero and no more than the claimed amount.", { approvedAmount: "Check the amount" });
    }
    if (compareMoney(approvedAmount, c.amount) !== 0 && !input.adjustmentReason) {
      throw new UserError("Explain why the approved amount differs from the claim.", { adjustmentReason: "Required" });
    }
  }
  return db.transaction(async (tx) => {
    const upd = await tx
      .update(expenseClaims)
      .set({
        status: to,
        reviewerId: ctx.user.id,
        reviewedAt: new Date(),
        approvedAmount: input.decision === "approve" ? approvedAmount : c.approvedAmount,
        adjustmentReason: input.decision === "approve" ? input.adjustmentReason : c.adjustmentReason,
        updatedAt: new Date(),
      })
      .where(and(eq(expenseClaims.id, id), eq(expenseClaims.status, c.status)))
      .returning();
    if (!upd.length) throw new UserError("Someone else just updated this claim.");
    const comment = [input.comment, input.decision === "approve" && approvedAmount !== c.amount ? `Approved ${formatINR(approvedAmount!, { symbol: true })}: ${input.adjustmentReason}` : null].filter(Boolean).join("\n");
    await event(tx, id, ctx, input.decision === "clarify" ? "clarification_requested" : to, c.status, to, comment || null);
    await audit(tx, ctx, { action: `expense.${input.decision}`, entityType: "expense_claim", entityId: id, summary: `${to === "approved" ? "Approved" : to === "rejected" ? "Rejected" : "Asked for clarification on"} ${c.refNo} (${emp.fullName})`, metadata: { approvedAmount } });
    const owner = await getUserByEmployee(tx, emp.id);
    if (owner) {
      const verb = to === "approved" ? "approved" : to === "rejected" ? "rejected" : "needs clarification";
      await notify(tx, {
        userIds: [owner.id],
        type: "expense",
        title: `Your expense ${c.refNo} ${verb}`,
        body: comment || c.title,
        link: `/expenses/${id}`,
        email: { subject: `Expense ${c.refNo} ${verb}`, paragraphs: [`Your claim "${c.title}" for ${formatINR(c.amount, { symbol: true })} ${to === "clarification" ? "needs clarification" : `was ${verb}`}.`, ...(comment ? [comment] : [])] },
        createdBy: ctx.user.id,
      });
    }
    if (to === "approved") {
      const payers = (await usersWithPermission(tx, "expenses.reimburse", emp.branchId)).filter((u) => u.id !== owner?.id).map((u) => u.id);
      await notify(tx, { userIds: payers, type: "expense", title: `${c.refNo} is approved and ready to reimburse`, body: `${emp.fullName}, ${formatINR(approvedAmount!, { symbol: true })}`, link: `/expenses/${id}` });
    }
    return upd[0];
  });
}

export async function markReimbursed(ctx: Ctx, db: Tx, id: string, input: { paymentDate: string; paymentReference: string }) {
  const c = await db.query.expenseClaims.findFirst({ where: eq(expenseClaims.id, id) });
  if (!c) throw new UserError("This claim no longer exists.");
  const emp = (await db.query.employees.findFirst({ where: eq(employees.id, c.employeeId) }))!;
  if (isSelf(ctx, emp.id)) throw new AuthError("You can't mark your own claim as reimbursed.");
  assertCan(ctx, "expenses.reimburse", emp.branchId);
  if (!canTransition(c.status as ExpenseStatus, "reimbursed")) throw new UserError(c.status === "reimbursed" ? "This claim is already reimbursed." : "Only approved claims can be reimbursed.");
  if (input.paymentDate > todayIn()) throw new UserError("The payment date can't be in the future.");
  return db.transaction(async (tx) => {
    // Conditional update: a second click or a parallel request can't reimburse twice.
    const upd = await tx
      .update(expenseClaims)
      .set({ status: "reimbursed", reimbursedAt: new Date(), reimbursedBy: ctx.user.id, paymentDate: input.paymentDate, paymentReference: input.paymentReference, updatedAt: new Date() })
      .where(and(eq(expenseClaims.id, id), eq(expenseClaims.status, "approved")))
      .returning();
    if (!upd.length) throw new UserError("This claim was already reimbursed.");
    await event(tx, id, ctx, "reimbursed", "approved", "reimbursed", `Paid on ${formatDate(input.paymentDate)}, reference ${input.paymentReference}`);
    await audit(tx, ctx, { action: "expense.reimburse", entityType: "expense_claim", entityId: id, summary: `Marked ${c.refNo} as reimbursed (${formatINR(c.approvedAmount ?? c.amount, { symbol: true })}, ref ${input.paymentReference})` });
    const owner = await getUserByEmployee(tx, emp.id);
    if (owner) {
      await notify(tx, {
        userIds: [owner.id],
        type: "expense",
        title: `${c.refNo} was reimbursed`,
        body: `${formatINR(c.approvedAmount ?? c.amount, { symbol: true })} paid on ${formatDate(input.paymentDate)}`,
        link: `/expenses/${id}`,
        email: { subject: `Expense ${c.refNo} reimbursed`, paragraphs: [`${formatINR(c.approvedAmount ?? c.amount, { symbol: true })} for "${c.title}" was paid on ${formatDate(input.paymentDate, "long")}. Payment reference: ${input.paymentReference}.`] },
        createdBy: ctx.user.id,
      });
    }
    return upd[0];
  });
}

export async function addComment(ctx: Ctx, db: Tx, id: string, comment: string) {
  const found = await getClaim(ctx, db, id);
  if (!found) throw new UserError("This claim no longer exists.");
  await event(db, id, ctx, "comment", null, null, comment);
}

export async function listClaims(
  ctx: Ctx,
  db: Tx,
  f: { mine?: boolean; status?: string; employeeId?: string; branchId?: string; categoryId?: string; from?: string; to?: string },
) {
  const where = [];
  if (f.mine) {
    if (!ctx.employee) return [];
    where.push(eq(expenseClaims.employeeId, ctx.employee.id));
  } else {
    const scope = branchFilter(ctx, "expenses.view");
    if (Array.isArray(scope) && !scope.length) throw new AuthError();
    if (scope) where.push(inArray(employees.branchId, scope));
    where.push(ne(expenseClaims.status, "draft"));
    if (f.employeeId) where.push(eq(expenseClaims.employeeId, f.employeeId));
    if (f.branchId) where.push(eq(employees.branchId, f.branchId));
  }
  if (f.status) where.push(eq(expenseClaims.status, f.status));
  if (f.categoryId) where.push(eq(expenseClaims.categoryId, f.categoryId));
  if (f.from) where.push(gte(expenseClaims.transactionDate, f.from));
  if (f.to) where.push(lte(expenseClaims.transactionDate, f.to));
  return db
    .select({ c: expenseClaims, categoryName: expenseCategories.name, employeeName: employees.fullName, employeeCode: employees.employeeCode, branchName: branches.name, branchId: employees.branchId })
    .from(expenseClaims)
    .innerJoin(employees, eq(employees.id, expenseClaims.employeeId))
    .innerJoin(branches, eq(branches.id, employees.branchId))
    .innerJoin(expenseCategories, eq(expenseCategories.id, expenseClaims.categoryId))
    .where(and(...where))
    .orderBy(desc(expenseClaims.createdAt))
    .limit(1000);
}

export async function expenseStats(ctx: Ctx, db: Tx, f: { from: string; to: string; branchId?: string | null }) {
  const scope = branchFilter(ctx, "expenses.view");
  if (Array.isArray(scope) && !scope.length) return null;
  const where = [ne(expenseClaims.status, "draft"), gte(expenseClaims.transactionDate, f.from), lte(expenseClaims.transactionDate, f.to)];
  if (scope) where.push(inArray(employees.branchId, scope));
  if (f.branchId) where.push(eq(employees.branchId, f.branchId));
  const byStatus = await db
    .select({ status: expenseClaims.status, n: sql<number>`count(*)::int`, total: sql<string>`coalesce(sum(coalesce(${expenseClaims.approvedAmount}, ${expenseClaims.amount})),0)::text` })
    .from(expenseClaims)
    .innerJoin(employees, eq(employees.id, expenseClaims.employeeId))
    .where(and(...where))
    .groupBy(expenseClaims.status);
  const byMonth = await db
    .select({ month: sql<string>`to_char(${expenseClaims.transactionDate}, 'YYYY-MM')`, total: sql<string>`coalesce(sum(${expenseClaims.amount}),0)::text`, reimbursed: sql<string>`coalesce(sum(case when ${expenseClaims.status}='reimbursed' then coalesce(${expenseClaims.approvedAmount}, ${expenseClaims.amount}) else 0 end),0)::text` })
    .from(expenseClaims)
    .innerJoin(employees, eq(employees.id, expenseClaims.employeeId))
    .where(and(...where, ne(expenseClaims.status, "rejected")))
    .groupBy(sql`1`)
    .orderBy(sql`1`);
  const byCategory = await db
    .select({ name: expenseCategories.name, total: sql<string>`coalesce(sum(${expenseClaims.amount}),0)::text` })
    .from(expenseClaims)
    .innerJoin(employees, eq(employees.id, expenseClaims.employeeId))
    .innerJoin(expenseCategories, eq(expenseCategories.id, expenseClaims.categoryId))
    .where(and(...where, ne(expenseClaims.status, "rejected")))
    .groupBy(expenseCategories.name)
    .orderBy(desc(sql`2`));
  const byBranch = await db
    .select({ name: branches.name, total: sql<string>`coalesce(sum(${expenseClaims.amount}),0)::text` })
    .from(expenseClaims)
    .innerJoin(employees, eq(employees.id, expenseClaims.employeeId))
    .innerJoin(branches, eq(branches.id, employees.branchId))
    .where(and(...where, ne(expenseClaims.status, "rejected")))
    .groupBy(branches.name);
  return { byStatus, byMonth, byCategory, byBranch };
}

export async function categories(db: Tx, includeArchived = false) {
  return db.select().from(expenseCategories).where(includeArchived ? undefined : eq(expenseCategories.archived, false)).orderBy(asc(expenseCategories.sortOrder), asc(expenseCategories.name));
}

export async function saveCategory(ctx: Ctx, db: Tx, input: { id?: string | null; name: string; archived?: boolean }) {
  assertCan(ctx, "expenses.manage");
  if (input.id) {
    await db.update(expenseCategories).set({ name: input.name, archived: input.archived ?? false }).where(eq(expenseCategories.id, input.id));
  } else {
    const [{ n }] = await db.select({ n: sql<number>`coalesce(max(sort_order),0)+1` }).from(expenseCategories);
    await db.insert(expenseCategories).values({ name: input.name, sortOrder: n });
  }
  await audit(db, ctx, { action: "expense.category_save", entityType: "expense_category", entityId: input.id ?? null, summary: `Saved expense category ${input.name}` });
}

export async function pendingReimbursementForEmployee(db: Tx, employeeId: string) {
  return db
    .select({ id: expenseClaims.id, refNo: expenseClaims.refNo, title: expenseClaims.title, status: expenseClaims.status, amount: expenseClaims.amount, approvedAmount: expenseClaims.approvedAmount })
    .from(expenseClaims)
    .where(and(eq(expenseClaims.employeeId, employeeId), inArray(expenseClaims.status, ["submitted", "clarification", "approved"])));
}

/** Excel export of claims within the user's expenses.export scope. */
export async function exportClaims(ctx: Ctx, db: Tx, f: { from?: string; to?: string; status?: string }) {
  const scope = branchFilter(ctx, "expenses.export");
  if (Array.isArray(scope) && !scope.length) throw new AuthError();
  const rows = (await listClaims(ctx, db, f)).filter((r) => !scope || scope.includes(r.branchId));
  const { default: ExcelJS } = await import("exceljs");
  const { addTableSheet, workbookBuffer } = await import("../lib/sheets");
  const wb = new ExcelJS.Workbook();
  addTableSheet(
    wb,
    "Expenses",
    [
      { header: "Reference", key: "ref", width: 18 },
      { header: "Employee", key: "employee", width: 24 },
      { header: "Employee ID", key: "code", width: 14 },
      { header: "Office", key: "branch", width: 12 },
      { header: "Title", key: "title", width: 30 },
      { header: "Category", key: "category", width: 20 },
      { header: "Date", key: "date", width: 12 },
      { header: "Merchant", key: "merchant", width: 22 },
      { header: "Invoice number", key: "invoice", width: 16 },
      { header: "GSTIN", key: "gstin", width: 18 },
      { header: "Claimed (INR)", key: "amount", width: 14 },
      { header: "Tax (INR)", key: "tax", width: 12 },
      { header: "Approved (INR)", key: "approved", width: 14 },
      { header: "Status", key: "status", width: 14 },
      { header: "Paid on", key: "paid", width: 12 },
      { header: "Payment reference", key: "payref", width: 20 },
      { header: "Purpose", key: "purpose", width: 40 },
    ],
    rows.map((r) => ({
      ref: r.c.refNo,
      employee: r.employeeName,
      code: r.employeeCode,
      branch: r.branchName,
      title: r.c.title,
      category: r.categoryName,
      date: r.c.transactionDate,
      merchant: r.c.merchant,
      invoice: r.c.invoiceNumber,
      gstin: r.c.gstin,
      amount: Number(r.c.amount),
      tax: r.c.taxAmount ? Number(r.c.taxAmount) : null,
      approved: r.c.approvedAmount ? Number(r.c.approvedAmount) : null,
      status: r.c.status,
      paid: r.c.paymentDate,
      payref: r.c.paymentReference,
      purpose: r.c.purpose,
    })),
  );
  await audit(db, ctx, { action: "expense.export", entityType: "expense_claim", summary: `Exported ${rows.length} expense claims` });
  return workbookBuffer(wb);
}
