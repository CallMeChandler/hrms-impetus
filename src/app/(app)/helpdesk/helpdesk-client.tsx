"use client";
import Link from "next/link";
import { LifeBuoy, Lock } from "lucide-react";
import { Badge, EmptyState, StatusBadge } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { DataTable, type Column } from "@/components/ui/data-table";
import { relativeTime } from "@/lib/dates";
import { HANDLER_STATUS_LABELS as HANDLER_STATUS, PRIORITY_LABELS, STATUS_LABELS } from "@/lib/helpdesk-labels";

type Row = { id: string; refNo: string; subject: string | null; category: string; priority: string; status: string; confidentiality: string; raiser: string; updatedAt: string };


export function TicketTable({ rows, view, categories }: { rows: Row[]; view: string; categories: Record<string, string> }) {
  const labels = view === "mine" ? STATUS_LABELS : HANDLER_STATUS;
  const columns: Column<Row>[] = [
    {
      key: "subject",
      header: "Request",
      value: (r) => `${r.refNo} ${r.subject ?? ""}`,
      cell: (r) => (
        <span className="flex min-w-0 items-center gap-2">
          {r.confidentiality !== "general" && <Lock className="size-3.5 shrink-0 text-red-600" aria-label="Confidential" />}
          <span className="min-w-0">
            <span className="block truncate font-medium text-ink-900">{r.subject ?? "Confidential matter"}</span>
            <span className="tnum block text-[12px] text-ink-500">{r.refNo}</span>
          </span>
        </span>
      ),
    },
    ...(view !== "mine" ? [{ key: "raiser", header: "Raised by", value: (r: Row) => r.raiser, sortable: true, cell: (r: Row) => r.raiser } as Column<Row>] : []),
    { key: "category", header: "Category", hideBelow: "md", value: (r) => categories[r.category] ?? r.category, cell: (r) => categories[r.category] ?? r.category },
    {
      key: "priority",
      header: "Priority",
      hideBelow: "lg",
      value: (r) => ["low", "normal", "high", "urgent"].indexOf(r.priority),
      sortable: true,
      cell: (r) => <Badge tone={r.priority === "urgent" ? "red" : r.priority === "high" ? "warn" : "neutral"}>{PRIORITY_LABELS[r.priority]}</Badge>,
    },
    { key: "status", header: "Status", value: (r) => r.status, cell: (r) => <StatusBadge status={r.status} label={labels[r.status]} /> },
    { key: "updated", header: "Updated", align: "right", hideBelow: "sm", value: (r) => r.updatedAt, sortable: true, cell: (r) => <span className="text-ink-500">{relativeTime(r.updatedAt)}</span> },
  ];
  return (
    <DataTable
      rows={rows}
      columns={columns}
      rowKey={(r) => r.id}
      rowHref={(r) => `/helpdesk/${r.id}`}
      searchPlaceholder="Search by subject or reference"
      initialSort={{ key: "updated", dir: "desc" }}
      filters={[
        { key: "status", label: "Status", options: Object.entries(labels).map(([value, label]) => ({ value, label })), match: (r, v) => r.status === v },
        ...(view !== "confidential" ? [{ key: "category", label: "Category", options: [...new Set(rows.map((r) => r.category))].map((c) => ({ value: c, label: categories[c] ?? c })), match: (r: Row, v: string) => r.category === v }] : []),
      ]}
      empty={
        <EmptyState
          icon={<LifeBuoy />}
          title={view === "mine" ? "You haven't raised anything yet" : "Nothing in this queue"}
          description={view === "mine" ? "Questions about salary, leave or attendance go to HR. Confidential concerns go only to the people allowed to handle them." : undefined}
          action={
            view === "mine" ? (
              <Button asChild>
                <Link href="/helpdesk/new">New request</Link>
              </Button>
            ) : undefined
          }
        />
      }
    />
  );
}
