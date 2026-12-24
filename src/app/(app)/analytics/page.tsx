import { notFound } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { branchFilter, can } from "@/server/auth/context";
import { analytics } from "@/server/services/analytics";
import { lookups } from "@/server/services/employees";
import { PageHeader, Stat } from "@/components/ui/primitives";
import { ColumnChart, Distribution, TrendChart } from "@/components/charts";
import { Card, CardHeader } from "@/components/ui/primitives";
import { formatDate, isValidISODate, todayIn } from "@/lib/dates";
import { formatINR } from "@/lib/money";
import { Filters } from "./filters";

export const metadata = { title: "Analytics" };

function period(sp: { range?: string; from?: string; to?: string }, today: string) {
  const y = Number(today.slice(0, 4));
  if (sp.range === "custom" && sp.from && sp.to && isValidISODate(sp.from) && isValidISODate(sp.to) && sp.from <= sp.to) return { range: "custom", from: sp.from, to: sp.to };
  if (sp.range === "last-year") return { range: "last-year", from: `${y - 1}-01-01`, to: `${y - 1}-12-31` };
  if (sp.range === "this-year") return { range: "this-year", from: `${y}-01-01`, to: `${y}-12-31` };
  if (sp.range === "this-month") return { range: "this-month", from: `${today.slice(0, 7)}-01`, to: today };
  // Default: the last 12 full and current months.
  const start = new Date(Date.UTC(y, Number(today.slice(5, 7)) - 12, 1)).toISOString().slice(0, 10);
  return { range: "12m", from: start, to: today };
}

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<{ range?: string; from?: string; to?: string; branch?: string; department?: string }> }) {
  const sp = await searchParams;
  const ctx = await requireContext();
  if (!can(ctx, "analytics.view")) notFound();
  const db = await getDb();
  const today = todayIn();
  const p = period(sp, today);
  const lk = await lookups(db);
  const allowed = branchFilter(ctx, "analytics.view");
  const branchOpts = lk.branches.filter((b) => !allowed || allowed.includes(b.id)).map((b) => ({ id: b.id, name: b.name }));
  const branchId = branchOpts.find((b) => b.id === sp.branch)?.id ?? null;
  const departmentId = lk.departments.find((d) => d.id === sp.department)?.id ?? null;
  const a = await analytics(ctx, db, { from: p.from, to: p.to, branchId, departmentId });
  const showSalary = can(ctx, "salary.view");
  const t = a.totals;
  const days = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1)} ${n === 1 ? "day" : "days"}`;

  return (
    <>
      <PageHeader title="Analytics" description={`${formatDate(p.from, "long")} to ${formatDate(p.to < today ? p.to : today, "long")}. Figures come straight from the records.`} />
      <Filters range={p.range} from={p.from} to={p.to} branchId={branchId} departmentId={departmentId} branches={branchOpts} departments={lk.departments.map((d) => ({ id: d.id, name: d.name }))} />

      <div className={`grid grid-cols-2 gap-3 md:grid-cols-3 ${showSalary ? "xl:grid-cols-5" : "xl:grid-cols-4"}`}>
        <Stat label="Active employees" value={String(t.activeEmployees)} sub={`${t.joiners} joined, ${t.leavers} left`} />
        <Stat label="Attendance" value={t.attendanceRate === null ? "No data" : `${t.attendanceRate}%`} sub="Of expected working days" />
        <Stat label="Leave taken" value={days(t.leaveDays)} sub="Approved" />
        {showSalary && <Stat label="Salary paid" value={formatINR(t.salaryGross, { symbol: true })} sub="Gross, published slips" />}
        <Stat label="Expenses approved" value={formatINR(t.expensesApproved, { symbol: true })} sub="By transaction date" />
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-2">
        <Card className="p-5">
          <TrendChart title="Headcount" description="People employed at the end of each month" data={a.headcount} series={[{ key: "headcount", label: "Headcount" }]} unit="count" />
        </Card>
        <Card className="p-5">
          <ColumnChart
            title="Joiners and leavers"
            data={a.headcount}
            unit="count"
            series={[
              { key: "joiners", label: "Joined" },
              { key: "leavers", label: "Left" },
            ]}
            empty="Nobody joined or left in this period."
          />
        </Card>
        <Card className="p-5">
          <ColumnChart
            title="Attendance"
            description="Days recorded each month"
            data={a.attendance}
            unit="days"
            stacked
            series={[
              { key: "office", label: "In office" },
              { key: "wfh", label: "From home" },
              { key: "leave", label: "On leave" },
              { key: "absent", label: "Absent" },
            ]}
            empty="No attendance has been recorded in this period."
          />
        </Card>
        <Card className="p-5">
          <ColumnChart
            title="Leave taken"
            description="Approved days, by the month the leave starts"
            data={a.leaveByMonth}
            unit="days"
            stacked
            series={a.leaveTypeNames.map((l) => ({ key: l.name, label: l.name, color: l.color }))}
            empty="No approved leave in this period."
          />
        </Card>
        {showSalary && (
          <Card className="p-5">
            <ColumnChart
              title="Salary expenditure"
              description="Published salary slips by pay month"
              data={a.salary}
              unit="inr"
              series={[
                { key: "gross", label: "Gross" },
                { key: "net", label: "Net pay" },
              ]}
              empty="No salary slips have been published for this period."
            />
          </Card>
        )}
        <Card className="p-5">
          <ColumnChart
            title="Expenses and reimbursements"
            data={a.expenses}
            unit="inr"
            series={[
              { key: "submitted", label: "Claimed" },
              { key: "approved", label: "Approved" },
              { key: "reimbursed", label: "Paid back" },
            ]}
            empty="No expense claims in this period."
          />
        </Card>
      </div>

      <div className="mt-5 grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        <Card className="overflow-hidden">
          <CardHeader title="People by office" />
          <div className="px-5 pb-5">
            <Distribution items={a.byBranch} unit="count" empty="No employees" />
          </div>
        </Card>
        <Card className="overflow-hidden">
          <CardHeader title="People by department" />
          <div className="px-5 pb-5">
            <Distribution items={a.byDepartment} unit="count" limit={8} empty="No employees" />
          </div>
        </Card>
        <Card className="overflow-hidden">
          <CardHeader title="Leave by type" />
          <div className="px-5 pb-5">
            <Distribution items={a.leaveByType} unit="days" empty="No approved leave" />
          </div>
        </Card>
        <Card className="overflow-hidden">
          <CardHeader title="Spending by category" />
          <div className="px-5 pb-5">
            <Distribution items={a.expenseByCategory} unit="inr" limit={8} empty="No approved expenses" />
          </div>
        </Card>
        <Card className="overflow-hidden">
          <CardHeader title="Spending by office" />
          <div className="px-5 pb-5">
            <Distribution items={a.expenseByBranch} unit="inr" empty="No approved expenses" />
          </div>
        </Card>
      </div>
    </>
  );
}

