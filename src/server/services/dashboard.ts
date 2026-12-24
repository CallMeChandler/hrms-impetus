import "server-only";
import { and, desc, eq, inArray, ne, sql } from "drizzle-orm";
import type { Tx } from "../db";
import {
  attendanceCorrections,
  attendanceRecords,
  branches,
  dashboardPrefs,
  departments,
  documentRequests,
  employees,
  expenseClaims,
  leaveRequests,
  leaveTypes,
  salarySlips,
  tickets,
} from "../db/schema";
import { branchFilter, can, type Ctx } from "../auth/context";
import { addDays, formatDate, monthRange, parseISO, todayIn, WEEKDAYS, MONTHS } from "@/lib/dates";
import { sumMoney } from "@/lib/money";
import { getSetting } from "./settings";
import { getBalances, onLeaveToday } from "./leave";
import { listHolidays } from "./holidays";
import { visibleAnnouncements } from "./announcements";
import { approvalCounts } from "./approvals";
import { analytics } from "./analytics";
import { DOCUMENT_TYPES } from "../db/defaults";

export const WIDGETS = {
  quick: { title: "Quick actions", admin: false },
  attendance: { title: "Today", admin: false },
  leave: { title: "Leave balance", admin: false },
  holidays: { title: "Upcoming holidays", admin: false },
  payslip: { title: "Latest salary slip", admin: false },
  expenses: { title: "My expense claims", admin: false },
  requests: { title: "My requests", admin: false },
  announcements: { title: "Announcements", admin: false },
  celebrations: { title: "Birthdays and anniversaries", admin: false },
  overview: { title: "Company today", admin: true },
  approvals: { title: "Waiting for you", admin: true },
  people: { title: "People", admin: true },
  trends: { title: "Trends", admin: true },
  away: { title: "Away today", admin: true },
} as const;
export type WidgetId = keyof typeof WIDGETS;

const DEFAULT_ORDER: WidgetId[] = ["overview", "approvals", "quick", "attendance", "leave", "holidays", "trends", "people", "away", "payslip", "expenses", "requests", "announcements", "celebrations"];

function allowedWidgets(ctx: Ctx, modules: Record<string, boolean>): Set<WidgetId> {
  const s = new Set<WidgetId>(["quick", "holidays", "announcements", "celebrations"]);
  const hasProfile = Boolean(ctx.employee);
  if (hasProfile && modules.attendance) s.add("attendance");
  if (hasProfile && modules.leave) s.add("leave");
  if (hasProfile && modules.salary) s.add("payslip");
  if (hasProfile && modules.expenses) s.add("expenses");
  if (hasProfile) s.add("requests");
  if (!modules.announcements) s.delete("announcements");
  if (can(ctx, "employees.view")) {
    s.add("overview");
    s.add("people");
    s.add("away");
  }
  if (
    ["leave.approve", "attendance.approve", "expenses.approve", "expenses.reimburse", "documents.generate", "grievances.manage"].some((p) => can(ctx, p as never))
  )
    s.add("approvals");
  if (can(ctx, "analytics.view")) s.add("trends");
  return s;
}

export async function getLayout(ctx: Ctx, db: Tx) {
  const modules = await getSetting(db, "modules");
  const allowed = allowedWidgets(ctx, modules);
  const pref = await db.query.dashboardPrefs.findFirst({ where: eq(dashboardPrefs.userId, ctx.user.id) });
  const saved = (pref?.layout ?? []).filter((w) => allowed.has(w.id as WidgetId));
  const missing = DEFAULT_ORDER.filter((id) => allowed.has(id) && !saved.some((w) => w.id === id)).map((id) => ({ id, visible: true }));
  return [...saved, ...missing].map((w) => ({ id: w.id as WidgetId, visible: w.visible, title: WIDGETS[w.id as WidgetId].title }));
}

export async function saveLayout(ctx: Ctx, db: Tx, layout: { id: string; visible: boolean }[]) {
  const modules = await getSetting(db, "modules");
  const allowed = allowedWidgets(ctx, modules);
  const clean = layout.filter((w, i, arr) => allowed.has(w.id as WidgetId) && arr.findIndex((x) => x.id === w.id) === i).map((w) => ({ id: w.id, visible: Boolean(w.visible) }));
  await db
    .insert(dashboardPrefs)
    .values({ userId: ctx.user.id, layout: clean })
    .onConflictDoUpdate({ target: dashboardPrefs.userId, set: { layout: clean, updatedAt: new Date() } });
}

export async function resetLayout(ctx: Ctx, db: Tx) {
  await db.delete(dashboardPrefs).where(eq(dashboardPrefs.userId, ctx.user.id));
}

/** Birthdays and work anniversaries in the next `days` days (month and day only, never the birth year). */
export async function upcomingCelebrations(db: Tx, days = 30, today = todayIn()) {
  const rows = await db
    .select({ id: employees.id, fullName: employees.fullName, photoFileId: employees.photoFileId, dateOfBirth: employees.dateOfBirth, joiningDate: employees.joiningDate, branch: branches.name })
    .from(employees)
    .leftJoin(branches, eq(branches.id, employees.branchId))
    .where(ne(employees.status, "exited"));
  const t = parseISO(today);
  const out: { employeeId: string; fullName: string; photoFileId: string | null; kind: "birthday" | "anniversary"; date: string; years?: number; branch: string | null }[] = [];
  const nextOccurrence = (iso: string) => {
    const { m, d } = parseISO(iso);
    let y = t.y;
    let cand = `${y}-${String(m).padStart(2, "0")}-${String(Math.min(d, m === 2 && d === 29 ? 28 : d)).padStart(2, "0")}`;
    if (cand < today) {
      y++;
      cand = `${y}-${cand.slice(5)}`;
    }
    return { date: cand, y };
  };
  const limit = addDays(today, days);
  for (const r of rows) {
    if (r.dateOfBirth) {
      const n = nextOccurrence(r.dateOfBirth);
      if (n.date <= limit) out.push({ employeeId: r.id, fullName: r.fullName, photoFileId: r.photoFileId, kind: "birthday", date: n.date, branch: r.branch });
    }
    if (r.joiningDate && r.joiningDate < today) {
      const n = nextOccurrence(r.joiningDate);
      const years = n.y - parseISO(r.joiningDate).y;
      if (years >= 1 && n.date <= limit) out.push({ employeeId: r.id, fullName: r.fullName, photoFileId: r.photoFileId, kind: "anniversary", date: n.date, years, branch: r.branch });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export async function loadDashboard(ctx: Ctx, db: Tx) {
  const today = todayIn();
  const modules = await getSetting(db, "modules");
  const layout = await getLayout(ctx, db);
  const visible = new Set(layout.filter((w) => w.visible).map((w) => w.id));
  const emp = ctx.employee;
  const attendanceSettings = await getSetting(db, "attendance");

  const data: {
    layout: typeof layout;
    subtitle: string;
    today: string;
    modules: typeof modules;
    profile: { name: string; code: string | null; designation: string | null; branch: string | null; branchId: string | null; photoFileId: string | null } | null;
    attendance?: { record: typeof attendanceRecords.$inferSelect | null; isHoliday: string | null; isWeeklyOff: boolean; onLeave: boolean; allowWfh: boolean; selfCheckIn: boolean; officeStart: string; officeEnd: string };
    leave?: Awaited<ReturnType<typeof getBalances>>;
    holidays?: { id: string; date: string; name: string; type: string | null; branches: string | null }[];
    adminActions: { href: string; label: string; icon: "employee" | "salary" | "document" | "announcement" }[];
    payslip?: { id: string; periodYear: number; periodMonth: number; netPay: string; publishedAt: Date | null } | null;
    expenses?: { id: string; refNo: string; title: string; status: string; amount: string; approvedAmount: string | null }[];
    requests?: { kind: string; label: string; status: string; href: string; date: string }[];
    announcements?: Awaited<ReturnType<typeof visibleAnnouncements>>;
    celebrations?: Awaited<ReturnType<typeof upcomingCelebrations>>;
    overview?: { active: number; checkedIn: number; wfh: number; onLeave: number; joinersThisMonth: number; leaversThisMonth: number; unpaidReimbursements: string; unpaidCount: number; salaryLastMonth: string; salaryLastMonthLabel: string; pendingDocuments: number };
    approvals?: Awaited<ReturnType<typeof approvalCounts>>;
    people?: { byBranch: { name: string; value: number }[]; byDepartment: { name: string; value: number }[] };
    trends?: { headcount: { month: string; headcount: number; joiners: number; leavers: number }[]; salary: { month: string; gross: number; net: number }[]; expenses: { month: string; submitted: number; approved: number; reimbursed: number }[] };
    away?: Awaited<ReturnType<typeof onLeaveToday>>;
  } = { layout, subtitle: "", today, modules, profile: null, adminActions: [] };
  if (can(ctx, "employees.create")) data.adminActions.push({ href: "/employees/new", label: "Add an employee", icon: "employee" });
  if (modules.salary && can(ctx, "salary.create")) data.adminActions.push({ href: "/payslips/new", label: "Create a salary slip", icon: "salary" });
  if (modules.documents && can(ctx, "documents.generate")) data.adminActions.push({ href: "/documents/new", label: "Issue a letter", icon: "document" });
  if (modules.announcements && can(ctx, "announcements.create")) data.adminActions.push({ href: "/announcements?new=1", label: "Post an announcement", icon: "announcement" });

  let branch: typeof branches.$inferSelect | null = null;
  if (emp) {
    branch = (await db.query.branches.findFirst({ where: eq(branches.id, emp.branchId) })) ?? null;
    const designation = emp.designationId ? await db.query.designations.findFirst({ where: (d, { eq }) => eq(d.id, emp.designationId!) }) : null;
    data.profile = { name: emp.fullName, code: emp.employeeCode, designation: designation?.name ?? null, branch: branch?.name ?? null, branchId: emp.branchId, photoFileId: emp.photoFileId };
  } else {
    data.profile = { name: ctx.user.displayName, code: null, designation: ctx.isSuperadmin ? "Superadmin" : null, branch: null, branchId: null, photoFileId: null };
  }

  // Holidays are always needed for the subtitle.
  const holidayRows = await listHolidays(db, { from: today, to: addDays(today, 120), branchId: emp?.branchId ?? null });
  const allBranches = await db.select({ id: branches.id, name: branches.name }).from(branches);
  data.holidays = holidayRows.slice(0, 5).map((h) => ({
    id: h.id,
    date: h.date,
    name: h.name,
    type: h.type,
    branches: emp ? null : h.branchIds.length >= allBranches.length ? "All offices" : allBranches.filter((b) => h.branchIds.includes(b.id)).map((b) => b.name).join(", "),
  }));

  if (emp && visible.has("attendance")) {
    const record = (await db.query.attendanceRecords.findFirst({ where: and(eq(attendanceRecords.employeeId, emp.id), eq(attendanceRecords.date, today)) })) ?? null;
    const holidayToday = holidayRows.find((h) => h.date === today)?.name ?? null;
    const leaveToday = await db
      .select({ id: leaveRequests.id })
      .from(leaveRequests)
      .where(and(eq(leaveRequests.employeeId, emp.id), eq(leaveRequests.status, "approved"), sql`${leaveRequests.startDate} <= ${today}`, sql`${leaveRequests.endDate} >= ${today}`));
    const wd = new Date(`${today}T12:00:00Z`).getUTCDay();
    data.attendance = {
      record,
      isHoliday: holidayToday,
      isWeeklyOff: branch ? !branch.workingDays.includes(wd) : false,
      onLeave: leaveToday.length > 0,
      allowWfh: attendanceSettings.allowWorkFromHome,
      selfCheckIn: attendanceSettings.selfCheckIn,
      officeStart: branch?.officeStart ?? "09:30",
      officeEnd: branch?.officeEnd ?? "18:30",
    };
  }
  if (emp && visible.has("leave")) data.leave = (await getBalances(db, emp.id)).filter((b) => !b.unlimited);
  if (emp && visible.has("payslip")) {
    const [slip] = await db
      .select({ id: salarySlips.id, periodYear: salarySlips.periodYear, periodMonth: salarySlips.periodMonth, netPay: salarySlips.netPay, publishedAt: salarySlips.publishedAt })
      .from(salarySlips)
      .where(and(eq(salarySlips.employeeId, emp.id), eq(salarySlips.status, "published")))
      .orderBy(desc(salarySlips.periodYear), desc(salarySlips.periodMonth))
      .limit(1);
    data.payslip = slip ?? null;
  }
  if (emp && visible.has("expenses")) {
    data.expenses = await db
      .select({ id: expenseClaims.id, refNo: expenseClaims.refNo, title: expenseClaims.title, status: expenseClaims.status, amount: expenseClaims.amount, approvedAmount: expenseClaims.approvedAmount })
      .from(expenseClaims)
      .where(and(eq(expenseClaims.employeeId, emp.id), inArray(expenseClaims.status, ["draft", "submitted", "clarification", "approved"])))
      .orderBy(desc(expenseClaims.updatedAt))
      .limit(5);
  }
  if (emp && visible.has("requests")) {
    const reqs: NonNullable<typeof data.requests> = [];
    const lr = await db
      .select({ id: leaveRequests.id, status: leaveRequests.status, start: leaveRequests.startDate, end: leaveRequests.endDate, type: leaveTypes.name, createdAt: leaveRequests.createdAt })
      .from(leaveRequests)
      .innerJoin(leaveTypes, eq(leaveTypes.id, leaveRequests.leaveTypeId))
      .where(and(eq(leaveRequests.employeeId, emp.id), inArray(leaveRequests.status, ["pending", "clarification"])));
    for (const r of lr) reqs.push({ kind: "leave", label: `${r.type}, ${formatDate(r.start)}${r.end !== r.start ? ` to ${formatDate(r.end)}` : ""}`, status: r.status, href: "/leave", date: r.createdAt.toISOString() });
    const ac = await db.select().from(attendanceCorrections).where(and(eq(attendanceCorrections.employeeId, emp.id), eq(attendanceCorrections.status, "pending")));
    for (const r of ac) reqs.push({ kind: "attendance", label: `Attendance correction for ${formatDate(r.date)}`, status: r.status, href: "/attendance", date: r.createdAt.toISOString() });
    const dr = await db.select().from(documentRequests).where(and(eq(documentRequests.employeeId, emp.id), eq(documentRequests.status, "pending")));
    for (const r of dr) reqs.push({ kind: "document", label: DOCUMENT_TYPES[r.type] ?? "Document", status: r.status, href: "/documents", date: r.createdAt.toISOString() });
    const tk = await db
      .select({ id: tickets.id, subject: tickets.subject, status: tickets.status, createdAt: tickets.createdAt })
      .from(tickets)
      .where(and(eq(tickets.raisedByUserId, ctx.user.id), inArray(tickets.status, ["open", "in_progress", "awaiting_response"])));
    for (const r of tk) reqs.push({ kind: "helpdesk", label: r.subject, status: r.status, href: `/helpdesk/${r.id}`, date: r.createdAt.toISOString() });
    data.requests = reqs.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6);
  }
  if (visible.has("announcements") && modules.announcements) data.announcements = (await visibleAnnouncements(ctx, db, 4)).filter((a) => a.live);
  if (visible.has("celebrations")) data.celebrations = (await upcomingCelebrations(db, 21)).slice(0, 6);

  const scope = branchFilter(ctx, "employees.view");
  const scopeIds = scope ?? null;
  if (visible.has("overview")) {
    const { from, to } = monthRange(parseISO(today).y, parseISO(today).m);
    const active = await db
      .select({ id: employees.id, joiningDate: employees.joiningDate, status: employees.status, lastWorkingDate: employees.lastWorkingDate, branchId: employees.branchId })
      .from(employees)
      .where(scopeIds ? inArray(employees.branchId, scopeIds) : undefined);
    const ids = active.filter((e) => e.status !== "exited").map((e) => e.id);
    const todayRows = ids.length
      ? await db.select({ status: attendanceRecords.status, workMode: attendanceRecords.workMode, checkInAt: attendanceRecords.checkInAt }).from(attendanceRecords).where(and(eq(attendanceRecords.date, today), inArray(attendanceRecords.employeeId, ids)))
      : [];
    const away = await onLeaveToday(db, today, scopeIds);
    const unpaid = await db
      .select({ amount: expenseClaims.amount, approvedAmount: expenseClaims.approvedAmount })
      .from(expenseClaims)
      .innerJoin(employees, eq(employees.id, expenseClaims.employeeId))
      .where(and(eq(expenseClaims.status, "approved"), scopeIds ? inArray(employees.branchId, scopeIds) : undefined));
    const last = parseISO(addDays(from, -1));
    let salaryLastMonth = "0.00";
    if (can(ctx, "salary.view")) {
      const s = await db
        .select({ gross: salarySlips.totalEarnings })
        .from(salarySlips)
        .innerJoin(employees, eq(employees.id, salarySlips.employeeId))
        .where(and(eq(salarySlips.status, "published"), eq(salarySlips.periodYear, last.y), eq(salarySlips.periodMonth, last.m), scopeIds ? inArray(employees.branchId, scopeIds) : undefined));
      salaryLastMonth = sumMoney(s.map((r) => r.gross));
    }
    const pendingDocs = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(documentRequests)
      .innerJoin(employees, eq(employees.id, documentRequests.employeeId))
      .where(and(eq(documentRequests.status, "pending"), scopeIds ? inArray(employees.branchId, scopeIds) : undefined));
    data.overview = {
      active: ids.length,
      checkedIn: todayRows.filter((r) => r.checkInAt && (r.status === "present" || r.status === "half_day")).length,
      wfh: todayRows.filter((r) => r.workMode === "wfh" && r.checkInAt).length,
      onLeave: away.length,
      joinersThisMonth: active.filter((e) => e.joiningDate >= from && e.joiningDate <= to).length,
      leaversThisMonth: active.filter((e) => e.status === "exited" && e.lastWorkingDate && e.lastWorkingDate >= from && e.lastWorkingDate <= to).length,
      unpaidReimbursements: can(ctx, "expenses.view") ? sumMoney(unpaid.map((u) => u.approvedAmount ?? u.amount)) : "0.00",
      unpaidCount: can(ctx, "expenses.view") ? unpaid.length : 0,
      salaryLastMonth,
      salaryLastMonthLabel: `${MONTHS[last.m - 1]} ${last.y}`,
      pendingDocuments: pendingDocs[0]?.n ?? 0,
    };
  }
  if (visible.has("away")) data.away = await onLeaveToday(db, today, scopeIds);
  if (visible.has("approvals")) data.approvals = await approvalCounts(ctx, db);
  if (visible.has("people")) {
    const rows = await db
      .select({ branch: branches.name, department: departments.name })
      .from(employees)
      .innerJoin(branches, eq(branches.id, employees.branchId))
      .leftJoin(departments, eq(departments.id, employees.departmentId))
      .where(and(ne(employees.status, "exited"), scopeIds ? inArray(employees.branchId, scopeIds) : undefined));
    const tally = (key: (r: (typeof rows)[number]) => string) => {
      const m = new Map<string, number>();
      for (const r of rows) m.set(key(r), (m.get(key(r)) ?? 0) + 1);
      return [...m.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
    };
    data.people = { byBranch: tally((r) => r.branch), byDepartment: tally((r) => r.department ?? "No department") };
  }
  if (visible.has("trends")) {
    const t = parseISO(today);
    const startY = t.m === 12 ? t.y : t.y - 1;
    const startM = t.m === 12 ? 1 : t.m + 1;
    const a = await analytics(ctx, db, { from: `${startY}-${String(startM).padStart(2, "0")}-01`, to: today });
    data.trends = { headcount: a.headcount, salary: a.salary, expenses: a.expenses };
  }

  // Subtitle: one useful sentence.
  const parts: string[] = [];
  const wd = WEEKDAYS[new Date(`${today}T12:00:00Z`).getUTCDay()];
  parts.push(`${wd}, ${formatDate(today, "long")}.`);
  if (data.approvals?.total) parts.push(`${data.approvals.total} ${data.approvals.total === 1 ? "request is" : "requests are"} waiting for you.`);
  else {
    const next = holidayRows.find((h) => h.date >= today);
    if (next) parts.push(next.date === today ? `Today is ${next.name}.` : `Next holiday: ${next.name} on ${formatDate(next.date, "day")}.`);
  }
  data.subtitle = parts.join(" ");
  return data;
}

export type DashboardData = Awaited<ReturnType<typeof loadDashboard>>;
