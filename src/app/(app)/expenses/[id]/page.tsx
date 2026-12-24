import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, FileText } from "lucide-react";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { categories, getClaim } from "@/server/services/expenses";
import { getSetting } from "@/server/services/settings";
import { Card, CardHeader, DefinitionList, Notice, PageHeader, StatusBadge } from "@/components/ui/primitives";
import { formatDate, formatDateTime, todayIn } from "@/lib/dates";
import { formatINR } from "@/lib/money";
import { ClaimForm } from "../claim-form";
import { CommentBox, ReimbursePanel, ReviewPanel } from "./claim-actions";

export const metadata = { title: "Expense claim" };

const EVENT_LABELS: Record<string, string> = {
  created: "Created",
  submitted: "Submitted",
  resubmitted: "Resubmitted",
  approved: "Approved",
  rejected: "Rejected",
  clarification_requested: "Asked for clarification",
  reimbursed: "Reimbursed",
  comment: "Comment",
};

export default async function ClaimPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const ctx = await requireContext();
  const db = await getDb();
  if (!(await getSetting(db, "modules")).expenses) notFound();
  const data = await getClaim(ctx, db, id);
  if (!data) notFound();
  const c = data.c;
  const lastClarify = [...data.events].reverse().find((e) => e.e.action === "clarification_requested")?.e.comment ?? null;

  if (data.can.edit) {
    const cats = await categories(db);
    return (
      <>
        <PageHeader title={c.status === "draft" ? "Edit draft claim" : "Update your claim"} description={c.refNo} back={{ href: "/expenses", label: "Expenses" }} />
        <ClaimForm
          id={c.id}
          status={c.status as "draft" | "clarification"}
          clarification={lastClarify}
          today={todayIn()}
          categories={cats.map((x) => ({ id: x.id, name: x.name }))}
          files={data.attachments.map((a) => ({ id: a.id, name: a.name, size: a.size, mimeType: a.mimeType }))}
          initial={{
            title: c.title,
            categoryId: c.categoryId,
            amount: c.amount,
            transactionDate: c.transactionDate,
            merchant: c.merchant ?? "",
            purpose: c.purpose ?? "",
            projectRef: c.projectRef ?? "",
            invoiceNumber: c.invoiceNumber ?? "",
            taxAmount: c.taxAmount ?? "",
            gstin: c.gstin ?? "",
          }}
        />
      </>
    );
  }

  const images = data.attachments.filter((a) => a.mimeType.startsWith("image/"));
  return (
    <>
      <PageHeader
        title={c.title}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge status={c.status} />
            <span className="tnum">{c.refNo}</span>
            {!data.own && <span>{data.employeeName}, {data.branchName}</span>}
          </span>
        }
        back={{ href: "/expenses", label: "Expenses" }}
      />
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex flex-col gap-5">
          {data.dupRef && !data.own && (
            <Notice tone="warn" title={c.duplicateReceiptOf ? "The same receipt is on another claim" : "This may be a duplicate"}>
              <span className="inline-flex gap-2">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                {c.duplicateReceiptOf ? `An identical file is attached to ${data.dupRef}.` : `${data.dupRef} has the same amount and date.`} Check both before approving.
              </span>
            </Notice>
          )}
          <Card className="p-5">
            <div className="mb-5 flex items-baseline justify-between gap-4">
              <div>
                <p className="text-[12.5px] font-medium text-ink-500">{c.approvedAmount && c.approvedAmount !== c.amount ? "Approved amount" : "Amount"}</p>
                <p className="tnum text-[28px] font-semibold leading-tight text-ink-900">₹{formatINR(c.approvedAmount ?? c.amount)}</p>
                {c.approvedAmount && c.approvedAmount !== c.amount && (
                  <p className="text-[12.5px] text-ink-500">
                    Claimed ₹{formatINR(c.amount)}. {c.adjustmentReason}
                  </p>
                )}
              </div>
            </div>
            <DefinitionList
              items={[
                { label: "Category", value: data.categoryName },
                { label: "Date of expense", value: formatDate(c.transactionDate, "long") },
                { label: "Merchant", value: c.merchant },
                { label: "Invoice number", value: c.invoiceNumber },
                { label: "GST amount", value: c.taxAmount ? `₹${formatINR(c.taxAmount)}` : null },
                { label: "Merchant GSTIN", value: c.gstin },
                { label: "Project or client", value: c.projectRef },
                { label: "Submitted", value: c.submittedAt ? formatDateTime(c.submittedAt) : null },
                ...(c.status === "reimbursed" ? [{ label: "Paid", value: `${formatDate(c.paymentDate)}, reference ${c.paymentReference}` }] : []),
              ]}
            />
            {c.purpose && (
              <div className="mt-4 border-t border-ink-100 pt-4">
                <p className="text-[12px] font-medium text-ink-500">Business purpose</p>
                <p className="mt-0.5 whitespace-pre-line text-[13.5px] text-ink-900">{c.purpose}</p>
              </div>
            )}
          </Card>
          <Card className="overflow-hidden">
            <CardHeader title="Bills and receipts" description={data.attachments.length ? undefined : "None attached"} />
            {images.length > 0 && (
              <div className="grid gap-3 px-5 pb-4 sm:grid-cols-2">
                {images.map((a) => (
                  <a key={a.id} href={`/api/files/${a.id}`} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-[12px] border border-ink-200 bg-ink-25">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`/api/files/${a.id}`} alt={a.name} className="max-h-[420px] w-full object-contain" />
                  </a>
                ))}
              </div>
            )}
            <ul className="divide-y divide-ink-100 border-t border-ink-100">
              {data.attachments.map((a) => (
                <li key={a.id}>
                  <a href={`/api/files/${a.id}`} target="_blank" rel="noreferrer" className="flex items-center gap-2.5 px-5 py-2.5 text-[13px] text-ink-800 hover:bg-ink-25 hover:text-navy-700">
                    <FileText className="size-4 text-ink-400" aria-hidden />
                    {a.name}
                  </a>
                </li>
              ))}
            </ul>
          </Card>
        </div>
        <aside className="flex flex-col gap-4">
          {(data.can.approve || data.can.reject) && <ReviewPanel id={c.id} amount={c.amount} canApprove={data.can.approve} canReject={data.can.reject} />}
          {data.can.reimburse && <ReimbursePanel id={c.id} amount={c.approvedAmount ?? c.amount} today={todayIn()} employeeName={data.employeeName} />}
          <Card className="overflow-hidden">
            <CardHeader title="History" />
            <ol className="flex flex-col gap-4 border-t border-ink-100 px-5 py-4">
              {data.events.map((e) => (
                <li key={e.e.id} className="relative pl-5 text-[13px] before:absolute before:left-0 before:top-1.5 before:size-2 before:rounded-full before:bg-ink-300">
                  <p className="text-ink-900">
                    <span className="font-medium">{EVENT_LABELS[e.e.action] ?? e.e.action}</span>
                    {e.actor ? <span className="text-ink-500"> by {e.actor}</span> : null}
                  </p>
                  {e.e.comment && <p className="mt-0.5 whitespace-pre-line text-ink-700">{e.e.comment}</p>}
                  <p className="mt-0.5 text-[12px] text-ink-500">{formatDateTime(e.e.createdAt)}</p>
                </li>
              ))}
            </ol>
            <div className="border-t border-ink-100 p-4">
              <CommentBox id={c.id} />
            </div>
          </Card>
          {data.own && c.status === "rejected" && (
            <p className="text-[12.5px] text-ink-500">
              Rejected claims can&apos;t be reopened. If something was missing, <Link href="/expenses/new" className="text-navy-700 underline">submit a new claim</Link>.
            </p>
          )}
        </aside>
      </div>
    </>
  );
}
