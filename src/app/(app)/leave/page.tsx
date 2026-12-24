import Link from "next/link";
import { notFound } from "next/navigation";
import { Download, Plus } from "lucide-react";
import { eq } from "drizzle-orm";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { can } from "@/server/auth/context";
import { getBalances, leaveAllocationsConfigured, listLeaveRequests, whoIsAway } from "@/server/services/leave";
import { approvalInbox } from "@/server/services/approvals";
import { getSetting } from "@/server/services/settings";
import { lookups } from "@/server/services/employees";
import { holidayDatesForBranch } from "@/server/services/holidays";
import { employees } from "@/server/db/schema";
import { Card, CardHeader, Notice, PageHeader } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { LinkTabs } from "@/components/ui/menu";
import { monthRange, todayIn } from "@/lib/dates";
import { AwayCalendar, BalanceAdmin, BalanceCards, LeaveQueue, LeaveTable, MyRequests } from "./leave-client";

export const metadata = { title: "Leave" };

export default async function LeavePage({ searchParams }: { searchParams: Promise<{ tab?: string; month?: string; branch?: string; employee?: string }> }) {
  const sp = await searchParams;
  const ctx = await requireContext();
  const db = await getDb();
  if (!(await getSetting(db, "modules")).leave) notFound();
  const today = todayIn();
  const canView = can(ctx, "leave.view");
  const canEdit = can(ctx, "leave.edit");
  const inbox = (await approvalInbox(ctx, db)).leave;

  const tabs: { key: string; label: string; count?: number }[] = [];
  if (ctx.employee) tabs.push({ key: "mine", label: "My leave" });
  if (inbox.length || can(ctx, "leave.approve")) tabs.push({ key: "review", label: "To review", count: inbox.length });
  tabs.push({ key: "calendar", label: "Who's away" });
  if (canView) tabs.push({ key: "all", label: "All requests" });
  if (canEdit) tabs.push({ key: "balances", label: "Balances" });
  const tab = tabs.find((t) => t.key === sp.tab)?.key ?? tabs[0].key;
  const lk = await lookups(db);
  const branches = lk.branches.map((b) => ({ id: b.id, name: b.name }));

  let body: React.ReactNode = null;
  if (tab === "mine" && ctx.employee) {
    const [balances, mine, configured] = await Promise.all([getBalances(db, ctx.employee.id), listLeaveRequests(ctx, db, { mine: true, limit: 100 }), leaveAllocationsConfigured(db)]);
    body = (
      <div className="flex flex-col gap-5">
        {!configured && !balances.some((b) => !b.unlimited && b.allocated + b.carriedForward + b.adjustment > 0) && (
          <Notice tone="warn" title="Yearly leave allowances haven't been set up yet">
            Balances show 0 until HR enters the allowances. You can still apply for unpaid leave.
          </Notice>
        )}
        <BalanceCards balances={balances.filter((b) => b.eligible)} />
        <MyRequests
          today={today}
          rows={mine.map((r) => ({
            id: r.r.id,
            typeName: r.typeName,
            color: r.color,
            startDate: r.r.startDate,
            endDate: r.r.endDate,
            startSession: r.r.startSession,
            endSession: r.r.endSession,
            days: r.r.days,
            status: r.r.status,
            reason: r.r.reason,
            reviewNote: r.r.reviewNote,
            reviewerName: r.reviewerName,
          }))}
        />
      </div>
    );
  } else if (tab === "review") {
    body = (
      <Card className="overflow-hidden">
        <CardHeader title="Waiting for a decision" description="Approving updates the employee's balance and attendance straight away." />
        <LeaveQueue rows={inbox.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }))} />
      </Card>
    );
  } else if (tab === "calendar") {
    const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month ?? "") ? sp.month! : today.slice(0, 7);
    const { from, to } = monthRange(Number(month.slice(0, 4)), Number(month.slice(5, 7)));
    const branchId = sp.branch === "all" ? null : (branches.find((b) => b.id === sp.branch)?.id ?? ctx.employee?.branchId ?? null);
    const away = await whoIsAway(db, from, to, branchId);
    const holidays = branchId ? await holidayDatesForBranch(db, branchId, from, to) : new Map<string, string>();
    body = (
      <AwayCalendar
        month={month}
        today={today}
        branchId={branchId}
        branches={branches}
        holidays={[...holidays.entries()].map(([date, name]) => ({ date, name }))}
        away={away.map((a) => ({ ...a }))}
      />
    );
  } else if (tab === "all") {
    const rows = await listLeaveRequests(ctx, db, {});
    body = (
      <Card className="overflow-hidden">
        <LeaveTable
          branches={branches}
          rows={rows.map((r) => ({
            id: r.r.id,
            employeeId: r.r.employeeId,
            employeeName: r.employeeName,
            branchId: r.branchId,
            typeName: r.typeName,
            color: r.color,
            startDate: r.r.startDate,
            endDate: r.r.endDate,
            days: r.r.days,
            status: r.r.status,
            reviewerName: r.reviewerName,
          }))}
        />
      </Card>
    );
  } else if (tab === "balances") {
    const scope = (await import("@/server/auth/context")).branchFilter(ctx, "leave.edit");
    const emps = (await db.select({ id: employees.id, fullName: employees.fullName, employeeCode: employees.employeeCode, branchId: employees.branchId, status: employees.status }).from(employees)).filter(
      (e) => e.status !== "exited" && (!scope || scope.includes(e.branchId)) && (ctx.isSuperadmin || e.id !== ctx.employee?.id),
    );
    emps.sort((a, b) => a.fullName.localeCompare(b.fullName));
    const selected = emps.find((e) => e.id === sp.employee) ?? emps[0];
    const balances = selected ? await getBalances(db, selected.id) : [];
    const emp = selected ? await db.query.employees.findFirst({ where: eq(employees.id, selected.id) }) : null;
    body = <BalanceAdmin employees={emps.map((e) => ({ id: e.id, label: `${e.fullName} (${e.employeeCode})` }))} selectedId={selected?.id ?? null} joiningDate={emp?.joiningDate ?? null} balances={balances} />;
  }

  return (
    <>
      <PageHeader
        title="Leave"
        description={tab === "calendar" ? "Approved leave across the team. Reasons stay private." : undefined}
        actions={
          <>
            {can(ctx, "leave.export") && tab === "all" && (
              <Button variant="secondary" asChild>
                <a href="/api/exports/leave">
                  <Download />
                  Export
                </a>
              </Button>
            )}
            {ctx.employee && (
              <Button asChild>
                <Link href="/leave/apply">
                  <Plus />
                  Apply for leave
                </Link>
              </Button>
            )}
          </>
        }
      />
      {tabs.length > 1 && <LinkTabs tabs={tabs} />}
      {body}
    </>
  );
}
