"use client";
import * as React from "react";
import Link from "next/link";
import { CalendarClock, Download, FileText, Plus, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, Card, EmptyState, Notice, StatusBadge } from "@/components/ui/primitives";
import { DataTable, type Column } from "@/components/ui/data-table";
import { Dialog, DialogContent, useConfirm } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/form";
import { useAction } from "@/components/ui/use-action";
import { MONTHS, MONTHS_SHORT, formatDateTime } from "@/lib/dates";
import { computeSalaryTotals, formatINR } from "@/lib/money";
import { LineEditor, type Line } from "./line-editor";
import * as A from "./actions";

/* ───────── Admin list ───────── */

type Row = {
  id: string;
  employeeName: string;
  employeeCode: string;
  periodYear: number;
  periodMonth: number;
  netPay: string;
  status: string;
  revision: number;
  branchId: string;
  stamped: boolean;
  signed: boolean;
  publisher: string | null;
};

const period = (r: { periodYear: number; periodMonth: number }) => `${MONTHS_SHORT[r.periodMonth - 1]} ${r.periodYear}`;

export function SlipTable({ rows, branches, canCreate }: { rows: Row[]; branches: { id: string; name: string }[]; canCreate: boolean }) {
  const periods = [...new Map(rows.map((r) => [`${r.periodYear}-${String(r.periodMonth).padStart(2, "0")}`, period(r)])).entries()].sort((a, b) => b[0].localeCompare(a[0]));
  const columns: Column<Row>[] = [
    {
      key: "name",
      header: "Employee",
      value: (r) => `${r.employeeName} ${r.employeeCode}`,
      sortable: true,
      cell: (r) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-ink-900">{r.employeeName}</p>
          <p className="tnum text-[12px] text-ink-500">{r.employeeCode}</p>
        </div>
      ),
    },
    { key: "period", header: "Month", value: (r) => r.periodYear * 100 + r.periodMonth, sortable: true, cell: (r) => <span className="tnum">{period(r)}</span> },
    { key: "net", header: "Net pay", align: "right", value: (r) => Number(r.netPay), sortable: true, cell: (r) => <span className="tnum font-medium">₹{formatINR(r.netPay)}</span> },
    {
      key: "status",
      header: "Status",
      value: (r) => r.status,
      cell: (r) => (
        <span className="flex items-center gap-1.5">
          <StatusBadge status={r.status} />
          {r.revision > 1 && <Badge tone="outline">Rev {r.revision}</Badge>}
        </span>
      ),
    },
    {
      key: "official",
      header: "Stamp and signature",
      hideBelow: "lg",
      cell: (r) => (r.status === "draft" ? <span className="text-ink-400">Chosen when publishing</span> : [r.stamped && "Stamped", r.signed && "Signed"].filter(Boolean).join(", ") || <span className="text-ink-400">Neither</span>),
    },
    { key: "by", header: "Published by", hideBelow: "md", value: (r) => r.publisher ?? "", cell: (r) => r.publisher ?? <span className="text-ink-400">Not yet</span> },
  ];
  return (
    <DataTable
      rows={rows}
      columns={columns}
      rowKey={(r) => r.id}
      rowHref={(r) => `/payslips/${r.id}`}
      searchPlaceholder="Search by name or employee ID"
      initialSort={{ key: "period", dir: "desc" }}
      filters={[
        { key: "period", label: "Month", options: periods.map(([k, l]) => ({ value: k, label: l })), match: (r, v) => `${r.periodYear}-${String(r.periodMonth).padStart(2, "0")}` === v },
        {
          key: "status",
          label: "Status",
          options: [
            { value: "draft", label: "Drafts" },
            { value: "published", label: "Published" },
          ],
          match: (r, v) => r.status === v,
        },
        ...(branches.length > 1 ? [{ key: "branch", label: "Office", options: branches.map((b) => ({ value: b.id, label: b.name })), match: (r: Row, v: string) => r.branchId === v }] : []),
      ]}
      empty={
        <EmptyState
          icon={<Wallet />}
          title="No salary slips yet"
          description="Create one for a single employee, or drafts for everyone at once from a template or an Excel sheet."
          action={
            canCreate ? (
              <Button asChild>
                <Link href="/payslips/new">New salary slip</Link>
              </Button>
            ) : undefined
          }
        />
      }
    />
  );
}

/* ───────── Employee's own slips ───────── */

type Mine = { id: string; periodYear: number; periodMonth: number; netPay: string; revision: number; publishedAt: string | null; refNo: string };

export function MySlips({ slips }: { slips: Mine[] }) {
  if (!slips.length)
    return (
      <Card>
        <EmptyState icon={<FileText />} title="No salary slips yet" description="When HR publishes your salary slip, it appears here and you get a notification." />
      </Card>
    );
  const byYear = new Map<number, Mine[]>();
  for (const s of slips) byYear.set(s.periodYear, [...(byYear.get(s.periodYear) ?? []), s]);
  return (
    <div className="flex flex-col gap-6">
      {[...byYear.entries()].map(([year, list]) => (
        <section key={year}>
          <h2 className="mb-2 text-[13px] font-semibold text-ink-500">{year}</h2>
          <Card className="overflow-hidden">
            <ul className="divide-y divide-ink-100">
              {list.map((s) => (
                <li key={s.id} className="flex items-center gap-4 px-5 py-3.5">
                  <div className="flex size-10 shrink-0 items-center justify-center rounded-[10px] bg-navy-50 text-navy-800">
                    <FileText className="size-[18px]" aria-hidden />
                  </div>
                  <Link href={`/payslips/${s.id}`} className="min-w-0 flex-1 hover:underline-offset-4 [&:hover_p:first-child]:underline">
                    <p className="text-[14px] font-medium text-ink-900">
                      {MONTHS[s.periodMonth - 1]} {s.periodYear}
                      {s.revision > 1 && <span className="ml-2 text-[12px] font-normal text-ink-500">Corrected version</span>}
                    </p>
                    <p className="text-[12.5px] text-ink-500">Published {formatDateTime(s.publishedAt)}</p>
                  </Link>
                  <p className="tnum hidden text-right text-[14px] font-semibold text-ink-900 sm:block">
                    ₹{formatINR(s.netPay)}
                    <span className="block text-[11.5px] font-normal text-ink-500">Net pay</span>
                  </p>
                  <Button variant="secondary" size="sm" asChild>
                    <a href={`/api/payslips/${s.id}/pdf?download=1`} aria-label={`Download ${MONTHS[s.periodMonth - 1]} ${s.periodYear}`}>
                      <Download />
                      <span className="hidden sm:inline">Download</span>
                    </a>
                  </Button>
                </li>
              ))}
            </ul>
          </Card>
        </section>
      ))}
    </div>
  );
}

/* ───────── Schedule a month's emails ───────── */

function defaultMonth() {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - 1);
  return { year: d.getFullYear(), month: d.getMonth() + 1 };
}

function localInput(d: Date) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function ScheduleEmailsButton({ smtpReady }: { smtpReady: boolean }) {
  const [open, setOpen] = React.useState(false);
  const init = defaultMonth();
  const [year, setYear] = React.useState(init.year);
  const [month, setMonth] = React.useState(init.month);
  const [at, setAt] = React.useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    d.setHours(10, 0, 0, 0);
    return localInput(d);
  });
  const run = useAction(A.scheduleMonthEmailsAction, { onSuccess: () => setOpen(false) });
  const nowYear = new Date().getFullYear();
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        <CalendarClock />
        Email a month
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          title="Email a month's salary slips"
          description="Every published slip for the month is emailed to the employee's official address at the time you choose, with the PDF attached. Slips already emailed or queued are skipped."
          footer={
            <>
              <Button variant="secondary" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button loading={run.pending} onClick={() => run.run({ year, month, at: new Date(at).toISOString() })}>
                Schedule emails
              </Button>
            </>
          }
        >
          {!smtpReady && (
            <div className="mb-4">
              <Notice tone="warn">The mailbox isn&apos;t set up on the server yet. Emails will wait in the queue and go out once it is.</Notice>
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Month" htmlFor="sm-m">
              <Select id="sm-m" value={month} onChange={(e) => setMonth(Number(e.target.value))}>
                {MONTHS.map((m, i) => (
                  <option key={m} value={i + 1}>
                    {m}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Year" htmlFor="sm-y">
              <Select id="sm-y" value={year} onChange={(e) => setYear(Number(e.target.value))}>
                {[nowYear - 1, nowYear, nowYear + 1].map((y) => (
                  <option key={y}>{y}</option>
                ))}
              </Select>
            </Field>
            <Field label="Send at" htmlFor="sm-at" className="sm:col-span-3">
              <Input id="sm-at" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} />
            </Field>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

/* ───────── Templates ───────── */

type Tpl = { id: string; name: string; earnings: Line[]; deductions: Line[] };

export function TemplatesPanel({ templates }: { templates: Tpl[] }) {
  const [edit, setEdit] = React.useState<Partial<Tpl> | null>(null);
  return (
    <div className="flex flex-col gap-4">
      <p className="max-w-2xl text-[13.5px] text-ink-600">
        A template is a list of salary components with optional standard amounts. Start a slip from one, or download it as an Excel sheet to fill in the month&apos;s numbers for everyone.
      </p>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {templates.map((t) => {
          const totals = computeSalaryTotals(t.earnings, t.deductions);
          return (
            <Card key={t.id} className="flex flex-col p-5">
              <p className="text-[14.5px] font-semibold text-ink-900">{t.name}</p>
              <p className="mt-1 text-[12.5px] text-ink-500">
                {t.earnings.filter((l) => l.label).length} earnings, {t.deductions.filter((l) => l.label).length} deductions
              </p>
              <p className="mt-3 line-clamp-2 text-[12.5px] text-ink-600">{[...t.earnings, ...t.deductions].map((l) => l.label).filter(Boolean).join(", ")}</p>
              {Number(totals.totalEarnings) > 0 && <p className="tnum mt-2 text-[12.5px] text-ink-600">Net pay with standard amounts ₹{formatINR(totals.netPay)}</p>}
              <div className="mt-4 flex gap-2 pt-1">
                <Button variant="secondary" size="sm" onClick={() => setEdit(t)}>
                  Edit
                </Button>
                <Button variant="ghost" size="sm" asChild>
                  <a href={`/api/templates/salary?template=${t.id}`}>
                    <Download />
                    Excel sheet
                  </a>
                </Button>
              </div>
            </Card>
          );
        })}
        <button
          type="button"
          onClick={() => setEdit({ name: "", earnings: [{ label: "BASIC SALARY", amount: "" }], deductions: [] })}
          className="flex min-h-[160px] flex-col items-center justify-center gap-2 rounded-[var(--radius-card)] border border-dashed border-ink-300 text-[13.5px] font-medium text-ink-600 transition-colors hover:border-navy-500 hover:text-navy-800"
        >
          <Plus className="size-5" aria-hidden />
          New template
        </button>
      </div>
      {edit && <TemplateDialog tpl={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function TemplateDialog({ tpl, onClose }: { tpl: Partial<Tpl>; onClose: () => void }) {
  const [name, setName] = React.useState(tpl.name ?? "");
  const [earnings, setEarnings] = React.useState<Line[]>(tpl.earnings ?? []);
  const [deductions, setDeductions] = React.useState<Line[]>(tpl.deductions ?? []);
  const save = useAction(A.saveSalaryTemplateAction, { onSuccess: onClose });
  const confirm = useConfirm();
  let totals = { totalEarnings: "0.00", totalDeductions: "0.00", netPay: "0.00" };
  try {
    totals = computeSalaryTotals(earnings, deductions);
  } catch {
    /* invalid amount being typed */
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        size="lg"
        title={tpl.id ? `Edit ${tpl.name}` : "New salary template"}
        footer={
          <>
            {tpl.id && (
              <Button
                variant="danger-ghost"
                className="mr-auto"
                onClick={async () => {
                  const r = await confirm({ title: `Archive ${tpl.name}?`, description: "Slips already made from it are not affected.", confirmLabel: "Archive", tone: "danger" });
                  if (r.ok) save.run({ id: tpl.id, name, earnings, deductions, archived: true });
                }}
              >
                Archive
              </Button>
            )}
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button loading={save.pending} onClick={() => save.run({ id: tpl.id ?? null, name, earnings, deductions })}>
              Save template
            </Button>
          </>
        }
      >
        <Field label="Name" htmlFor="tpl-n" error={save.fieldErrors.name}>
          <Input id="tpl-n" value={name} onChange={(e) => setName(e.target.value)} placeholder="Standard monthly salary" />
        </Field>
        <p className="mt-2 text-[12.5px] text-ink-500">Leave amounts blank to fill them in each month. A blank line prints as an empty row.</p>
        <div className="mt-5 grid gap-6 md:grid-cols-2">
          <LineEditor title="Earnings" lines={earnings} onChange={setEarnings} total={totals.totalEarnings} addLabel="Add an earning" />
          <LineEditor title="Deductions" lines={deductions} onChange={setDeductions} total={totals.totalDeductions} addLabel="Add a deduction" />
        </div>
      </DialogContent>
    </Dialog>
  );
}

