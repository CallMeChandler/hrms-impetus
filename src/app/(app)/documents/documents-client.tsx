"use client";
import * as React from "react";
import Link from "next/link";
import { Download, FileText, Inbox, MessageSquarePlus, Stamp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardHeader, EmptyState, StatusBadge } from "@/components/ui/primitives";
import { DataTable, type Column } from "@/components/ui/data-table";
import { Dialog, DialogContent, useConfirm } from "@/components/ui/dialog";
import { Field, Select, Textarea } from "@/components/ui/form";
import { useAction } from "@/components/ui/use-action";
import { formatDate, relativeTime } from "@/lib/dates";
import { cn } from "@/lib/utils";
import * as A from "./actions";

/* ───────── Issued (admin) ───────── */

type DocRow = {
  id: string;
  refNo: string;
  title: string;
  type: string;
  employeeName: string;
  employeeCode: string;
  status: string;
  revision: number;
  issueDate: string;
  stamped: boolean;
  signed: boolean;
};

export function DocTable({ rows, types, canGenerate }: { rows: DocRow[]; types: { value: string; label: string }[]; canGenerate: boolean }) {
  const columns: Column<DocRow>[] = [
    {
      key: "title",
      header: "Document",
      value: (r) => `${r.title} ${r.refNo}`,
      sortable: true,
      cell: (r) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-ink-900">{r.title}</p>
          <p className="tnum text-[12px] text-ink-500">
            {r.refNo}
            {r.revision > 1 ? `, revision ${r.revision}` : ""}
          </p>
        </div>
      ),
    },
    { key: "employee", header: "Employee", value: (r) => `${r.employeeName} ${r.employeeCode}`, sortable: true, cell: (r) => r.employeeName },
    { key: "date", header: "Dated", value: (r) => r.issueDate, sortable: true, hideBelow: "md", cell: (r) => <span className="tnum">{formatDate(r.issueDate)}</span> },
    { key: "status", header: "Status", value: (r) => r.status, cell: (r) => <StatusBadge status={r.status} /> },
    {
      key: "official",
      header: "Official marks",
      hideBelow: "lg",
      cell: (r) =>
        r.status === "draft" ? (
          <span className="text-ink-400">Chosen when issuing</span>
        ) : r.stamped || r.signed ? (
          <span className="inline-flex items-center gap-1.5">
            <Stamp className="size-3.5 text-navy-700" aria-hidden />
            {[r.stamped && "Stamp", r.signed && "Signature"].filter(Boolean).join(", ")}
          </span>
        ) : (
          <span className="text-ink-400">None</span>
        ),
    },
  ];
  return (
    <DataTable
      rows={rows}
      columns={columns}
      rowKey={(r) => r.id}
      rowHref={(r) => `/documents/${r.id}`}
      searchPlaceholder="Search by reference, title or name"
      initialSort={{ key: "date", dir: "desc" }}
      filters={[
        { key: "type", label: "Type", options: types.filter((t) => rows.some((r) => r.type === t.value)), match: (r, v) => r.type === v },
        {
          key: "status",
          label: "Status",
          options: [
            { value: "draft", label: "Drafts" },
            { value: "published", label: "Issued" },
            { value: "voided", label: "Voided" },
          ],
          match: (r, v) => r.status === v,
        },
      ]}
      empty={
        <EmptyState
          icon={<FileText />}
          title="Nothing issued yet"
          description="Offer letters, experience letters and other documents you issue appear here."
          action={
            canGenerate ? (
              <Button asChild>
                <Link href="/documents/new">Issue a document</Link>
              </Button>
            ) : undefined
          }
        />
      }
    />
  );
}

/* ───────── Request queue (HR) ───────── */

type QueueRow = {
  id: string;
  employeeId: string;
  employeeName: string;
  employeeCode: string;
  type: string;
  typeLabel: string;
  purpose: string;
  status: string;
  createdAt: string;
  issuedDocumentId: string | null;
  responseNote: string | null;
};

export function RequestQueue({ rows }: { rows: QueueRow[] }) {
  const confirm = useConfirm();
  const decline = useAction(A.declineRequestAction);
  const pending = rows.filter((r) => r.status === "pending");
  const done = rows.filter((r) => r.status !== "pending");
  return (
    <div className="flex flex-col gap-5">
      <Card className="overflow-hidden">
        <CardHeader title="Waiting for you" description={pending.length ? `${pending.length} ${pending.length === 1 ? "request" : "requests"}, oldest first` : undefined} />
        {pending.length === 0 ? (
          <EmptyState icon={<Inbox />} title="No open requests" description="When an employee asks for a letter, it shows up here." className="py-10" />
        ) : (
          <ul className="divide-y divide-ink-100 border-t border-ink-100">
            {[...pending].reverse().map((r) => (
              <li key={r.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] font-medium text-ink-900">
                    {r.typeLabel} for {r.employeeName}
                  </p>
                  <p className="mt-0.5 text-[13px] text-ink-600">{r.purpose}</p>
                  <p className="mt-1 text-[12px] text-ink-500">Asked {relativeTime(r.createdAt)}</p>
                </div>
                <div className="flex shrink-0 gap-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={async () => {
                      const c = await confirm({ title: `Decline ${r.employeeName}'s request?`, confirmLabel: "Decline", reason: { label: "Note for the employee", required: true, placeholder: "Please speak to HR about this" } });
                      if (c.ok && c.reason) decline.run({ id: r.id, note: c.reason });
                    }}
                  >
                    Decline
                  </Button>
                  <Button size="sm" asChild>
                    <Link href={`/documents/new?employee=${r.employeeId}&type=${r.type}&request=${r.id}`}>Prepare document</Link>
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {done.length > 0 && (
        <Card className="overflow-hidden">
          <CardHeader title="Handled" />
          <ul className="divide-y divide-ink-100 border-t border-ink-100">
            {done.slice(0, 30).map((r) => (
              <li key={r.id} className="flex items-center gap-3 px-5 py-3 text-[13px]">
                <span className="min-w-0 flex-1 truncate">
                  {r.typeLabel} for {r.employeeName}
                  {r.responseNote && <span className="text-ink-500">: {r.responseNote}</span>}
                </span>
                <StatusBadge status={r.status} label={r.status === "fulfilled" ? "Issued" : undefined} />
                {r.issuedDocumentId && (
                  <Link href={`/documents/${r.issuedDocumentId}`} className="text-navy-700 hover:underline">
                    Open
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

/* ───────── Templates ───────── */

type TplRow = { id: string; name: string; typeLabel: string; version: number; archived: boolean; allowStamp: boolean; allowSignature: boolean; updatedAt: string };

export function TemplateList({ rows }: { rows: TplRow[] }) {
  const [showArchived, setShowArchived] = React.useState(false);
  const list = rows.filter((r) => showArchived || !r.archived);
  return (
    <Card className="overflow-hidden">
      <ul className="divide-y divide-ink-100">
        {list.map((t) => (
          <li key={t.id}>
            <Link href={`/documents/templates/${t.id}`} className={cn("flex items-center gap-4 px-5 py-3.5 hover:bg-ink-25", t.archived && "opacity-60")}>
              <div className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-navy-50 text-navy-800">
                <FileText className="size-4" aria-hidden />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[14px] font-medium text-ink-900">
                  {t.name} {t.archived && <Badge>Archived</Badge>}
                </p>
                <p className="text-[12.5px] text-ink-500">
                  {t.typeLabel}, version {t.version}, edited {relativeTime(t.updatedAt)}
                </p>
              </div>
              <span className="hidden text-[12.5px] text-ink-500 sm:block">
                {t.allowStamp && t.allowSignature ? "Stamp and signature allowed" : t.allowStamp ? "Stamp allowed" : t.allowSignature ? "Signature allowed" : "No official marks"}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {rows.some((r) => r.archived) && (
        <button type="button" onClick={() => setShowArchived((s) => !s)} className="w-full border-t border-ink-100 py-2.5 text-[12.5px] text-ink-500 hover:text-ink-800">
          {showArchived ? "Hide archived templates" : "Show archived templates"}
        </button>
      )}
    </Card>
  );
}

/* ───────── Employee view ───────── */

type MyDoc = { id: string; title: string; refNo: string; issueDate: string; revision: number };
type MyReq = { id: string; typeLabel: string; purpose: string; status: string; createdAt: string; issuedDocumentId: string | null; responseNote: string | null };

export function MyDocuments({ docs, requests }: { docs: MyDoc[]; requests: MyReq[] }) {
  const cancel = useAction(A.cancelRequestAction);
  const open = requests.filter((r) => r.status === "pending" || r.status === "rejected");
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
      <Card className="overflow-hidden">
        <CardHeader title="Issued to you" />
        {docs.length === 0 ? (
          <EmptyState icon={<FileText />} title="No documents yet" description="Letters HR issues to you appear here, ready to download." className="py-10" />
        ) : (
          <ul className="divide-y divide-ink-100 border-t border-ink-100">
            {docs.map((d) => (
              <li key={d.id} className="flex items-center gap-4 px-5 py-3.5">
                <Link href={`/documents/${d.id}`} className="min-w-0 flex-1 [&:hover_p:first-child]:underline">
                  <p className="text-[14px] font-medium text-ink-900">{d.title}</p>
                  <p className="tnum text-[12.5px] text-ink-500">
                    {d.refNo}, dated {formatDate(d.issueDate, "long")}
                  </p>
                </Link>
                <Button variant="secondary" size="sm" asChild>
                  <a href={`/api/documents/${d.id}/pdf?download=1`} aria-label={`Download ${d.title}`}>
                    <Download />
                    <span className="hidden sm:inline">Download</span>
                  </a>
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card className="overflow-hidden">
        <CardHeader title="Your requests" />
        {open.length === 0 ? (
          <p className="px-5 pb-5 text-[13px] text-ink-500">Need an experience letter or a verification letter? Use Request a document and HR will prepare it.</p>
        ) : (
          <ul className="divide-y divide-ink-100 border-t border-ink-100">
            {open.map((r) => (
              <li key={r.id} className="px-5 py-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[13.5px] font-medium text-ink-900">{r.typeLabel}</p>
                  <StatusBadge status={r.status} label={r.status === "rejected" ? "Declined" : "Waiting for HR"} />
                </div>
                <p className="mt-0.5 text-[12.5px] text-ink-500">{r.status === "rejected" ? r.responseNote : r.purpose}</p>
                {r.status === "pending" && (
                  <Button variant="link" size="sm" className="mt-1 text-[12.5px]" onClick={() => cancel.run({ id: r.id })}>
                    Cancel request
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

export function RequestButton({ types }: { types: { value: string; label: string }[] }) {
  const [open, setOpen] = React.useState(false);
  const [type, setType] = React.useState(types[0]?.value ?? "");
  const [purpose, setPurpose] = React.useState("");
  const req = useAction(A.requestDocAction, {
    onSuccess: () => {
      setOpen(false);
      setPurpose("");
    },
  });
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        <MessageSquarePlus />
        Request a document
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          title="Request a document"
          description="HR gets your request and prepares the document. You'll be notified when it's ready."
          footer={
            <>
              <Button variant="secondary" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button loading={req.pending} onClick={() => req.run({ type, purpose })}>
                Send request
              </Button>
            </>
          }
        >
          <div className="flex flex-col gap-4">
            <Field label="Document" htmlFor="rq-t">
              <Select id="rq-t" value={type} onChange={(e) => setType(e.target.value)}>
                {types.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="What is it for?" htmlFor="rq-p" error={req.fieldErrors.purpose}>
              <Textarea id="rq-p" value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="For a visa application at the German consulate" rows={3} />
            </Field>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
