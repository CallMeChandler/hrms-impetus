import "server-only";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import type { Tx } from "../db";
import { checklistTemplates, employeeChecklistItems, employeeChecklists, employees, expenseClaims, branches, type ChecklistTemplateItem } from "../db/schema";
import { AuthError, assertCan, branchFilter, can, isSelf, type Ctx } from "../auth/context";
import { audit } from "../lib/audit";
import { UserError } from "../lib/errors";
import { sumMoney } from "@/lib/money";

export type ChecklistKind = "onboarding" | "offboarding";

export async function listChecklistTemplates(ctx: Ctx, db: Tx) {
  assertCan(ctx, "onboarding.manage");
  return db.select().from(checklistTemplates).where(eq(checklistTemplates.archived, false)).orderBy(asc(checklistTemplates.kind), asc(checklistTemplates.name));
}

export async function saveChecklistTemplate(ctx: Ctx, db: Tx, input: { id?: string | null; kind: ChecklistKind; name: string; items: ChecklistTemplateItem[] }) {
  assertCan(ctx, "onboarding.manage");
  const items = input.items.map((i) => ({ title: i.title.trim(), ...(i.description?.trim() ? { description: i.description.trim() } : {}) })).filter((i) => i.title);
  if (!input.name.trim()) throw new UserError("Give the checklist a name.", { name: "Required" });
  if (!items.length) throw new UserError("Add at least one item.");
  if (input.id) {
    const [row] = await db.update(checklistTemplates).set({ name: input.name.trim(), kind: input.kind, items }).where(eq(checklistTemplates.id, input.id)).returning();
    await audit(db, ctx, { action: "checklist_template.update", entityType: "checklist_template", entityId: row.id, summary: `Edited checklist "${row.name}"` });
    return row;
  }
  const [row] = await db.insert(checklistTemplates).values({ kind: input.kind, name: input.name.trim(), items }).returning();
  await audit(db, ctx, { action: "checklist_template.create", entityType: "checklist_template", entityId: row.id, summary: `Created checklist "${row.name}"` });
  return row;
}

export async function archiveChecklistTemplate(ctx: Ctx, db: Tx, id: string) {
  assertCan(ctx, "onboarding.manage");
  await db.update(checklistTemplates).set({ archived: true }).where(eq(checklistTemplates.id, id));
}

async function loadEmp(db: Tx, employeeId: string) {
  const emp = await db.query.employees.findFirst({ where: eq(employees.id, employeeId) });
  if (!emp) throw new UserError("This employee no longer exists.");
  return emp;
}

export async function startChecklist(ctx: Ctx, db: Tx, input: { employeeId: string; templateId: string }) {
  const emp = await loadEmp(db, input.employeeId);
  assertCan(ctx, "onboarding.manage", emp.branchId);
  const t = await db.query.checklistTemplates.findFirst({ where: eq(checklistTemplates.id, input.templateId) });
  if (!t || t.archived) throw new UserError("This checklist template isn't available.");
  const open = await db.query.employeeChecklists.findFirst({
    where: and(eq(employeeChecklists.employeeId, emp.id), eq(employeeChecklists.kind, t.kind), eq(employeeChecklists.status, "open")),
  });
  if (open) throw new UserError(`${emp.fullName} already has an open ${t.kind} checklist.`);
  return db.transaction(async (tx) => {
    const [cl] = await tx.insert(employeeChecklists).values({ employeeId: emp.id, kind: t.kind, name: t.name, createdBy: ctx.user.id }).returning();
    await tx.insert(employeeChecklistItems).values(t.items.map((i, idx) => ({ checklistId: cl.id, title: i.title, description: i.description ?? null, sortOrder: idx })));
    await audit(tx, ctx, { action: `${t.kind}.start`, entityType: "employee", entityId: emp.id, summary: `Started ${t.kind} for ${emp.fullName}` });
    return cl;
  });
}

export async function toggleItem(ctx: Ctx, db: Tx, itemId: string, done: boolean, note?: string | null) {
  const [row] = await db
    .select({ item: employeeChecklistItems, cl: employeeChecklists, branchId: employees.branchId })
    .from(employeeChecklistItems)
    .innerJoin(employeeChecklists, eq(employeeChecklists.id, employeeChecklistItems.checklistId))
    .innerJoin(employees, eq(employees.id, employeeChecklists.employeeId))
    .where(eq(employeeChecklistItems.id, itemId));
  if (!row) throw new UserError("This item no longer exists.");
  assertCan(ctx, "onboarding.manage", row.branchId);
  if (row.cl.status !== "open") throw new UserError("This checklist is already complete.");
  await db
    .update(employeeChecklistItems)
    .set({ done, doneBy: done ? ctx.user.id : null, doneAt: done ? new Date() : null, note: note === undefined ? row.item.note : note })
    .where(eq(employeeChecklistItems.id, itemId));
}

export async function addItem(ctx: Ctx, db: Tx, checklistId: string, title: string) {
  const cl = await db.query.employeeChecklists.findFirst({ where: eq(employeeChecklists.id, checklistId) });
  if (!cl) throw new UserError("This checklist no longer exists.");
  const emp = await loadEmp(db, cl.employeeId);
  assertCan(ctx, "onboarding.manage", emp.branchId);
  if (!title.trim()) throw new UserError("Describe the task.");
  const count = (await db.select({ id: employeeChecklistItems.id }).from(employeeChecklistItems).where(eq(employeeChecklistItems.checklistId, checklistId))).length;
  await db.insert(employeeChecklistItems).values({ checklistId, title: title.trim(), sortOrder: count });
}

export async function completeChecklist(ctx: Ctx, db: Tx, checklistId: string) {
  const cl = await db.query.employeeChecklists.findFirst({ where: eq(employeeChecklists.id, checklistId) });
  if (!cl) throw new UserError("This checklist no longer exists.");
  const emp = await loadEmp(db, cl.employeeId);
  assertCan(ctx, "onboarding.manage", emp.branchId);
  const items = await db.select().from(employeeChecklistItems).where(eq(employeeChecklistItems.checklistId, checklistId));
  const left = items.filter((i) => !i.done).length;
  if (left) throw new UserError(`${left} ${left === 1 ? "item is" : "items are"} still open.`);
  await db.update(employeeChecklists).set({ status: "completed", completedAt: new Date() }).where(eq(employeeChecklists.id, checklistId));
  await audit(db, ctx, { action: `${cl.kind}.complete`, entityType: "employee", entityId: emp.id, summary: `Completed ${cl.kind} for ${emp.fullName}` });
}

export async function checklistsForEmployee(ctx: Ctx, db: Tx, employeeId: string) {
  const emp = await loadEmp(db, employeeId);
  if (!can(ctx, "onboarding.manage", emp.branchId) && !isSelf(ctx, emp.id)) throw new AuthError();
  const lists = await db.select().from(employeeChecklists).where(eq(employeeChecklists.employeeId, employeeId)).orderBy(desc(employeeChecklists.createdAt));
  const items = lists.length
    ? await db.select().from(employeeChecklistItems).where(inArray(employeeChecklistItems.checklistId, lists.map((l) => l.id))).orderBy(asc(employeeChecklistItems.sortOrder))
    : [];
  return lists.map((l) => ({ ...l, items: items.filter((i) => i.checklistId === l.id) }));
}

/** Board of open onboarding and offboarding checklists, with progress. */
export async function checklistBoard(ctx: Ctx, db: Tx) {
  assertCan(ctx, "onboarding.manage");
  const scope = branchFilter(ctx, "onboarding.manage");
  const lists = await db
    .select({ cl: employeeChecklists, name: employees.fullName, code: employees.employeeCode, joiningDate: employees.joiningDate, lastWorkingDate: employees.lastWorkingDate, status: employees.status, branch: branches.name, photoFileId: employees.photoFileId })
    .from(employeeChecklists)
    .innerJoin(employees, eq(employees.id, employeeChecklists.employeeId))
    .leftJoin(branches, eq(branches.id, employees.branchId))
    .where(and(eq(employeeChecklists.status, "open"), scope ? inArray(employees.branchId, scope) : undefined))
    .orderBy(desc(employeeChecklists.createdAt));
  const items = lists.length
    ? await db.select({ checklistId: employeeChecklistItems.checklistId, done: employeeChecklistItems.done }).from(employeeChecklistItems).where(inArray(employeeChecklistItems.checklistId, lists.map((l) => l.cl.id)))
    : [];
  return lists.map((l) => {
    const mine = items.filter((i) => i.checklistId === l.cl.id);
    return { ...l, total: mine.length, done: mine.filter((i) => i.done).length };
  });
}

/** What still needs settling before someone leaves: unpaid expense claims. */
export async function exitSettlement(ctx: Ctx, db: Tx, employeeId: string) {
  const emp = await loadEmp(db, employeeId);
  assertCan(ctx, "onboarding.manage", emp.branchId);
  const claims = await db
    .select({ id: expenseClaims.id, title: expenseClaims.title, status: expenseClaims.status, amount: expenseClaims.amount, approvedAmount: expenseClaims.approvedAmount })
    .from(expenseClaims)
    .where(and(eq(expenseClaims.employeeId, employeeId), inArray(expenseClaims.status, ["submitted", "clarification", "approved"])));
  return {
    claims,
    outstanding: sumMoney(claims.filter((c) => c.status === "approved").map((c) => c.approvedAmount ?? c.amount)),
    pendingReview: claims.filter((c) => c.status !== "approved").length,
  };
}
