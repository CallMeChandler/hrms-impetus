import "server-only";
import { and, eq, gte, inArray, lte, ne, isNotNull } from "drizzle-orm";
import type { Tx } from "../db";
import {
  attendanceRecords,
  branches,
  departments,
  employees,
  expenseCategories,
  expenseClaims,
  leaveRequests,
  leaveTypes,
  salarySlips,
} from "../db/schema";
import { assertCan, branchFilter, type Ctx } from "../auth/context";
import { MONTHS_SHORT, eachDay, monthRange, parseISO, todayIn, weekdayOf } from "@/lib/dates";
import { sumMoney, toPaise, fromPaise } from "@/lib/money";
import { holidayDatesForBranch } from "./holidays";

export type AnalyticsFilter = { from: string; to: string; branchId?: string | null; departmentId?: string | null };

type MonthKey = { key: string; label: string; y: number; m: number; from: string; to: string };

export function monthsBetween(from: string, to: string): MonthKey[] {
  const a = parseISO(from);
  const b = parseISO(to);
  const out: MonthKey[] = [];
  let y = a.y;
  let m = a.m;
  while (y < b.y || (y === b.y && m <= b.m)) {
    const r = monthRange(y, m);
    out.push({ key: `${y}-${String(m).padStart(2, "0")}`, label: `${MONTHS_SHORT[m - 1]} ${String(y).slice(2)}`, y, m, from: r.from, to: r.to });
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
    if (out.length > 60) break;
  }
  return out;
}

const monthOf = (iso: string) => iso.slice(0, 7);
const paiseToRupees = (p: bigint) => Number(p / 100n);

function scopeBranches(ctx: Ctx, f: AnalyticsFilter): string[] | null {
  const allowed = branchFilter(ctx, "analytics.view");
  if (f.branchId) {
    if (allowed && !allowed.includes(f.branchId)) return [];
    return [f.branchId];
  }
  return allowed;
}

/** Full analytics pack. Every figure is computed from stored records. */
export async function analytics(ctx: Ctx, db: Tx, f: AnalyticsFilter) {
  assertCan(ctx, "analytics.view");
  const scope = scopeBranches(ctx, f);
  const months = monthsBetween(f.from, f.to);
  const empWhere = and(scope ? inArray(employees.branchId, scope.length ? scope : ["00000000-0000-0000-0000-000000000000"]) : undefined, f.departmentId ? eq(employees.departmentId, f.departmentId) : undefined);

  const emps = await db
    .select({ id: employees.id, joiningDate: employees.joiningDate, lastWorkingDate: employees.lastWorkingDate, status: employees.status, branchId: employees.branchId, departmentId: employees.departmentId })
    .from(employees)
    .where(empWhere);
  const empIds = new Set(emps.map((e) => e.id));
  const inScope = <T extends { employeeId: string }>(rows: T[]) => rows.filter((r) => empIds.has(r.employeeId));
  const branchRows = await db.select({ id: branches.id, name: branches.name, code: branches.code, workingDays: branches.workingDays }).from(branches);
  const deptRows = await db.select({ id: departments.id, name: departments.name }).from(departments);

  const activeOn = (e: (typeof emps)[number], iso: string) => e.joiningDate <= iso && (!e.lastWorkingDate || e.lastWorkingDate >= iso || e.status !== "exited");

  // Headcount, joiners and leavers by month
  const headcount = months.map((mo) => ({
    month: mo.label,
    headcount: emps.filter((e) => activeOn(e, mo.to)).length,
    joiners: emps.filter((e) => e.joiningDate >= mo.from && e.joiningDate <= mo.to).length,
    leavers: emps.filter((e) => e.status === "exited" && e.lastWorkingDate && e.lastWorkingDate >= mo.from && e.lastWorkingDate <= mo.to).length,
  }));

  const today = todayIn();
  const current = emps.filter((e) => e.status !== "exited" && e.joiningDate <= today);
  const byBranch = branchRows.map((b) => ({ name: b.name, value: current.filter((e) => e.branchId === b.id).length })).filter((x) => x.value > 0);
  const byDepartment = [
    ...deptRows.map((d) => ({ name: d.name, value: current.filter((e) => e.departmentId === d.id).length })),
    { name: "No department", value: current.filter((e) => !e.departmentId).length },
  ]
    .filter((x) => x.value > 0)
    .sort((a, b) => b.value - a.value);

  // Attendance by month
  const att = inScope(
    await db
      .select({ employeeId: attendanceRecords.employeeId, date: attendanceRecords.date, status: attendanceRecords.status, workMode: attendanceRecords.workMode, isLate: attendanceRecords.isLate })
      .from(attendanceRecords)
      .where(and(gte(attendanceRecords.date, f.from), lte(attendanceRecords.date, f.to))),
  );
  const attendance = months.map((mo) => {
    const rows = att.filter((r) => monthOf(r.date) === mo.key);
    return {
      month: mo.label,
      office: rows.filter((r) => (r.status === "present" || r.status === "half_day") && r.workMode === "office").length,
      wfh: rows.filter((r) => (r.status === "present" || r.status === "half_day") && r.workMode === "wfh").length,
      leave: rows.filter((r) => r.status === "leave").length,
      absent: rows.filter((r) => r.status === "absent").length,
      late: rows.filter((r) => r.isLate).length,
    };
  });

  // Leave utilisation (approved days by type, attributed to the start month)
  const leaves = inScope(
    await db
      .select({ employeeId: leaveRequests.employeeId, startDate: leaveRequests.startDate, days: leaveRequests.days, typeName: leaveTypes.name, color: leaveTypes.color })
      .from(leaveRequests)
      .innerJoin(leaveTypes, eq(leaveTypes.id, leaveRequests.leaveTypeId))
      .where(and(eq(leaveRequests.status, "approved"), gte(leaveRequests.startDate, f.from), lte(leaveRequests.startDate, f.to))),
  );
  const leaveTypeNames = [...new Map(leaves.map((l) => [l.typeName, l.color])).entries()].map(([name, color]) => ({ name, color }));
  const leaveByMonth = months.map((mo) => {
    const row: Record<string, string | number> = { month: mo.label };
    for (const t of leaveTypeNames) row[t.name] = leaves.filter((l) => l.typeName === t.name && monthOf(l.startDate) === mo.key).reduce((a, l) => a + Number(l.days), 0);
    return row;
  });
  const leaveByType = leaveTypeNames.map((t) => ({ name: t.name, color: t.color, value: leaves.filter((l) => l.typeName === t.name).reduce((a, l) => a + Number(l.days), 0) }));

  // Salary expenditure (published slips by pay period)
  const fromP = parseISO(f.from);
  const toP = parseISO(f.to);
  const slips = inScope(
    await db
      .select({ employeeId: salarySlips.employeeId, y: salarySlips.periodYear, m: salarySlips.periodMonth, gross: salarySlips.totalEarnings, deductions: salarySlips.totalDeductions, net: salarySlips.netPay })
      .from(salarySlips)
      .where(and(eq(salarySlips.status, "published"), gte(salarySlips.periodYear, fromP.y), lte(salarySlips.periodYear, toP.y))),
  );
  const salary = months.map((mo) => {
    const rows = slips.filter((s) => s.y === mo.y && s.m === mo.m);
    return {
      month: mo.label,
      gross: paiseToRupees(toPaise(sumMoney(rows.map((r) => r.gross)))),
      net: paiseToRupees(toPaise(sumMoney(rows.map((r) => r.net)))),
      slips: rows.length,
    };
  });

  // Expenses
  const claims = inScope(
    await db
      .select({
        employeeId: expenseClaims.employeeId,
        date: expenseClaims.transactionDate,
        amount: expenseClaims.amount,
        approvedAmount: expenseClaims.approvedAmount,
        status: expenseClaims.status,
        reimbursedAt: expenseClaims.reimbursedAt,
        category: expenseCategories.name,
      })
      .from(expenseClaims)
      .innerJoin(expenseCategories, eq(expenseCategories.id, expenseClaims.categoryId))
      .where(and(ne(expenseClaims.status, "draft"), gte(expenseClaims.transactionDate, f.from), lte(expenseClaims.transactionDate, f.to))),
  );
  const paid = inScope(
    await db
      .select({ employeeId: expenseClaims.employeeId, reimbursedAt: expenseClaims.reimbursedAt, amount: expenseClaims.amount, approvedAmount: expenseClaims.approvedAmount })
      .from(expenseClaims)
      .where(and(eq(expenseClaims.status, "reimbursed"), isNotNull(expenseClaims.reimbursedAt))),
  );
  const accepted = (c: (typeof claims)[number]) => ["approved", "reimbursed"].includes(c.status);
  const expenses = months.map((mo) => {
    const rows = claims.filter((c) => monthOf(c.date) === mo.key);
    const reimb = paid.filter((p) => p.reimbursedAt && monthOf(p.reimbursedAt.toISOString()) === mo.key);
    return {
      month: mo.label,
      submitted: paiseToRupees(toPaise(sumMoney(rows.map((r) => r.amount)))),
      approved: paiseToRupees(toPaise(sumMoney(rows.filter(accepted).map((r) => r.approvedAmount ?? r.amount)))),
      reimbursed: paiseToRupees(toPaise(sumMoney(reimb.map((r) => r.approvedAmount ?? r.amount)))),
    };
  });
  const catMap = new Map<string, bigint>();
  for (const c of claims.filter(accepted)) catMap.set(c.category, (catMap.get(c.category) ?? 0n) + toPaise(c.approvedAmount ?? c.amount));
  const expenseByCategory = [...catMap.entries()].map(([name, p]) => ({ name, value: paiseToRupees(p) })).sort((a, b) => b.value - a.value);
  const empBranch = new Map(emps.map((e) => [e.id, e.branchId]));
  const expenseByBranch = branchRows
    .map((b) => ({ name: b.name, value: paiseToRupees(claims.filter((c) => accepted(c) && empBranch.get(c.employeeId) === b.id).reduce((a, c) => a + toPaise(c.approvedAmount ?? c.amount), 0n)) }))
    .filter((x) => x.value > 0);

  const totals = {
    activeEmployees: current.length,
    joiners: headcount.reduce((a, h) => a + h.joiners, 0),
    leavers: headcount.reduce((a, h) => a + h.leavers, 0),
    salaryGross: fromPaise(slips.filter((s) => months.some((m) => m.y === s.y && m.m === s.m)).reduce((a, s) => a + toPaise(s.gross), 0n)),
    expensesApproved: sumMoney(claims.filter(accepted).map((c) => c.approvedAmount ?? c.amount)),
    leaveDays: leaves.reduce((a, l) => a + Number(l.days), 0),
    attendanceRate: await attendanceRate(db, att, emps, branchRows, f),
  };

  return { months: months.map((m) => m.label), headcount, byBranch, byDepartment, attendance, leaveByMonth, leaveByType, leaveTypeNames, salary, expenses, expenseByCategory, expenseByBranch, totals };
}

/** Share of expected working days (branch working days minus branch holidays and approved leave) with a present record. */
async function attendanceRate(
  db: Tx,
  att: { employeeId: string; date: string; status: string }[],
  emps: { id: string; joiningDate: string; status: string; lastWorkingDate: string | null; branchId: string }[],
  branchRows: { id: string; workingDays: number[] }[],
  f: AnalyticsFilter,
) {
  const today = todayIn();
  const to = f.to < today ? f.to : today;
  // Count from the first recorded day, so a newly switched-on attendance module isn't read as months of absence.
  const first = att.reduce<string | null>((m, a) => (m === null || a.date < m ? a.date : m), null);
  if (!first) return null;
  const from = first > f.from ? first : f.from;
  if (to < from) return null;
  const days = eachDay(from, to);
  const workdays = new Map<string, Set<string>>();
  for (const b of branchRows) {
    const hol = await holidayDatesForBranch(db, b.id, from, to);
    workdays.set(b.id, new Set(days.filter((d) => b.workingDays.includes(weekdayOf(d)) && !hol.has(d))));
  }
  const leaveDays = new Set(att.filter((a) => a.status === "leave").map((a) => `${a.employeeId}|${a.date}`));
  let expected = 0;
  let present = 0;
  const presentSet = new Set(att.filter((a) => a.status === "present" || a.status === "half_day").map((a) => `${a.employeeId}|${a.date}`));
  for (const e of emps) {
    for (const d of workdays.get(e.branchId) ?? []) {
      if (e.joiningDate > d || (e.lastWorkingDate && e.lastWorkingDate < d)) continue;
      if (leaveDays.has(`${e.id}|${d}`)) continue;
      expected++;
      if (presentSet.has(`${e.id}|${d}`)) present++;
    }
  }
  if (expected === 0 || present === 0) return null;
  return Math.min(100, Math.round((present / expected) * 100));
}
