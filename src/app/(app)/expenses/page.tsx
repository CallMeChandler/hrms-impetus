import Link from "next/link";
import { notFound } from "next/navigation";
import { Download, Plus } from "lucide-react";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { can } from "@/server/auth/context";
import { expenseStats, listClaims } from "@/server/services/expenses";
import { getSetting } from "@/server/services/settings";
import { lookups } from "@/server/services/employees";
import { Card, PageHeader } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { LinkTabs } from "@/components/ui/menu";
import { MONTHS_SHORT, addDays, todayIn } from "@/lib/dates";
import { ClaimTable, ExpenseOverview, type ClaimRow } from "./expenses-client";

export const metadata = { title: "Expenses" };

type Listed = Awaited<ReturnType<typeof listClaims>>[number];
const toRow = (r: Listed): ClaimRow => ({
  id: r.c.id,
  refNo: r.c.refNo,
  title: r.c.title,
  category: r.categoryName,
  employeeName: r.employeeName,
  employeeCode: r.employeeCode,
  branchId: r.branchId,
  branchName: r.branchName,
  amount: r.c.amount,
  approvedAmount: r.c.approvedAmount,
  transactionDate: r.c.transactionDate,
  status: r.c.status,
  flagged: Boolean(r.c.possibleDuplicateOf || r.c.duplicateReceiptOf),
});

export default async function ExpensesPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const sp = await searchParams;
  const ctx = await requireContext();
  const db = await getDb();
  if (!(await getSetting(db, "modules")).expenses) notFound();
  const canView = can(ctx, "expenses.view");
  const canApprove = can(ctx, "expenses.approve");
  const canPay = can(ctx, "expenses.reimburse");

  const all = canView ? await listClaims(ctx, db, {}) : [];
  const others = all.filter((r) => r.c.employeeId !== ctx.employee?.id);
  const toReview = others.filter((r) => r.c.status === "submitted");
  const toPay = others.filter((r) => r.c.status === "approved");

  const tabs: { key: string; label: string; count?: number }[] = [];
  if (ctx.employee) tabs.push({ key: "mine", label: "My claims" });
  if (canView && canApprove) tabs.push({ key: "review", label: "To review", count: toReview.length });
  if (canView && canPay) tabs.push({ key: "pay", label: "To reimburse", count: toPay.length });
  if (canView) tabs.push({ key: "all", label: "All claims" }, { key: "overview", label: "Overview" });
  const tab = tabs.find((t) => t.key === sp.tab)?.key ?? tabs[0]?.key;
  const lk = await lookups(db);
  const branches = lk.branches.map((b) => ({ id: b.id, name: b.name }));

  return (
    <>
      <PageHeader
        title="Expenses"
        description={canView ? "Claims for money spent on company work, from receipt to reimbursement." : "Claim back money you spent on company work. Add the bill and track it until it's paid."}
        actions={
          <>
            {can(ctx, "expenses.export") && (tab === "all" || tab === "overview") && (
              <Button variant="secondary" asChild>
                <a href="/api/exports/expenses">
                  <Download />
                  Export
                </a>
              </Button>
            )}
            {ctx.employee && (
              <Button asChild>
                <Link href="/expenses/new">
                  <Plus />
                  New claim
                </Link>
              </Button>
            )}
          </>
        }
      />
      {tabs.length > 1 && <LinkTabs tabs={tabs} />}
      {tab === "mine" && (
        <Card className="overflow-hidden">
          <ClaimTable rows={(await listClaims(ctx, db, { mine: true })).map(toRow)} mode="mine" branches={branches} />
        </Card>
      )}
      {tab === "review" && (
        <Card className="overflow-hidden">
          <ClaimTable rows={toReview.map(toRow)} mode="review" branches={branches} />
        </Card>
      )}
      {tab === "pay" && (
        <Card className="overflow-hidden">
          <ClaimTable rows={toPay.map(toRow)} mode="pay" branches={branches} />
        </Card>
      )}
      {tab === "all" && (
        <Card className="overflow-hidden">
          <ClaimTable rows={all.map(toRow)} mode="all" branches={branches} />
        </Card>
      )}
      {tab === "overview" && <Overview ctx={ctx} />}
    </>
  );
}

async function Overview({ ctx }: { ctx: Awaited<ReturnType<typeof requireContext>> }) {
  const db = await getDb();
  const today = todayIn();
  const from = `${addDays(today, -365).slice(0, 7)}-01`;
  const stats = await expenseStats(ctx, db, { from, to: today });
  if (!stats) return null;
  const sumStatus = (...s: string[]) => stats.byStatus.filter((x) => s.includes(x.status)).reduce((a, x) => ({ n: a.n + x.n, total: a.total + Number(x.total) }), { n: 0, total: 0 });
  const months: { month: string; key: string }[] = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1 - i, 1);
    months.push({ key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`, month: `${MONTHS_SHORT[d.getMonth()]} ${String(d.getFullYear()).slice(2)}` });
  }
  const trend = months.map((m) => {
    const r = stats.byMonth.find((x) => x.month === m.key);
    return { month: m.month, claimed: Number(r?.total ?? 0), reimbursed: Number(r?.reimbursed ?? 0) };
  });
  return (
    <ExpenseOverview
      totals={{
        submitted: sumStatus("submitted", "clarification", "approved", "reimbursed", "rejected"),
        pending: sumStatus("submitted", "clarification"),
        approved: sumStatus("approved"),
        reimbursed: sumStatus("reimbursed"),
      }}
      trend={trend}
      byCategory={stats.byCategory.map((c) => ({ name: c.name, value: Number(c.total) }))}
      byBranch={stats.byBranch.map((b) => ({ name: b.name, value: Number(b.total) }))}
    />
  );
}
