import "server-only";
import { and, asc, desc, eq, gte, inArray, lte, ne } from "drizzle-orm";
import type { Tx } from "../db";
import { attendanceCorrections, attendanceRecords, branches, employees, leaveRequests, leaveTypes } from "../db/schema";
import { AuthError, assertCan, branchFilter, can, getUserByEmployee, isSelf, usersWithPermission, type Ctx } from "../auth/context";
import { audit } from "../lib/audit";
import { UserError } from "../lib/errors";
import { holidayDatesForBranch } from "./holidays";
import { getSetting } from "./settings";
import { notify } from "./notifications";
import { eachDay, formatDate, hhmmToMinutes, istInstant, minutesOfDayIn, monthRange, todayIn, weekdayOf } from "@/lib/dates";

export type DayStatus = "present" | "wfh" | "half_day" | "absent" | "leave" | "holiday" | "weekly_off" | "upcoming" | "today";

export type DayCell = {
  date: string;
  status: DayStatus;
  label?: string;
  checkInAt?: string | null;
  checkOutAt?: string | null;
  workedMinutes?: number | null;
  isLate?: boolean;
  isEarlyExit?: boolean;
  source?: string;
  note?: string | null;
};

async function assertModule(db: Tx) {
  const m = await getSetting(db, "modules");
  if (!m.attendance) throw new UserError("Attendance is turned off for the company.");
}

export async function todayRecord(db: Tx, employeeId: string) {
  return db.query.attendanceRecords.findFirst({ where: and(eq(attendanceRecords.employeeId, employeeId), eq(attendanceRecords.date, todayIn())) });
}

export async function checkIn(ctx: Ctx, db: Tx, workMode: "office" | "wfh") {
  await assertModule(db);
  const emp = ctx.employee;
  if (!emp) throw new UserError("Only employees can check in.");
  const s = await getSetting(db, "attendance");
  if (!s.selfCheckIn) throw new UserError("Self check-in is turned off. HR records attendance for you.");
  if (workMode === "wfh" && !s.allowWorkFromHome) throw new UserError("Work from home isn't enabled.");
  const branch = (await db.query.branches.findFirst({ where: eq(branches.id, emp.branchId) }))!;
  const today = todayIn(branch.timezone);
  const existing = await db.query.attendanceRecords.findFirst({ where: and(eq(attendanceRecords.employeeId, emp.id), eq(attendanceRecords.date, today)) });
  if (existing?.checkInAt) throw new UserError("You've already checked in today.");
  const now = new Date();
  const isLate = minutesOfDayIn(now, branch.timezone) > hhmmToMinutes(branch.officeStart) + branch.graceMinutes;
  const values = { status: "present", workMode, checkInAt: now, isLate, source: "self", updatedBy: ctx.user.id, updatedAt: now };
  if (existing) await db.update(attendanceRecords).set(values).where(eq(attendanceRecords.id, existing.id));
  else await db.insert(attendanceRecords).values({ employeeId: emp.id, date: today, ...values });
  return { at: now, isLate };
}

export async function checkOut(ctx: Ctx, db: Tx) {
  await assertModule(db);
  const emp = ctx.employee;
  if (!emp) throw new UserError("Only employees can check out.");
  const branch = (await db.query.branches.findFirst({ where: eq(branches.id, emp.branchId) }))!;
  const rec = await db.query.attendanceRecords.findFirst({ where: and(eq(attendanceRecords.employeeId, emp.id), eq(attendanceRecords.date, todayIn(branch.timezone))) });
  if (!rec?.checkInAt) throw new UserError("Check in first.");
  if (rec.checkOutAt) throw new UserError("You've already checked out today.");
  const now = new Date();
  const worked = Math.max(0, Math.round((now.getTime() - rec.checkInAt.getTime()) / 60000));
  const isEarlyExit = minutesOfDayIn(now, branch.timezone) < hhmmToMinutes(branch.officeEnd);
  await db.update(attendanceRecords).set({ checkOutAt: now, workedMinutes: worked, isEarlyExit, updatedAt: now }).where(eq(attendanceRecords.id, rec.id));
  return { at: now, worked };
}

/** Month calendar for one employee: merges records, approved leave, branch holidays and weekly offs. */
export async function monthView(db: Tx, employeeId: string, year: number, month: number): Promise<DayCell[]> {
  const emp = await db.query.employees.findFirst({ where: eq(employees.id, employeeId) });
  if (!emp) return [];
  const branch = (await db.query.branches.findFirst({ where: eq(branches.id, emp.branchId) }))!;
  const { from, to } = monthRange(year, month);
  const today = todayIn(branch.timezone);
  const [records, hol, leaves] = await Promise.all([
    db.select().from(attendanceRecords).where(and(eq(attendanceRecords.employeeId, employeeId), gte(attendanceRecords.date, from), lte(attendanceRecords.date, to))),
    holidayDatesForBranch(db, branch.id, from, to),
    db
      .select({ startDate: leaveRequests.startDate, endDate: leaveRequests.endDate, name: leaveTypes.name })
      .from(leaveRequests)
      .innerJoin(leaveTypes, eq(leaveTypes.id, leaveRequests.leaveTypeId))
      .where(and(eq(leaveRequests.employeeId, employeeId), eq(leaveRequests.status, "approved"), lte(leaveRequests.startDate, to), gte(leaveRequests.endDate, from))),
  ]);
  const byDate = new Map(records.map((r) => [r.date, r]));
  return eachDay(from, to).map((d): DayCell => {
    const r = byDate.get(d);
    const leave = leaves.find((l) => l.startDate <= d && l.endDate >= d);
    const working = branch.workingDays.includes(weekdayOf(d));
    const beforeJoin = d < emp.joiningDate || (emp.lastWorkingDate && d > emp.lastWorkingDate);
    if (r && (r.checkInAt || r.source !== "leave")) {
      const status: DayStatus = r.status === "present" && r.workMode === "wfh" ? "wfh" : (r.status as DayStatus);
      return {
        date: d,
        status,
        label: leave && status === "half_day" ? leave.name : undefined,
        checkInAt: r.checkInAt?.toISOString() ?? null,
        checkOutAt: r.checkOutAt?.toISOString() ?? null,
        workedMinutes: r.workedMinutes,
        isLate: r.isLate,
        isEarlyExit: r.isEarlyExit,
        source: r.source,
        note: r.source === "leave" ? null : r.note,
      };
    }
    if (leave) return { date: d, status: r?.status === "half_day" ? "half_day" : "leave", label: leave.name };
    if (hol.has(d)) return { date: d, status: "holiday", label: hol.get(d) };
    if (!working) return { date: d, status: "weekly_off" };
    if (beforeJoin) return { date: d, status: "upcoming", label: "Not employed" };
    if (d > today) return { date: d, status: "upcoming" };
    if (d === today) return { date: d, status: "today" };
    return { date: d, status: "absent" };
  });
}

export function summarize(cells: DayCell[]) {
  const s = { present: 0, wfh: 0, half_day: 0, absent: 0, leave: 0, holiday: 0, weekly_off: 0, late: 0, workedMinutes: 0, workingDays: 0 };
  for (const c of cells) {
    if (c.status in s) (s as Record<string, number>)[c.status]++;
    if (c.isLate) s.late++;
    s.workedMinutes += c.workedMinutes ?? 0;
    if (!["holiday", "weekly_off", "upcoming"].includes(c.status)) s.workingDays++;
  }
  return s;
}

export async function assertCanViewAttendance(ctx: Ctx, db: Tx, employeeId: string) {
  if (isSelf(ctx, employeeId)) return;
  const e = await db.query.employees.findFirst({ where: eq(employees.id, employeeId) });
  if (!e || !can(ctx, "attendance.view", e.branchId)) throw new AuthError();
}

export type CorrectionInput = {
  date: string;
  requestedCheckIn: string | null;
  requestedCheckOut: string | null;
  requestedStatus: "present" | "half_day" | "absent" | null;
  requestedWorkMode: "office" | "wfh" | null;
  reason: string;
};

export async function requestCorrection(ctx: Ctx, db: Tx, input: CorrectionInput) {
  await assertModule(db);
  const emp = ctx.employee;
  if (!emp) throw new UserError("Only employees can request corrections.");
  if (input.date > todayIn()) throw new UserError("You can only correct today or earlier.");
  if (input.requestedCheckIn && input.requestedCheckOut && input.requestedCheckOut <= input.requestedCheckIn) {
    throw new UserError("Check-out must be after check-in.");
  }
  const pending = await db.query.attendanceCorrections.findFirst({
    where: and(eq(attendanceCorrections.employeeId, emp.id), eq(attendanceCorrections.date, input.date), eq(attendanceCorrections.status, "pending")),
  });
  if (pending) throw new UserError("You already have a pending correction for this date.");
  return db.transaction(async (tx) => {
    const [row] = await tx.insert(attendanceCorrections).values({ employeeId: emp.id, ...input }).returning();
    await audit(tx, ctx, { action: "attendance.correction_request", entityType: "attendance_correction", entityId: row.id, summary: `Requested attendance correction for ${input.date}` });
    const approvers = (await usersWithPermission(tx, "attendance.approve", emp.branchId)).filter((u) => u.id !== ctx.user.id).map((u) => u.id);
    await notify(tx, {
      userIds: approvers,
      type: "attendance",
      title: `${emp.fullName} requested an attendance correction`,
      body: `${formatDate(input.date)}: ${input.reason.slice(0, 120)}`,
      link: "/approvals?tab=attendance",
      email: { subject: `Attendance correction from ${emp.fullName}`, paragraphs: [`${emp.fullName} asked to correct their attendance for ${formatDate(input.date, "long")}.`, `Reason: ${input.reason}`], actionLabel: "Review request" },
      createdBy: ctx.user.id,
    });
    return row;
  });
}

async function applyToRecord(
  tx: Tx,
  employeeId: string,
  date: string,
  v: { checkIn: string | null; checkOut: string | null; status: string | null; workMode: string | null; note: string | null },
  source: "manual" | "correction",
  userId: string,
) {
  const emp = (await tx.query.employees.findFirst({ where: eq(employees.id, employeeId) }))!;
  const branch = (await tx.query.branches.findFirst({ where: eq(branches.id, emp.branchId) }))!;
  const existing = await tx.query.attendanceRecords.findFirst({ where: and(eq(attendanceRecords.employeeId, employeeId), eq(attendanceRecords.date, date)) });
  const checkInAt = v.checkIn ? istInstant(date, v.checkIn) : (existing?.checkInAt ?? null);
  const checkOutAt = v.checkOut ? istInstant(date, v.checkOut) : (existing?.checkOutAt ?? null);
  const workedMinutes = checkInAt && checkOutAt ? Math.max(0, Math.round((checkOutAt.getTime() - checkInAt.getTime()) / 60000)) : null;
  const values = {
    status: v.status ?? (checkInAt ? "present" : (existing?.status ?? "present")),
    workMode: v.workMode ?? existing?.workMode ?? "office",
    checkInAt,
    checkOutAt,
    workedMinutes,
    isLate: checkInAt ? minutesOfDayIn(checkInAt, branch.timezone) > hhmmToMinutes(branch.officeStart) + branch.graceMinutes : false,
    isEarlyExit: checkOutAt ? minutesOfDayIn(checkOutAt, branch.timezone) < hhmmToMinutes(branch.officeEnd) : false,
    source,
    note: v.note,
    updatedBy: userId,
    updatedAt: new Date(),
  };
  if (existing) await tx.update(attendanceRecords).set(values).where(eq(attendanceRecords.id, existing.id));
  else await tx.insert(attendanceRecords).values({ employeeId, date, ...values });
}

export async function reviewCorrection(ctx: Ctx, db: Tx, id: string, approve: boolean, note: string | null) {
  const c = await db.query.attendanceCorrections.findFirst({ where: eq(attendanceCorrections.id, id) });
  if (!c) throw new UserError("This request no longer exists.");
  const emp = (await db.query.employees.findFirst({ where: eq(employees.id, c.employeeId) }))!;
  assertCan(ctx, approve ? "attendance.approve" : "attendance.reject", emp.branchId);
  if (isSelf(ctx, emp.id)) throw new AuthError("You can't review your own correction.");
  if (c.status !== "pending") throw new UserError(`This request is already ${c.status}.`);
  if (!approve && !note) throw new UserError("Add a note so the employee knows why.", { note: "Required" });
  await db.transaction(async (tx) => {
    const upd = await tx
      .update(attendanceCorrections)
      .set({ status: approve ? "approved" : "rejected", reviewerId: ctx.user.id, reviewNote: note, reviewedAt: new Date() })
      .where(and(eq(attendanceCorrections.id, id), eq(attendanceCorrections.status, "pending")))
      .returning();
    if (!upd.length) throw new UserError("Someone else just reviewed this request.");
    if (approve) {
      await applyToRecord(tx, c.employeeId, c.date, { checkIn: c.requestedCheckIn, checkOut: c.requestedCheckOut, status: c.requestedStatus, workMode: c.requestedWorkMode, note: `Correction: ${c.reason}` }, "correction", ctx.user.id);
    }
    await audit(tx, ctx, { action: approve ? "attendance.correction_approve" : "attendance.correction_reject", entityType: "attendance_correction", entityId: id, summary: `${approve ? "Approved" : "Rejected"} ${emp.fullName}'s correction for ${c.date}` });
    const owner = await getUserByEmployee(tx, emp.id);
    if (owner) {
      await notify(tx, {
        userIds: [owner.id],
        type: "attendance",
        title: `Your attendance correction for ${formatDate(c.date)} was ${approve ? "approved" : "rejected"}`,
        body: note,
        link: "/attendance",
        email: { subject: `Attendance correction ${approve ? "approved" : "rejected"}`, paragraphs: [`Your correction for ${formatDate(c.date, "long")} was ${approve ? "approved" : "rejected"}.`, ...(note ? [`Note: ${note}`] : [])] },
        createdBy: ctx.user.id,
      });
    }
  });
}

export async function manualUpdate(
  ctx: Ctx,
  db: Tx,
  input: { employeeId: string; date: string; checkIn: string | null; checkOut: string | null; status: "present" | "half_day" | "absent" | "leave" | "holiday"; workMode: "office" | "wfh"; note: string | null },
) {
  const emp = await db.query.employees.findFirst({ where: eq(employees.id, input.employeeId) });
  if (!emp) throw new UserError("This employee no longer exists.");
  assertCan(ctx, "attendance.edit", emp.branchId);
  if (isSelf(ctx, emp.id) && !ctx.isSuperadmin) throw new AuthError("Ask another administrator to change your own attendance.");
  await db.transaction(async (tx) => {
    await applyToRecord(tx, input.employeeId, input.date, { checkIn: input.checkIn, checkOut: input.checkOut, status: input.status, workMode: input.workMode, note: input.note }, "manual", ctx.user.id);
    await audit(tx, ctx, { action: "attendance.manual_update", entityType: "attendance", entityId: input.employeeId, summary: `Updated ${emp.fullName}'s attendance for ${input.date}`, metadata: input });
  });
}

export async function myCorrections(ctx: Ctx, db: Tx) {
  if (!ctx.employee) return [];
  return db.select().from(attendanceCorrections).where(eq(attendanceCorrections.employeeId, ctx.employee.id)).orderBy(desc(attendanceCorrections.createdAt)).limit(50);
}

/** Today's attendance board for administrators. */
export async function dayBoard(ctx: Ctx, db: Tx, date: string, branchId?: string | null) {
  const scope = branchFilter(ctx, "attendance.view");
  if (Array.isArray(scope) && !scope.length) throw new AuthError();
  const where = [ne(employees.status, "exited"), lte(employees.joiningDate, date)];
  if (scope) where.push(inArray(employees.branchId, scope));
  if (branchId) where.push(eq(employees.branchId, branchId));
  const emps = await db
    .select({ id: employees.id, fullName: employees.fullName, employeeCode: employees.employeeCode, photoFileId: employees.photoFileId, branchId: employees.branchId })
    .from(employees)
    .where(and(...where))
    .orderBy(asc(employees.fullName));
  if (!emps.length) return [];
  const ids = emps.map((e) => e.id);
  const [records, leaves, allBranches] = await Promise.all([
    db.select().from(attendanceRecords).where(and(eq(attendanceRecords.date, date), inArray(attendanceRecords.employeeId, ids))),
    db
      .select({ employeeId: leaveRequests.employeeId, name: leaveTypes.name })
      .from(leaveRequests)
      .innerJoin(leaveTypes, eq(leaveTypes.id, leaveRequests.leaveTypeId))
      .where(and(eq(leaveRequests.status, "approved"), lte(leaveRequests.startDate, date), gte(leaveRequests.endDate, date), inArray(leaveRequests.employeeId, ids))),
    db.select().from(branches),
  ]);
  const holidaysByBranch = new Map<string, Map<string, string>>();
  for (const b of allBranches) holidaysByBranch.set(b.id, await holidayDatesForBranch(db, b.id, date, date));
  const today = todayIn();
  return emps.map((e) => {
    const r = records.find((x) => x.employeeId === e.id);
    const l = leaves.find((x) => x.employeeId === e.id);
    const b = allBranches.find((x) => x.id === e.branchId)!;
    let status: DayStatus;
    let label: string | undefined;
    if (r && (r.checkInAt || r.source !== "leave")) status = r.status === "present" && r.workMode === "wfh" ? "wfh" : (r.status as DayStatus);
    else if (l) {
      status = "leave";
      label = l.name;
    } else if (holidaysByBranch.get(b.id)?.has(date)) {
      status = "holiday";
      label = holidaysByBranch.get(b.id)!.get(date);
    } else if (!b.workingDays.includes(weekdayOf(date))) status = "weekly_off";
    else status = date === today ? "today" : date > today ? "upcoming" : "absent";
    return { ...e, branchName: b.name, status, label, checkInAt: r?.checkInAt ?? null, checkOutAt: r?.checkOutAt ?? null, isLate: r?.isLate ?? false, workedMinutes: r?.workedMinutes ?? null };
  });
}

export async function attendanceRows(ctx: Ctx, db: Tx, from: string, to: string, branchId?: string | null) {
  const scope = branchFilter(ctx, "attendance.export");
  if (Array.isArray(scope) && !scope.length) throw new AuthError();
  const where = [gte(attendanceRecords.date, from), lte(attendanceRecords.date, to)];
  if (scope) where.push(inArray(employees.branchId, scope));
  if (branchId) where.push(eq(employees.branchId, branchId));
  return db
    .select({ r: attendanceRecords, employeeName: employees.fullName, employeeCode: employees.employeeCode, branchName: branches.name })
    .from(attendanceRecords)
    .innerJoin(employees, eq(employees.id, attendanceRecords.employeeId))
    .innerJoin(branches, eq(branches.id, employees.branchId))
    .where(and(...where))
    .orderBy(asc(attendanceRecords.date), asc(employees.fullName));
}
