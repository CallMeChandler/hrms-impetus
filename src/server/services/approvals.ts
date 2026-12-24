import "server-only";
import { and, desc, eq, inArray, ne, or, sql, type SQL } from "drizzle-orm";
import type { Tx } from "../db";
import {
  attendanceCorrections,
  documentRequests,
  employees,
  expenseCategories,
  expenseClaims,
  leaveRequests,
  leaveTypes,
  tickets,
} from "../db/schema";
import { branchFilter, can, type Ctx } from "../auth/context";
import { getSetting } from "./settings";

/** Restrict to employees in permitted branches and never the approver's own requests. */
function scope(ctx: Ctx, perm: Parameters<typeof branchFilter>[1], employeeCol = employees.id): SQL | undefined | false {
  const b = branchFilter(ctx, perm);
  if (Array.isArray(b) && b.length === 0) return false;
  const parts: SQL[] = [];
  if (b) parts.push(inArray(employees.branchId, b));
  if (ctx.employee) parts.push(ne(employeeCol, ctx.employee.id));
  return parts.length ? and(...parts) : undefined;
}

async function leaveScope(ctx: Ctx, db: Tx): Promise<SQL | undefined | false> {
  const base = scope(ctx, "leave.approve");
  const managerMode = (await getSetting(db, "leave")).managerCanApprove && ctx.employee;
  if (base === false) {
    // Managers may approve their direct reports when enabled.
    return managerMode ? eq(employees.reportingManagerId, ctx.employee!.id) : false;
  }
  if (managerMode) return or(base ?? sql`true`, eq(employees.reportingManagerId, ctx.employee!.id));
  return base;
}

export async function approvalCounts(ctx: Ctx, db: Tx) {
  const counts = { leave: 0, attendance: 0, expenses: 0, reimbursements: 0, documents: 0, helpdesk: 0 };
  const count = async (q: Promise<{ n: number }[]>) => (await q)[0]?.n ?? 0;

  const ls = await leaveScope(ctx, db);
  if (ls !== false) {
    counts.leave = await count(
      db
        .select({ n: sql<number>`count(*)::int` })
        .from(leaveRequests)
        .innerJoin(employees, eq(employees.id, leaveRequests.employeeId))
        .where(and(eq(leaveRequests.status, "pending"), ls)),
    );
  }
  const as = can(ctx, "attendance.approve") ? scope(ctx, "attendance.approve") : false;
  if (as !== false) {
    counts.attendance = await count(
      db
        .select({ n: sql<number>`count(*)::int` })
        .from(attendanceCorrections)
        .innerJoin(employees, eq(employees.id, attendanceCorrections.employeeId))
        .where(and(eq(attendanceCorrections.status, "pending"), as)),
    );
  }
  const es = can(ctx, "expenses.approve") ? scope(ctx, "expenses.approve") : false;
  if (es !== false) {
    counts.expenses = await count(
      db
        .select({ n: sql<number>`count(*)::int` })
        .from(expenseClaims)
        .innerJoin(employees, eq(employees.id, expenseClaims.employeeId))
        .where(and(eq(expenseClaims.status, "submitted"), es)),
    );
  }
  const rs = can(ctx, "expenses.reimburse") ? scope(ctx, "expenses.reimburse") : false;
  if (rs !== false) {
    counts.reimbursements = await count(
      db
        .select({ n: sql<number>`count(*)::int` })
        .from(expenseClaims)
        .innerJoin(employees, eq(employees.id, expenseClaims.employeeId))
        .where(and(eq(expenseClaims.status, "approved"), rs)),
    );
  }
  const ds = can(ctx, "documents.generate") ? scope(ctx, "documents.generate") : false;
  if (ds !== false) {
    counts.documents = await count(
      db
        .select({ n: sql<number>`count(*)::int` })
        .from(documentRequests)
        .innerJoin(employees, eq(employees.id, documentRequests.employeeId))
        .where(and(eq(documentRequests.status, "pending"), ds)),
    );
  }
  if (can(ctx, "grievances.manage")) {
    // General tickets only: confidential matters never appear in shared counts.
    counts.helpdesk = await count(
      db
        .select({ n: sql<number>`count(*)::int` })
        .from(tickets)
        .where(and(eq(tickets.confidentiality, "general"), eq(tickets.status, "open"), ne(tickets.raisedByUserId, ctx.user.id))),
    );
  }
  return { ...counts, total: Object.values(counts).reduce((a, b) => a + b, 0) };
}

export async function approvalInbox(ctx: Ctx, db: Tx) {
  const out: {
    leave: { id: string; employeeId: string; employeeName: string; typeName: string; color: string; startDate: string; endDate: string; days: string; reason: string; createdAt: Date; status: string }[];
    attendance: { id: string; employeeName: string; date: string; requestedCheckIn: string | null; requestedCheckOut: string | null; requestedStatus: string | null; requestedWorkMode: string | null; reason: string; createdAt: Date }[];
    expenses: { id: string; refNo: string; employeeName: string; title: string; amount: string; categoryName: string; transactionDate: string; status: string; approvedAmount: string | null; possibleDuplicateOf: string | null; duplicateReceiptOf: string | null; submittedAt: Date | null }[];
    documents: { id: string; employeeId: string; employeeName: string; type: string; purpose: string; createdAt: Date }[];
    helpdesk: { id: string; refNo: string; subject: string; category: string; priority: string; createdAt: Date }[];
  } = { leave: [], attendance: [], expenses: [], documents: [], helpdesk: [] };

  const ls = await leaveScope(ctx, db);
  if (ls !== false) {
    out.leave = await db
      .select({
        id: leaveRequests.id,
        employeeId: employees.id,
        employeeName: employees.fullName,
        typeName: leaveTypes.name,
        color: leaveTypes.color,
        startDate: leaveRequests.startDate,
        endDate: leaveRequests.endDate,
        days: leaveRequests.days,
        reason: leaveRequests.reason,
        createdAt: leaveRequests.createdAt,
        status: leaveRequests.status,
      })
      .from(leaveRequests)
      .innerJoin(employees, eq(employees.id, leaveRequests.employeeId))
      .innerJoin(leaveTypes, eq(leaveTypes.id, leaveRequests.leaveTypeId))
      .where(and(eq(leaveRequests.status, "pending"), ls))
      .orderBy(leaveRequests.startDate);
  }
  const as = can(ctx, "attendance.approve") ? scope(ctx, "attendance.approve") : false;
  if (as !== false) {
    out.attendance = await db
      .select({
        id: attendanceCorrections.id,
        employeeName: employees.fullName,
        date: attendanceCorrections.date,
        requestedCheckIn: attendanceCorrections.requestedCheckIn,
        requestedCheckOut: attendanceCorrections.requestedCheckOut,
        requestedStatus: attendanceCorrections.requestedStatus,
        requestedWorkMode: attendanceCorrections.requestedWorkMode,
        reason: attendanceCorrections.reason,
        createdAt: attendanceCorrections.createdAt,
      })
      .from(attendanceCorrections)
      .innerJoin(employees, eq(employees.id, attendanceCorrections.employeeId))
      .where(and(eq(attendanceCorrections.status, "pending"), as))
      .orderBy(attendanceCorrections.date);
  }
  const statuses: string[] = [];
  if (can(ctx, "expenses.approve")) statuses.push("submitted");
  if (can(ctx, "expenses.reimburse")) statuses.push("approved");
  if (statuses.length) {
    const es = scope(ctx, statuses.includes("submitted") ? "expenses.approve" : "expenses.reimburse");
    if (es !== false) {
      out.expenses = await db
        .select({
          id: expenseClaims.id,
          refNo: expenseClaims.refNo,
          employeeName: employees.fullName,
          title: expenseClaims.title,
          amount: expenseClaims.amount,
          categoryName: expenseCategories.name,
          transactionDate: expenseClaims.transactionDate,
          status: expenseClaims.status,
          approvedAmount: expenseClaims.approvedAmount,
          possibleDuplicateOf: expenseClaims.possibleDuplicateOf,
          duplicateReceiptOf: expenseClaims.duplicateReceiptOf,
          submittedAt: expenseClaims.submittedAt,
        })
        .from(expenseClaims)
        .innerJoin(employees, eq(employees.id, expenseClaims.employeeId))
        .innerJoin(expenseCategories, eq(expenseCategories.id, expenseClaims.categoryId))
        .where(and(inArray(expenseClaims.status, statuses), es))
        .orderBy(desc(expenseClaims.submittedAt));
    }
  }
  const ds = can(ctx, "documents.generate") ? scope(ctx, "documents.generate") : false;
  if (ds !== false) {
    out.documents = await db
      .select({
        id: documentRequests.id,
        employeeId: employees.id,
        employeeName: employees.fullName,
        type: documentRequests.type,
        purpose: documentRequests.purpose,
        createdAt: documentRequests.createdAt,
      })
      .from(documentRequests)
      .innerJoin(employees, eq(employees.id, documentRequests.employeeId))
      .where(and(eq(documentRequests.status, "pending"), ds))
      .orderBy(documentRequests.createdAt);
  }
  if (can(ctx, "grievances.manage")) {
    out.helpdesk = await db
      .select({ id: tickets.id, refNo: tickets.refNo, subject: tickets.subject, category: tickets.category, priority: tickets.priority, createdAt: tickets.createdAt })
      .from(tickets)
      .where(and(eq(tickets.confidentiality, "general"), eq(tickets.status, "open"), ne(tickets.raisedByUserId, ctx.user.id)))
      .orderBy(desc(tickets.createdAt));
  }
  return out;
}
