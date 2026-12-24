"use client";
import * as React from "react";
import Link from "next/link";
import { AlertTriangle, Receipt } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, EmptyState, Stat, StatusBadge } from "@/components/ui/primitives";
import { DataTable, type Column } from "@/components/ui/data-table";
import { Distribution, TrendChart } from "@/components/charts";
import { formatDate } from "@/lib/dates";
import { formatINR } from "@/lib/money";

export type ClaimRow = {
  id: string;
  refNo: string;
  title: string;
  category: string;
  employeeName: string;
  employeeCode: string;
  branchId: string;
  branchName: string;
  amount: string;
  approvedAmount: string | null;
  transactionDate: string;
  status: string;
  flagged: boolean;
};

const STATUS_FILTER = [
  { value: "draft", label: "Drafts" },
  { value: "submitted", label: "Submitted" },
  { value: "clarification", label: "Needs clarification" },
  { value: "approved", label: "Approved" },
  { value: "rejected", label: "Rejected" },
  { value: "reimbursed", label: "Reimbursed" },
];

export function ClaimTable({ rows, mode, branches }: { rows: ClaimRow[]; mode: "mine" | "review" | "pay" | "all"; branches: { id: string; name: string }[] }) {
  const showPerson = mode !== "mine";
  const columns: Column<ClaimRow>[] = [
    {
      key: "title",
      header: "Claim",
      value: (r) => `${r.title} ${r.refNo}`,
      sortable: true,
      cell: (r) => (
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 truncate font-medium text-ink-900">
            {r.title}
            {r.flagged && mode !== "mine" && <AlertTriangle className="size-3.5 shrink-0 text-warn-600" aria-label="Possible duplicate" />}
          </p>
          <p className="tnum text-[12px] text-ink-500">
            {r.refNo}, {r.category}
          </p>
        </div>
      ),
    },
    ...(showPerson ? [{ key: "employee", header: "Employee", value: (r: ClaimRow) => r.employeeName, sortable: true, cell: (r: ClaimRow) => r.employeeName } as Column<ClaimRow>] : []),
    { key: "date", header: "Date", value: (r) => r.transactionDate, sortable: true, hideBelow: "md", cell: (r) => <span className="tnum">{formatDate(r.transactionDate)}</span> },
    {
      key: "amount",
      header: "Amount",
      align: "right",
      value: (r) => Number(r.approvedAmount ?? r.amount),
      sortable: true,
      cell: (r) => (
        <span className="tnum font-medium">
          ₹{formatINR(r.approvedAmount ?? r.amount)}
          {r.approvedAmount && r.approvedAmount !== r.amount && <span className="block text-[11.5px] font-normal text-ink-500 line-through">₹{formatINR(r.amount)}</span>}
        </span>
      ),
    },
    { key: "status", header: "Status", value: (r) => r.status, cell: (r) => <StatusBadge status={r.status} /> },
  ];
  const empty = {
    mine: { title: "No claims yet", description: "Spent money on company work? Add the bill and submit a claim." },
    review: { title: "Nothing to review", description: "Submitted claims waiting for approval show up here." },
    pay: { title: "Nothing to pay out", description: "Approved claims waiting for reimbursement show up here." },
    all: { title: "No claims yet", description: "Claims appear here once employees submit them." },
  }[mode];
  return (
    <DataTable
      rows={rows}
      columns={columns}
      rowKey={(r) => r.id}
      rowHref={(r) => `/expenses/${r.id}`}
      searchPlaceholder={showPerson ? "Search by claim, reference or person" : "Search your claims"}
      initialSort={{ key: "date", dir: mode === "review" || mode === "pay" ? "asc" : "desc" }}
      filters={[
        ...(mode === "all" || mode === "mine" ? [{ key: "status", label: "Status", options: STATUS_FILTER.filter((s) => mode === "mine" || s.value !== "draft"), match: (r: ClaimRow, v: string) => r.status === v }] : []),
        ...(showPerson && branches.length > 1 ? [{ key: "branch", label: "Office", options: branches.map((b) => ({ value: b.id, label: b.name })), match: (r: ClaimRow, v: string) => r.branchId === v }] : []),
      ]}
      empty={
        <EmptyState
          icon={<Receipt />}
          title={empty.title}
          description={empty.description}
          action={
            mode === "mine" ? (
              <Button asChild>
                <Link href="/expenses/new">New claim</Link>
              </Button>
            ) : undefined
          }
        />
      }
    />
  );
}

type Total = { n: number; total: number };

export function ExpenseOverview({
  totals,
  trend,
  byCategory,
  byBranch,
}: {
  totals: { submitted: Total; pending: Total; approved: Total; reimbursed: Total };
  trend: { month: string; claimed: number; reimbursed: number }[];
  byCategory: { name: string; value: number }[];
  byBranch: { name: string; value: number }[];
}) {
  const inr = (v: number) => `₹${formatINR(v.toFixed(2)).replace(/\.00$/, "")}`;
  return (
    <div className="flex flex-col gap-5">
      <p className="text-[13px] text-ink-500">The last 12 months, by the date each expense was incurred.</p>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Submitted" value={inr(totals.submitted.total)} sub={`${totals.submitted.n} claims`} />
        <Stat label="Waiting for approval" value={inr(totals.pending.total)} sub={`${totals.pending.n} claims`} href="/expenses?tab=review" tone={totals.pending.n ? "attention" : "default"} />
        <Stat label="Approved, not yet paid" value={inr(totals.approved.total)} sub={`${totals.approved.n} claims`} href="/expenses?tab=pay" />
        <Stat label="Reimbursed" value={inr(totals.reimbursed.total)} sub={`${totals.reimbursed.n} claims`} />
      </div>
      <Card className="p-5">
        <TrendChart
          title="Monthly spending"
          description="Claimed amounts against what has been paid back"
          data={trend}
          unit="inr"
          series={[
            { key: "claimed", label: "Claimed" },
            { key: "reimbursed", label: "Reimbursed" },
          ]}
          empty="No claims in the last 12 months"
        />
      </Card>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="overflow-hidden">
          <CardHeader title="By category" />
          <div className="px-5 pb-5">
            <Distribution items={byCategory} unit="inr" empty="No claims yet" />
          </div>
        </Card>
        <Card className="overflow-hidden">
          <CardHeader title="By office" />
          <div className="px-5 pb-5">
            <Distribution items={byBranch} unit="inr" empty="No claims yet" />
          </div>
        </Card>
      </div>
    </div>
  );
}
