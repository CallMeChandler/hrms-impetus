import Link from "next/link";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { approvalInbox } from "@/server/services/approvals";
import { DOCUMENT_TYPES, TICKET_CATEGORIES } from "@/server/db/defaults";
import { Badge, Card, CardHeader, EmptyState, PageHeader } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { formatDate, relativeTime } from "@/lib/dates";
import { formatINR } from "@/lib/money";
import { PRIORITY_LABELS } from "@/lib/helpdesk-labels";
import { LeaveQueue } from "../leave/leave-client";
import { CorrectionQueue } from "../attendance/attendance-client";

export const metadata = { title: "Approvals" };

export default async function ApprovalsPage() {
  const ctx = await requireContext();
  const db = await getDb();
  const inbox = await approvalInbox(ctx, db);
  const toApprove = inbox.expenses.filter((e) => e.status === "submitted");
  const toPay = inbox.expenses.filter((e) => e.status === "approved");
  const sections = [
    { key: "leave", label: "Leave", n: inbox.leave.length },
    { key: "attendance", label: "Attendance corrections", n: inbox.attendance.length },
    { key: "expenses", label: "Expense claims", n: toApprove.length },
    { key: "reimburse", label: "To reimburse", n: toPay.length },
    { key: "documents", label: "Document requests", n: inbox.documents.length },
    { key: "helpdesk", label: "Helpdesk", n: inbox.helpdesk.length },
  ].filter((s) => s.n > 0);
  const total = sections.reduce((a, s) => a + s.n, 0);

  return (
    <>
      <PageHeader title="Approvals" description={total ? `${total} ${total === 1 ? "item needs" : "items need"} your decision.` : undefined} />
      {!total ? (
        <Card>
          <EmptyState icon={<CheckCircle2 />} title="You're all caught up" description="Leave, attendance corrections, expense claims, document requests and helpdesk tickets that need you will appear here." />
        </Card>
      ) : (
        <div className="flex flex-col gap-5">
          <nav aria-label="Sections" className="flex flex-wrap gap-2">
            {sections.map((s) => (
              <a key={s.key} href={`#${s.key}`} className="inline-flex items-center gap-2 rounded-full border border-ink-200 bg-white px-3 py-1.5 text-[13px] text-ink-700 transition-colors hover:border-ink-300 hover:bg-ink-50">
                {s.label}
                <span className="tnum rounded-full bg-navy-50 px-1.5 text-[12px] font-semibold text-navy-800">{s.n}</span>
              </a>
            ))}
          </nav>

          {inbox.leave.length > 0 && (
            <Card id="leave" className="scroll-mt-24 overflow-hidden">
              <CardHeader title="Leave" description="Approving updates the balance and attendance straight away." />
              <LeaveQueue rows={inbox.leave.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }))} />
            </Card>
          )}

          {inbox.attendance.length > 0 && (
            <Card id="attendance" className="scroll-mt-24 overflow-hidden">
              <CardHeader title="Attendance corrections" />
              <CorrectionQueue rows={inbox.attendance.map((c) => ({ ...c, createdAt: c.createdAt.toISOString() }))} />
            </Card>
          )}

          {toApprove.length > 0 && (
            <Card id="expenses" className="scroll-mt-24 overflow-hidden">
              <CardHeader title="Expense claims" description="Open a claim to check the receipt before deciding." />
              <ExpenseList rows={toApprove} />
            </Card>
          )}

          {toPay.length > 0 && (
            <Card id="reimburse" className="scroll-mt-24 overflow-hidden">
              <CardHeader title="To reimburse" description="Approved claims waiting for payment. Mark them paid once the money has gone out." />
              <ExpenseList rows={toPay} pay />
            </Card>
          )}

          {inbox.documents.length > 0 && (
            <Card id="documents" className="scroll-mt-24 overflow-hidden">
              <CardHeader title="Document requests" />
              <ul className="divide-y divide-ink-100 border-t border-ink-100">
                {inbox.documents.map((d) => (
                  <li key={d.id} className="flex flex-col gap-2 px-5 py-3.5 sm:flex-row sm:items-center sm:gap-4">
                    <div className="min-w-0 flex-1">
                      <p className="text-[14px] font-medium text-ink-900">
                        {d.employeeName}: {DOCUMENT_TYPES[d.type] ?? d.type}
                      </p>
                      <p className="text-[12.5px] text-ink-500">
                        {d.purpose ? `${d.purpose}. ` : ""}Asked {relativeTime(d.createdAt)}
                      </p>
                    </div>
                    <Button size="sm" asChild>
                      <Link href={`/documents/new?request=${d.id}&employee=${d.employeeId}&type=${d.type}`}>Prepare it</Link>
                    </Button>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {inbox.helpdesk.length > 0 && (
            <Card id="helpdesk" className="scroll-mt-24 overflow-hidden">
              <CardHeader title="Helpdesk" description="New tickets nobody has picked up yet." />
              <ul className="divide-y divide-ink-100 border-t border-ink-100">
                {inbox.helpdesk.map((t) => (
                  <li key={t.id}>
                    <Link href={`/helpdesk/${t.id}`} className="flex items-center gap-4 px-5 py-3.5 transition-colors hover:bg-ink-50">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[14px] font-medium text-ink-900">{t.subject}</p>
                        <p className="text-[12.5px] text-ink-500">
                          {TICKET_CATEGORIES[t.category]?.label ?? t.category}, {t.refNo}, raised {relativeTime(t.createdAt)}
                        </p>
                      </div>
                      {(t.priority === "high" || t.priority === "urgent") && <Badge tone={t.priority === "urgent" ? "red" : "warn"}>{PRIORITY_LABELS[t.priority]}</Badge>}
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      )}
    </>
  );
}

function ExpenseList({ rows, pay }: { rows: Awaited<ReturnType<typeof approvalInbox>>["expenses"]; pay?: boolean }) {
  return (
    <ul className="divide-y divide-ink-100 border-t border-ink-100">
      {rows.map((e) => (
        <li key={e.id}>
          <Link href={`/expenses/${e.id}`} className="flex items-center gap-4 px-5 py-3.5 transition-colors hover:bg-ink-50">
            <div className="min-w-0 flex-1">
              <p className="truncate text-[14px] font-medium text-ink-900">
                {e.employeeName}: {e.title}
              </p>
              <p className="text-[12.5px] text-ink-500">
                {e.categoryName}, {formatDate(e.transactionDate)}, {e.refNo}
              </p>
            </div>
            {(e.possibleDuplicateOf || e.duplicateReceiptOf) && (
              <Badge tone="warn">
                <AlertTriangle className="size-3" />
                Possible duplicate
              </Badge>
            )}
            <span className="tnum shrink-0 text-[14px] font-semibold text-ink-900">{formatINR(pay ? (e.approvedAmount ?? e.amount) : e.amount, { symbol: true })}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
