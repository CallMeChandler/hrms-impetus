import "server-only";
import { and, asc, desc, eq, gte, inArray, lte, ne, sql } from "drizzle-orm";
import type { Tx } from "../db";
import { attendanceRecords, branches, employees, leaveBalances, leaveRequests, leaveTypes, users } from "../db/schema";
import { AuthError, assertCan, branchFilter, can, getUserByEmployee, isSelf, usersWithPermission, type Ctx } from "../auth/context";
import { audit } from "../lib/audit";
import { UserError } from "../lib/errors";
import { holidayDatesForBranch } from "./holidays";
import { notify } from "./notifications";
import { getSetting } from "./settings";
import { assertOwnUploads } from "./files";
import { eachDay, formatDate, isoDate, monthsOfService, parseISO, todayIn, weekdayOf } from "@/lib/dates";

export type LeaveType = typeof leaveTypes.$inferSelect;
export type Session = "full" | "first_half" | "second_half";

const round2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: string | number | null | undefined) => (v === null || v === undefined || v === "" ? 0 : Number(v));

/** The leave year a date belongs to, given the type's reset month (1 = calendar year, 4 = April–March). */
export function leaveYearOf(resetMonth: number, iso: string): number {
  const { y, m } = parseISO(iso);
  return m >= resetMonth ? y : y - 1;
}

export function leaveYearRange(resetMonth: number, year: number) {
  const from = isoDate(year, resetMonth, 1);
  const endY = resetMonth === 1 ? year : year + 1;
  const endM = resetMonth === 1 ? 12 : resetMonth - 1;
  const to = isoDate(endY, endM, new Date(Date.UTC(endY, endM, 0)).getUTCDate());
  return { from, to };
}

/**
 * Working days in a leave request, excluding the branch's weekly offs and holidays.
 * A single-day request can be a half day; multi-day requests can start in the second half or
 * end in the first half.
 */
export async function countLeaveDays(
  db: Tx,
  branch: { id: string; workingDays: number[] },
  start: string,
  end: string,
  startSession: Session,
  endSession: Session,
) {
  if (end < start) throw new UserError("The end date is before the start date.");
  const hol = await holidayDatesForBranch(db, branch.id, start, end);
  const days = eachDay(start, end);
  const breakdown: { date: string; value: number; reason?: string }[] = [];
  for (const d of days) {
    if (!branch.workingDays.includes(weekdayOf(d))) breakdown.push({ date: d, value: 0, reason: "Weekly off" });
    else if (hol.has(d)) breakdown.push({ date: d, value: 0, reason: hol.get(d) });
    else breakdown.push({ date: d, value: 1 });
  }
  if (start === end) {
    if (startSession !== "full" && breakdown[0].value === 1) breakdown[0].value = 0.5;
  } else {
    if (startSession === "second_half" && breakdown[0].value === 1) breakdown[0].value = 0.5;
    if (endSession === "first_half" && breakdown[breakdown.length - 1].value === 1) breakdown[breakdown.length - 1].value = 0.5;
  }
  return { days: round2(breakdown.reduce((a, b) => a + b.value, 0)), breakdown };
}

export function typeAppliesTo(t: LeaveType, emp: { branchId: string; joiningDate: string }, on: string) {
  if (t.archived) return false;
  if (t.branchIds && t.branchIds.length && !t.branchIds.includes(emp.branchId)) return false;
  if (t.minServiceMonths && monthsOfService(emp.joiningDate, on) < t.minServiceMonths) return false;
  return true;
}

export type Balance = {
  leaveTypeId: string;
  code: string;
  name: string;
  color: string;
  unlimited: boolean;
  allowHalfDay: boolean;
  paid: boolean;
  year: number;
  allocated: number;
  carriedForward: number;
  adjustment: number;
  used: number;
  pending: number;
  available: number;
  eligible: boolean;
};

/** Accrued allocation for a type in a leave year, as of a date. */
function accrued(t: LeaveType, year: number, asOf: string, joining: string): number {
  const annual = num(t.annualAllocation);
  if (t.accrual === "none") return 0;
  const { from, to } = leaveYearRange(t.resetMonth, year);
  // Employees who join mid-year get a pro-rata allocation from their joining month.
  const startIso = joining > from ? joining : from;
  if (startIso > to) return 0;
  const totalMonthsFrom = (iso: string) => {
    const a = parseISO(iso);
    const b = parseISO(to);
    return (b.y - a.y) * 12 + (b.m - a.m) + 1;
  };
  if (t.accrual === "annual") {
    const months = Math.min(12, totalMonthsFrom(startIso));
    return round2((annual * months) / 12);
  }
  // monthly: credited at the start of each month that has begun.
  if (asOf < startIso) return 0;
  const end = asOf > to ? to : asOf;
  const a = parseISO(startIso);
  const b = parseISO(end);
  const months = Math.min(12, (b.y - a.y) * 12 + (b.m - a.m) + 1);
  return round2((annual * months) / 12);
}

/** Figures for one leave type in one leave year. */
async function yearFigures(db: Tx, emp: typeof employees.$inferSelect, t: LeaveType, year: number, asOf: string, depth = 0) {
  const { from, to } = leaveYearRange(t.resetMonth, year);
  const bal = await db.query.leaveBalances.findFirst({
    where: and(eq(leaveBalances.employeeId, emp.id), eq(leaveBalances.leaveTypeId, t.id), eq(leaveBalances.year, year)),
  });
  const reqs = await db
    .select({ status: leaveRequests.status, days: leaveRequests.days })
    .from(leaveRequests)
    .where(
      and(
        eq(leaveRequests.employeeId, emp.id),
        eq(leaveRequests.leaveTypeId, t.id),
        gte(leaveRequests.startDate, from),
        lte(leaveRequests.startDate, to),
        inArray(leaveRequests.status, ["approved", "pending", "clarification"]),
      ),
    );
  const used = round2(reqs.filter((r) => r.status === "approved").reduce((a, r) => a + num(r.days), 0));
  const pending = round2(reqs.filter((r) => r.status !== "approved").reduce((a, r) => a + num(r.days), 0));
  const allocated = bal?.allocatedOverride != null ? num(bal.allocatedOverride) : accrued(t, year, asOf, emp.joiningDate);
  // Carry-forward: an explicit figure saved by HR wins. Otherwise unused days from the previous
  // leave year roll over automatically, up to the type's limit (looking back at most 3 years).
  let carriedForward = 0;
  if (bal) carriedForward = num(bal.carriedForward);
  else if (!t.unlimited && num(t.carryForwardMax) > 0 && depth < 3) {
    const prev = leaveYearRange(t.resetMonth, year - 1);
    if (emp.joiningDate <= prev.to) {
      const p = await yearFigures(db, emp, t, year - 1, prev.to, depth + 1);
      carriedForward = round2(Math.min(Math.max(p.available, 0), num(t.carryForwardMax)));
    }
  }
  const adjustment = num(bal?.adjustment);
  return { allocated, carriedForward, adjustment, used, pending, available: round2(allocated + carriedForward + adjustment - used - pending) };
}

export async function getBalances(db: Tx, employeeId: string, asOf = todayIn()): Promise<Balance[]> {
  const emp = await db.query.employees.findFirst({ where: eq(employees.id, employeeId) });
  if (!emp) return [];
  const types = await db.select().from(leaveTypes).where(eq(leaveTypes.archived, false)).orderBy(asc(leaveTypes.sortOrder));
  const out: Balance[] = [];
  for (const t of types) {
    const year = leaveYearOf(t.resetMonth, asOf);
    const f = await yearFigures(db, emp, t, year, asOf);
    out.push({
      leaveTypeId: t.id,
      code: t.code,
      name: t.name,
      color: t.color,
      unlimited: t.unlimited,
      allowHalfDay: t.allowHalfDay,
      paid: t.paid,
      year,
      ...f,
      eligible: typeAppliesTo(t, emp, asOf),
    });
  }
  return out;
}

async function approverUserIds(db: Tx, emp: typeof employees.$inferSelect) {
  const ids = new Set((await usersWithPermission(db, "leave.approve", emp.branchId)).map((u) => u.id));
  const s = await getSetting(db, "leave");
  if (s.managerCanApprove && emp.reportingManagerId) {
    const mgr = await getUserByEmployee(db, emp.reportingManagerId);
    if (mgr) ids.add(mgr.id);
  }
  const self = await getUserByEmployee(db, emp.id);
  if (self) ids.delete(self.id);
  return [...ids];
}

export type ApplyInput = {
  leaveTypeId: string;
  startDate: string;
  endDate: string;
  startSession: Session;
  endSession: Session;
  reason: string;
  attachmentFileId: string | null;
};

export async function previewLeave(ctx: Ctx, db: Tx, input: Omit<ApplyInput, "reason" | "attachmentFileId">) {
  if (!ctx.employee) throw new UserError("Only employees can apply for leave.");
  const branch = await db.query.branches.findFirst({ where: eq(branches.id, ctx.employee.branchId) });
  return countLeaveDays(db, branch!, input.startDate, input.endDate, input.startSession, input.endSession);
}

export async function applyLeave(ctx: Ctx, db: Tx, input: ApplyInput) {
  const emp = ctx.employee;
  if (!emp) throw new UserError("Only employees can apply for leave.");
  const t = await db.query.leaveTypes.findFirst({ where: eq(leaveTypes.id, input.leaveTypeId) });
  if (!t || !typeAppliesTo(t, emp, input.startDate)) throw new UserError("This leave type isn't available to you.", { leaveTypeId: "Not available" });
  if (!t.allowHalfDay && (input.startSession !== "full" || input.endSession !== "full")) {
    throw new UserError(`${t.name} can't be taken as a half day.`);
  }
  if (leaveYearOf(t.resetMonth, input.startDate) !== leaveYearOf(t.resetMonth, input.endDate)) {
    throw new UserError("A request can't span two leave years. Split it into two requests.");
  }
  const branch = await db.query.branches.findFirst({ where: eq(branches.id, emp.branchId) });
  const { days } = await countLeaveDays(db, branch!, input.startDate, input.endDate, input.startSession, input.endSession);
  if (days <= 0) throw new UserError("These dates fall on weekly offs or holidays, so no leave is needed.");

  const overlap = await db
    .select({ id: leaveRequests.id, startDate: leaveRequests.startDate, endDate: leaveRequests.endDate })
    .from(leaveRequests)
    .where(
      and(
        eq(leaveRequests.employeeId, emp.id),
        inArray(leaveRequests.status, ["pending", "approved", "clarification"]),
        lte(leaveRequests.startDate, input.endDate),
        gte(leaveRequests.endDate, input.startDate),
      ),
    );
  if (overlap.length) {
    throw new UserError(`You already have leave from ${formatDate(overlap[0].startDate)} to ${formatDate(overlap[0].endDate)} that overlaps these dates.`);
  }
  if (t.attachmentAfterDays !== null && days > num(t.attachmentAfterDays) && !input.attachmentFileId) {
    throw new UserError(`Attach a supporting document for ${t.name} longer than ${num(t.attachmentAfterDays)} days.`, { attachmentFileId: "Required" });
  }
  if (input.attachmentFileId) await assertOwnUploads(ctx, db, [input.attachmentFileId]);
  if (!t.unlimited) {
    const bal = (await getBalances(db, emp.id, input.startDate)).find((b) => b.leaveTypeId === t.id);
    if (!bal || bal.available < days) {
      throw new UserError(`You have ${bal ? bal.available : 0} days of ${t.name} available, and this request needs ${days}.`);
    }
  }

  return db.transaction(async (tx) => {
    const [req] = await tx
      .insert(leaveRequests)
      .values({ ...input, employeeId: emp.id, leaveTypeId: t.id, days: String(days) })
      .returning();
    await audit(tx, ctx, { action: "leave.apply", entityType: "leave_request", entityId: req.id, summary: `Applied for ${days} day(s) of ${t.name}` });
    await notify(tx, {
      userIds: await approverUserIds(tx, emp),
      type: "leave",
      title: `${emp.fullName} applied for ${t.name}`,
      body: `${formatDate(input.startDate)}${input.endDate !== input.startDate ? ` to ${formatDate(input.endDate)}` : ""}, ${days} day${days === 1 ? "" : "s"}`,
      link: "/approvals?tab=leave",
      email: { subject: `Leave request from ${emp.fullName}`, paragraphs: [`${emp.fullName} applied for ${days} day(s) of ${t.name} from ${formatDate(input.startDate, "long")} to ${formatDate(input.endDate, "long")}.`, `Reason: ${input.reason}`], actionLabel: "Review request" },
      createdBy: ctx.user.id,
    });
    return req;
  });
}

async function canReview(ctx: Ctx, db: Tx, emp: typeof employees.$inferSelect, decision: "approve" | "reject" | "clarify") {
  if (isSelf(ctx, emp.id)) throw new AuthError("You can't review your own leave.");
  const perm = decision === "reject" ? "leave.reject" : "leave.approve";
  if (can(ctx, perm, emp.branchId)) return;
  const s = await getSetting(db, "leave");
  if (s.managerCanApprove && ctx.employee && emp.reportingManagerId === ctx.employee.id) return;
  throw new AuthError();
}

/** Writes attendance entries for approved leave on working days (keeps attendance in sync). */
async function syncAttendanceForLeave(tx: Tx, req: typeof leaveRequests.$inferSelect, emp: typeof employees.$inferSelect, userId: string) {
  const branch = await tx.query.branches.findFirst({ where: eq(branches.id, emp.branchId) });
  const { breakdown } = await countLeaveDays(tx, branch!, req.startDate, req.endDate, req.startSession as Session, req.endSession as Session);
  for (const d of breakdown.filter((b) => b.value > 0)) {
    const existing = await tx.query.attendanceRecords.findFirst({ where: and(eq(attendanceRecords.employeeId, emp.id), eq(attendanceRecords.date, d.date)) });
    const status = d.value === 0.5 ? "half_day" : "leave";
    if (!existing) {
      await tx.insert(attendanceRecords).values({ employeeId: emp.id, date: d.date, status, source: "leave", note: `Leave ${req.id}`, updatedBy: userId });
    } else if (existing.source === "leave" || (!existing.checkInAt && existing.status === "absent")) {
      await tx.update(attendanceRecords).set({ status, source: "leave", note: `Leave ${req.id}`, updatedBy: userId, updatedAt: new Date() }).where(eq(attendanceRecords.id, existing.id));
    }
  }
}

async function removeLeaveAttendance(tx: Tx, req: typeof leaveRequests.$inferSelect) {
  await tx.delete(attendanceRecords).where(and(eq(attendanceRecords.employeeId, req.employeeId), eq(attendanceRecords.source, "leave"), eq(attendanceRecords.note, `Leave ${req.id}`)));
}

export async function reviewLeave(ctx: Ctx, db: Tx, id: string, decision: "approve" | "reject" | "clarify", note: string | null) {
  const req = await db.query.leaveRequests.findFirst({ where: eq(leaveRequests.id, id) });
  if (!req) throw new UserError("This request no longer exists.");
  const emp = (await db.query.employees.findFirst({ where: eq(employees.id, req.employeeId) }))!;
  await canReview(ctx, db, emp, decision);
  if (!["pending", "clarification"].includes(req.status)) throw new UserError(`This request is already ${req.status}.`);
  if (decision !== "approve" && !note) throw new UserError("Add a note so the employee knows why.", { note: "Required" });
  const t = (await db.query.leaveTypes.findFirst({ where: eq(leaveTypes.id, req.leaveTypeId) }))!;

  if (decision === "approve" && !t.unlimited) {
    const bal = (await getBalances(db, emp.id, req.startDate)).find((b) => b.leaveTypeId === t.id);
    // Pending already includes this request's own days.
    if (!bal || bal.available < 0) throw new UserError(`${emp.fullName} doesn't have enough ${t.name} left to approve this.`);
  }
  const status = decision === "approve" ? "approved" : decision === "reject" ? "rejected" : "clarification";
  return db.transaction(async (tx) => {
    const updated = await tx
      .update(leaveRequests)
      .set({ status, reviewerId: ctx.user.id, reviewNote: note, reviewedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(leaveRequests.id, id), inArray(leaveRequests.status, ["pending", "clarification"])))
      .returning();
    if (!updated.length) throw new UserError("Someone else just reviewed this request.");
    if (status === "approved") await syncAttendanceForLeave(tx, updated[0], emp, ctx.user.id);
    await audit(tx, ctx, { action: `leave.${decision}`, entityType: "leave_request", entityId: id, summary: `${status === "clarification" ? "Asked for clarification on" : status === "approved" ? "Approved" : "Rejected"} ${emp.fullName}'s ${t.name}` });
    const owner = await getUserByEmployee(tx, emp.id);
    if (owner) {
      const verb = status === "approved" ? "approved" : status === "rejected" ? "rejected" : "needs clarification";
      await notify(tx, {
        userIds: [owner.id],
        type: "leave",
        title: `Your ${t.name} ${verb}`,
        body: note ?? `${formatDate(req.startDate)} to ${formatDate(req.endDate)}`,
        link: "/leave",
        email: { subject: `Your leave request ${verb}`, paragraphs: [`Your ${t.name} request for ${formatDate(req.startDate, "long")} to ${formatDate(req.endDate, "long")} ${verb === "needs clarification" ? "needs clarification" : `was ${verb}`}.`, ...(note ? [`Note from the reviewer: ${note}`] : [])] },
        createdBy: ctx.user.id,
      });
    }
    return updated[0];
  });
}

export async function respondToClarification(ctx: Ctx, db: Tx, id: string, reply: string) {
  const req = await db.query.leaveRequests.findFirst({ where: eq(leaveRequests.id, id) });
  if (!req || !isSelf(ctx, req.employeeId)) throw new UserError("This request no longer exists.");
  if (req.status !== "clarification") throw new UserError("This request isn't waiting for clarification.");
  await db.transaction(async (tx) => {
    await tx
      .update(leaveRequests)
      .set({ status: "pending", reason: `${req.reason}\n\nClarification: ${reply}`, updatedAt: new Date() })
      .where(eq(leaveRequests.id, id));
    await audit(tx, ctx, { action: "leave.clarify_reply", entityType: "leave_request", entityId: id, summary: "Replied to a clarification request" });
    if (req.reviewerId) {
      await notify(tx, { userIds: [req.reviewerId], type: "leave", title: `${ctx.employee!.fullName} replied about their leave`, body: reply.slice(0, 140), link: "/approvals?tab=leave" });
    }
  });
}

export async function cancelLeave(ctx: Ctx, db: Tx, id: string) {
  const req = await db.query.leaveRequests.findFirst({ where: eq(leaveRequests.id, id) });
  if (!req || !isSelf(ctx, req.employeeId)) throw new UserError("This request no longer exists.");
  const today = todayIn();
  if (req.status === "approved" && req.startDate <= today) {
    throw new UserError("Leave that has already started can't be cancelled here. Ask HR to adjust it.");
  }
  if (!["pending", "clarification", "approved"].includes(req.status)) throw new UserError(`This request is already ${req.status}.`);
  await db.transaction(async (tx) => {
    await tx.update(leaveRequests).set({ status: "cancelled", updatedAt: new Date() }).where(eq(leaveRequests.id, id));
    if (req.status === "approved") await removeLeaveAttendance(tx, req);
    await audit(tx, ctx, { action: "leave.cancel", entityType: "leave_request", entityId: id, summary: "Cancelled a leave request" });
  });
}

export async function listLeaveRequests(
  ctx: Ctx,
  db: Tx,
  f: { employeeId?: string; status?: string; from?: string; to?: string; mine?: boolean; limit?: number },
) {
  const where = [];
  if (f.mine) {
    if (!ctx.employee) return [];
    where.push(eq(leaveRequests.employeeId, ctx.employee.id));
  } else {
    const scope = branchFilter(ctx, "leave.view");
    if (Array.isArray(scope) && !scope.length) throw new AuthError();
    if (scope) where.push(inArray(employees.branchId, scope));
    if (f.employeeId) where.push(eq(leaveRequests.employeeId, f.employeeId));
  }
  if (f.status) where.push(eq(leaveRequests.status, f.status));
  if (f.from) where.push(gte(leaveRequests.endDate, f.from));
  if (f.to) where.push(lte(leaveRequests.startDate, f.to));
  const reviewer = users;
  return db
    .select({
      r: leaveRequests,
      typeName: leaveTypes.name,
      color: leaveTypes.color,
      employeeName: employees.fullName,
      employeeCode: employees.employeeCode,
      branchId: employees.branchId,
      reviewerName: reviewer.displayName,
    })
    .from(leaveRequests)
    .innerJoin(employees, eq(employees.id, leaveRequests.employeeId))
    .innerJoin(leaveTypes, eq(leaveTypes.id, leaveRequests.leaveTypeId))
    .leftJoin(reviewer, eq(reviewer.id, leaveRequests.reviewerId))
    .where(and(...where))
    .orderBy(desc(leaveRequests.startDate))
    .limit(f.limit ?? 500);
}

/** Approved leave in a date range, for the team calendar. Everyone sees who is away (not why). */
export async function whoIsAway(db: Tx, from: string, to: string, branchId?: string | null) {
  const where = [eq(leaveRequests.status, "approved"), lte(leaveRequests.startDate, to), gte(leaveRequests.endDate, from), ne(employees.status, "exited")];
  if (branchId) where.push(eq(employees.branchId, branchId));
  return db
    .select({
      id: leaveRequests.id,
      employeeId: employees.id,
      employeeName: employees.fullName,
      photoFileId: employees.photoFileId,
      startDate: leaveRequests.startDate,
      endDate: leaveRequests.endDate,
      startSession: leaveRequests.startSession,
      endSession: leaveRequests.endSession,
      typeName: leaveTypes.name,
      color: leaveTypes.color,
    })
    .from(leaveRequests)
    .innerJoin(employees, eq(employees.id, leaveRequests.employeeId))
    .innerJoin(leaveTypes, eq(leaveTypes.id, leaveRequests.leaveTypeId))
    .where(and(...where))
    .orderBy(asc(leaveRequests.startDate));
}

/* ───── Configuration (leave.manage / leave.edit) ───── */

export type LeaveTypeInput = {
  id?: string | null;
  code: string;
  name: string;
  color: string;
  paid: boolean;
  annualAllocation: string;
  accrual: "annual" | "monthly" | "none";
  carryForwardMax: string;
  allowHalfDay: boolean;
  attachmentAfterDays: string | null;
  unlimited: boolean;
  minServiceMonths: number;
  branchIds: string[] | null;
  resetMonth: number;
  archived?: boolean;
};

export async function saveLeaveType(ctx: Ctx, db: Tx, input: LeaveTypeInput) {
  assertCan(ctx, "leave.manage");
  const values = {
    code: input.code.toUpperCase(),
    name: input.name,
    color: input.color,
    paid: input.paid,
    annualAllocation: input.annualAllocation || "0",
    accrual: input.accrual,
    carryForwardMax: input.carryForwardMax || "0",
    allowHalfDay: input.allowHalfDay,
    attachmentAfterDays: input.attachmentAfterDays || null,
    unlimited: input.unlimited,
    minServiceMonths: input.minServiceMonths,
    branchIds: input.branchIds && input.branchIds.length ? input.branchIds : null,
    resetMonth: input.resetMonth,
    archived: input.archived ?? false,
  };
  return db.transaction(async (tx) => {
    if (input.id) {
      await tx.update(leaveTypes).set(values).where(eq(leaveTypes.id, input.id));
      await audit(tx, ctx, { action: "leave_type.update", entityType: "leave_type", entityId: input.id, summary: `Updated leave type ${values.name}`, metadata: values });
      return input.id;
    }
    const [{ n }] = await tx.select({ n: sql<number>`coalesce(max(sort_order),0)+1` }).from(leaveTypes);
    const [row] = await tx.insert(leaveTypes).values({ ...values, sortOrder: n }).returning();
    await audit(tx, ctx, { action: "leave_type.create", entityType: "leave_type", entityId: row.id, summary: `Added leave type ${values.name}` });
    return row.id;
  });
}

export async function adjustBalance(
  ctx: Ctx,
  db: Tx,
  input: { employeeId: string; leaveTypeId: string; year: number; allocatedOverride: string | null; carriedForward: string; adjustment: string; reason: string },
) {
  const emp = await db.query.employees.findFirst({ where: eq(employees.id, input.employeeId) });
  if (!emp) throw new UserError("This employee no longer exists.");
  assertCan(ctx, "leave.edit", emp.branchId);
  if (isSelf(ctx, emp.id) && !ctx.isSuperadmin) throw new AuthError("You can't adjust your own leave balance.");
  await db.transaction(async (tx) => {
    const values = {
      employeeId: input.employeeId,
      leaveTypeId: input.leaveTypeId,
      year: input.year,
      allocatedOverride: input.allocatedOverride || null,
      carriedForward: input.carriedForward || "0",
      adjustment: input.adjustment || "0",
      updatedBy: ctx.user.id,
    };
    await tx
      .insert(leaveBalances)
      .values(values)
      .onConflictDoUpdate({
        target: [leaveBalances.employeeId, leaveBalances.leaveTypeId, leaveBalances.year],
        set: { allocatedOverride: values.allocatedOverride, carriedForward: values.carriedForward, adjustment: values.adjustment, updatedBy: ctx.user.id, updatedAt: new Date() },
      });
    await audit(tx, ctx, { action: "leave.balance_adjust", entityType: "employee", entityId: emp.id, summary: `Adjusted leave balance for ${emp.fullName}: ${input.reason}`, metadata: values });
  });
}

/** Year-end carry forward: unused balance (capped per type) moves into the next leave year. */
export async function runCarryForward(ctx: Ctx, db: Tx, fromYear: number) {
  assertCan(ctx, "leave.manage");
  const types = (await db.select().from(leaveTypes).where(eq(leaveTypes.archived, false))).filter((t) => num(t.carryForwardMax) > 0 && !t.unlimited);
  const emps = await db.select().from(employees).where(ne(employees.status, "exited"));
  let updated = 0;
  await db.transaction(async (tx) => {
    for (const t of types) {
      const { to } = leaveYearRange(t.resetMonth, fromYear);
      for (const e of emps) {
        const bal = (await getBalances(tx, e.id, to)).find((b) => b.leaveTypeId === t.id);
        if (!bal || !bal.eligible) continue;
        const carry = Math.max(0, Math.min(num(t.carryForwardMax), round2(bal.available + bal.pending)));
        await tx
          .insert(leaveBalances)
          .values({ employeeId: e.id, leaveTypeId: t.id, year: fromYear + 1, carriedForward: String(carry), updatedBy: ctx.user.id })
          .onConflictDoUpdate({ target: [leaveBalances.employeeId, leaveBalances.leaveTypeId, leaveBalances.year], set: { carriedForward: String(carry), updatedBy: ctx.user.id, updatedAt: new Date() } });
        updated++;
      }
    }
    await audit(tx, ctx, { action: "leave.carry_forward", entityType: "leave_type", summary: `Carried forward leave balances from ${fromYear} to ${fromYear + 1} (${updated} balances)` });
  });
  return updated;
}

export async function leaveTypesAll(db: Tx) {
  return db.select().from(leaveTypes).orderBy(asc(leaveTypes.sortOrder));
}

export async function leaveAllocationsConfigured(db: Tx) {
  const rows = await db.select().from(leaveTypes).where(and(eq(leaveTypes.archived, false), eq(leaveTypes.unlimited, false), ne(leaveTypes.accrual, "none")));
  return rows.some((r) => num(r.annualAllocation) > 0);
}

export async function onLeaveToday(db: Tx, today = todayIn(), branchIds?: string[] | null) {
  const where = [eq(leaveRequests.status, "approved"), lte(leaveRequests.startDate, today), gte(leaveRequests.endDate, today)];
  if (branchIds) where.push(inArray(employees.branchId, branchIds));
  return db
    .select({ employeeId: employees.id, employeeName: employees.fullName, photoFileId: employees.photoFileId, typeName: leaveTypes.name, endDate: leaveRequests.endDate })
    .from(leaveRequests)
    .innerJoin(employees, eq(employees.id, leaveRequests.employeeId))
    .innerJoin(leaveTypes, eq(leaveTypes.id, leaveRequests.leaveTypeId))
    .where(and(...where));
}


/** Excel export of leave requests within the caller's leave.export scope. */
export async function exportLeave(ctx: Ctx, db: Tx, f: { from?: string; to?: string; status?: string }) {
  const scope = branchFilter(ctx, "leave.export");
  if (Array.isArray(scope) && !scope.length) throw new AuthError();
  const rows = (await listLeaveRequests(ctx, db, f)).filter((r) => !scope || scope.includes(r.branchId));
  const branchNames = new Map((await db.select({ id: branches.id, name: branches.name }).from(branches)).map((b) => [b.id, b.name]));
  const { default: ExcelJS } = await import("exceljs");
  const { addTableSheet, workbookBuffer } = await import("../lib/sheets");
  const wb = new ExcelJS.Workbook();
  const sess = (s: string) => (s === "first_half" ? "First half" : s === "second_half" ? "Second half" : "Full day");
  addTableSheet(
    wb,
    "Leave",
    [
      { header: "Employee", key: "employee", width: 24 },
      { header: "Employee ID", key: "code", width: 14 },
      { header: "Office", key: "branch", width: 12 },
      { header: "Type", key: "type", width: 20 },
      { header: "From", key: "from", width: 12 },
      { header: "From session", key: "fromSession", width: 13 },
      { header: "To", key: "to", width: 12 },
      { header: "To session", key: "toSession", width: 13 },
      { header: "Days", key: "days", width: 8 },
      { header: "Status", key: "status", width: 14 },
      { header: "Decided by", key: "reviewer", width: 22 },
      { header: "Reason", key: "reason", width: 40 },
    ],
    rows.map((r) => ({
      employee: r.employeeName,
      code: r.employeeCode,
      branch: branchNames.get(r.branchId) ?? "",
      type: r.typeName,
      from: r.r.startDate,
      fromSession: sess(r.r.startSession),
      to: r.r.endDate,
      toSession: sess(r.r.endSession),
      days: Number(r.r.days),
      status: r.r.status,
      reviewer: r.reviewerName ?? "",
      reason: r.r.reason,
    })),
  );
  await audit(db, ctx, { action: "leave.export", entityType: "leave_request", summary: `Exported ${rows.length} leave requests` });
  return workbookBuffer(wb);
}
