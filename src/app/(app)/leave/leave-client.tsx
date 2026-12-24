"use client";
import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight, Plane } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Avatar, Card, CardHeader, EmptyState, StatusBadge } from "@/components/ui/primitives";
import { DataTable, type Column } from "@/components/ui/data-table";
import { Dialog, DialogContent, useConfirm } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { Tooltip } from "@/components/ui/menu";
import { useAction } from "@/components/ui/use-action";
import { MONTHS, WEEKDAYS_SHORT, daysInMonth, formatDate, isoDate, weekdayOf } from "@/lib/dates";
import { cn } from "@/lib/utils";
import * as A from "./actions";

const n = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1).replace(/\.0$/, ""));
const dayWord = (v: number | string) => (Number(v) === 1 ? "day" : "days");

function range(start: string, end: string, ss?: string, es?: string) {
  const half = (s?: string) => (s === "first_half" ? " (first half)" : s === "second_half" ? " (second half)" : "");
  if (start === end) return `${formatDate(start)}${half(ss)}`;
  return `${formatDate(start)}${ss === "second_half" ? " (second half)" : ""} to ${formatDate(end)}${es === "first_half" ? " (first half)" : ""}`;
}

/* ───────── Balances ───────── */

type Bal = { leaveTypeId: string; name: string; color: string; unlimited: boolean; allocated: number; carriedForward: number; adjustment: number; used: number; pending: number; available: number; paid: boolean; year: number };

export function BalanceCards({ balances }: { balances: Bal[] }) {
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
      {balances.map((b) => {
        const total = b.allocated + b.carriedForward + b.adjustment;
        const pct = total > 0 ? Math.min(100, ((b.used + b.pending) / total) * 100) : 0;
        return (
          <Card key={b.leaveTypeId} className="p-4">
            <p className="flex items-center gap-2 text-[12.5px] font-medium text-ink-600">
              <span className="size-2 rounded-full" style={{ background: b.color }} aria-hidden />
              {b.name}
            </p>
            <p className="tnum mt-2 text-[24px] font-semibold leading-none text-ink-900">
              {b.unlimited ? "Any" : n(b.available)}
              {!b.unlimited && <span className="ml-1 text-[12.5px] font-normal text-ink-500">{dayWord(b.available)} left</span>}
            </p>
            {!b.unlimited && total > 0 && (
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-ink-100" aria-hidden>
                <div className="h-full rounded-full" style={{ width: `${pct}%`, background: b.color }} />
              </div>
            )}
            <p className="mt-2 text-[12px] text-ink-500">
              {b.unlimited ? `${n(b.used)} taken this year` : `${n(b.used)} taken${b.pending ? `, ${n(b.pending)} waiting` : ""} of ${n(total)}`}
            </p>
          </Card>
        );
      })}
    </div>
  );
}

/* ───────── Own requests ───────── */

type Mine = { id: string; typeName: string; color: string; startDate: string; endDate: string; startSession: string; endSession: string; days: string; status: string; reason: string; reviewNote: string | null; reviewerName: string | null };

export function MyRequests({ rows, today }: { rows: Mine[]; today: string }) {
  const confirm = useConfirm();
  const cancel = useAction(A.cancelLeaveAction);
  const [reply, setReply] = React.useState<Mine | null>(null);
  if (!rows.length)
    return (
      <Card>
        <EmptyState
          icon={<Plane />}
          title="No leave requests yet"
          action={
            <Button asChild>
              <Link href="/leave/apply">Apply for leave</Link>
            </Button>
          }
        />
      </Card>
    );
  return (
    <Card className="overflow-hidden">
      <CardHeader title="Your requests" />
      <ul className="divide-y divide-ink-100 border-t border-ink-100">
        {rows.map((r) => {
          const cancellable = ["pending", "clarification"].includes(r.status) || (r.status === "approved" && r.startDate > today);
          return (
            <li key={r.id} className="flex flex-col gap-2 px-5 py-3.5 sm:flex-row sm:items-center sm:gap-4">
              <span className="hidden h-9 w-1 shrink-0 rounded-full sm:block" style={{ background: r.color }} aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="text-[14px] font-medium text-ink-900">
                  {r.typeName}, {n(Number(r.days))} {dayWord(r.days)}
                </p>
                <p className="tnum text-[12.5px] text-ink-600">{range(r.startDate, r.endDate, r.startSession, r.endSession)}</p>
                {r.reviewNote && (
                  <p className="mt-1 text-[12.5px] text-ink-500">
                    {r.reviewerName ?? "HR"}: {r.reviewNote}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2">
                <StatusBadge status={r.status} />
                {r.status === "clarification" && (
                  <Button size="sm" onClick={() => setReply(r)}>
                    Reply
                  </Button>
                )}
                {cancellable && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={async () => {
                      const c = await confirm({ title: "Cancel this leave?", description: r.status === "approved" ? "Your balance and attendance go back to how they were." : undefined, confirmLabel: "Cancel leave", cancelLabel: "Keep it", tone: "danger" });
                      if (c.ok) cancel.run({ id: r.id });
                    }}
                  >
                    Cancel
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {reply && <ReplyDialog req={reply} onClose={() => setReply(null)} />}
    </Card>
  );
}

function ReplyDialog({ req, onClose }: { req: Mine; onClose: () => void }) {
  const [text, setText] = React.useState("");
  const send = useAction(A.replyClarificationAction, { onSuccess: onClose });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title="Reply to the question"
        description={req.reviewNote ?? undefined}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button loading={send.pending} onClick={() => send.run({ id: req.id, reply: text })}>
              Send reply
            </Button>
          </>
        }
      >
        <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} aria-label="Your reply" />
      </DialogContent>
    </Dialog>
  );
}

/* ───────── Review queue ───────── */

type Q = { id: string; employeeId: string; employeeName: string; typeName: string; color: string; startDate: string; endDate: string; days: string; reason: string; createdAt: string };

export function LeaveQueue({ rows }: { rows: Q[] }) {
  const confirm = useConfirm();
  const review = useAction(A.reviewLeaveAction);
  if (!rows.length) return <EmptyState icon={<Plane />} title="Nothing to review" description="Leave requests from your team appear here." className="py-10" />;
  return (
    <ul className="divide-y divide-ink-100 border-t border-ink-100">
      {rows.map((r) => (
        <li key={r.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1">
            <p className="text-[14px] font-medium text-ink-900">
              {r.employeeName}: {r.typeName}, {n(Number(r.days))} {dayWord(r.days)}
            </p>
            <p className="tnum text-[12.5px] text-ink-600">{range(r.startDate, r.endDate)}</p>
            <p className="mt-1 whitespace-pre-line text-[12.5px] text-ink-500">{r.reason}</p>
          </div>
          <div className="flex shrink-0 gap-1.5">
            <Button
              variant="ghost"
              size="sm"
              onClick={async () => {
                const c = await confirm({ title: `Ask ${r.employeeName} a question`, confirmLabel: "Send", reason: { label: "Question", required: true } });
                if (c.ok) review.run({ id: r.id, decision: "clarify", note: c.reason ?? null });
              }}
            >
              Ask
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={async () => {
                const c = await confirm({ title: `Reject ${r.employeeName}'s leave?`, confirmLabel: "Reject", tone: "danger", reason: { label: "Reason", required: true } });
                if (c.ok) review.run({ id: r.id, decision: "reject", note: c.reason ?? null });
              }}
            >
              Reject
            </Button>
            <Button size="sm" loading={review.pending} onClick={() => review.run({ id: r.id, decision: "approve", note: null })}>
              Approve
            </Button>
          </div>
        </li>
      ))}
    </ul>
  );
}

/* ───────── All requests ───────── */

type Row = { id: string; employeeId: string; employeeName: string; branchId: string; typeName: string; color: string; startDate: string; endDate: string; days: string; status: string; reviewerName: string | null };

export function LeaveTable({ rows, branches }: { rows: Row[]; branches: { id: string; name: string }[] }) {
  const columns: Column<Row>[] = [
    { key: "name", header: "Employee", value: (r) => r.employeeName, sortable: true, cell: (r) => <span className="font-medium text-ink-900">{r.employeeName}</span> },
    {
      key: "type",
      header: "Type",
      value: (r) => r.typeName,
      cell: (r) => (
        <span className="inline-flex items-center gap-2">
          <span className="size-2 rounded-full" style={{ background: r.color }} aria-hidden />
          {r.typeName}
        </span>
      ),
    },
    { key: "dates", header: "Dates", value: (r) => r.startDate, sortable: true, cell: (r) => <span className="tnum">{range(r.startDate, r.endDate)}</span> },
    { key: "days", header: "Days", align: "right", value: (r) => Number(r.days), sortable: true, cell: (r) => <span className="tnum">{n(Number(r.days))}</span> },
    { key: "status", header: "Status", value: (r) => r.status, cell: (r) => <StatusBadge status={r.status} /> },
    { key: "by", header: "Decided by", hideBelow: "lg", value: (r) => r.reviewerName ?? "", cell: (r) => r.reviewerName ?? <span className="text-ink-400">Not yet</span> },
  ];
  const types = [...new Set(rows.map((r) => r.typeName))];
  return (
    <DataTable
      rows={rows}
      columns={columns}
      rowKey={(r) => r.id}
      searchPlaceholder="Search by name"
      initialSort={{ key: "dates", dir: "desc" }}
      filters={[
        {
          key: "status",
          label: "Status",
          options: ["pending", "clarification", "approved", "rejected", "cancelled"].map((s) => ({ value: s, label: s === "clarification" ? "Needs clarification" : s[0].toUpperCase() + s.slice(1) })),
          match: (r, v) => r.status === v,
        },
        { key: "type", label: "Type", options: types.map((t) => ({ value: t, label: t })), match: (r, v) => r.typeName === v },
        ...(branches.length > 1 ? [{ key: "branch", label: "Office", options: branches.map((b) => ({ value: b.id, label: b.name })), match: (r: Row, v: string) => r.branchId === v }] : []),
      ]}
      empty={<EmptyState icon={<Plane />} title="No leave requests yet" />}
    />
  );
}

/* ───────── Who's away ───────── */

type Away = { id: string; employeeId: string; employeeName: string; photoFileId: string | null; startDate: string; endDate: string; startSession: string; endSession: string; typeName: string; color: string };

export function AwayCalendar({ month, today, branchId, branches, holidays, away }: { month: string; today: string; branchId: string | null; branches: { id: string; name: string }[]; holidays: { date: string; name: string }[]; away: Away[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  const go = (patch: Record<string, string | null>) => {
    const q = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v) q.set(k, v);
      else q.delete(k);
    }
    router.push(`${pathname}?${q}`, { scroll: false });
  };
  const shift = (d: number) => {
    const dt = new Date(y, m - 1 + d, 1);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}`;
  };
  const days = Array.from({ length: daysInMonth(y, m) }, (_, i) => isoDate(y, m, i + 1));
  const lead = weekdayOf(days[0]);
  const hol = new Map(holidays.map((h) => [h.date, h.name]));
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 pb-3 pt-4">
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon-sm" aria-label="Previous month" onClick={() => go({ month: shift(-1) })}>
            <ChevronLeft />
          </Button>
          <h2 className="min-w-[140px] text-center text-[14.5px] font-semibold text-ink-900">
            {MONTHS[m - 1]} {y}
          </h2>
          <Button variant="ghost" size="icon-sm" aria-label="Next month" onClick={() => go({ month: shift(1) })}>
            <ChevronRight />
          </Button>
        </div>
        <Select value={branchId ?? "all"} onChange={(e) => go({ branch: e.target.value })} className="h-8 w-[150px] text-[13px]" aria-label="Office">
          <option value="all">All offices</option>
          {branches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </Select>
      </div>
      <div className="grid grid-cols-7 gap-1.5 px-3 pb-4 sm:px-5">
        {WEEKDAYS_SHORT.map((d) => (
          <div key={d} className="pb-1 text-center text-[11.5px] font-medium text-ink-500">
            {d}
          </div>
        ))}
        {Array.from({ length: lead }).map((_, i) => (
          <div key={`l${i}`} />
        ))}
        {days.map((d) => {
          const list = away.filter((a) => a.startDate <= d && a.endDate >= d);
          const h = hol.get(d);
          return (
            <div key={d} className={cn("flex min-h-[84px] flex-col gap-1 rounded-[10px] border p-1.5", d === today ? "border-navy-500" : "border-ink-100", h && "bg-red-50/50")}>
              <span className={cn("text-[12px] font-semibold", d === today ? "text-navy-900" : "text-ink-600")}>{Number(d.slice(8))}</span>
              {h && <span className="truncate text-[11px] text-red-700">{h}</span>}
              {list.slice(0, 3).map((a) => (
                <Tooltip key={a.id} content={`${a.employeeName}, ${a.typeName}, ${range(a.startDate, a.endDate, a.startSession, a.endSession)}`}>
                  <span className="flex items-center gap-1 truncate rounded-[6px] px-1 py-0.5 text-[11px] text-ink-800" style={{ background: `${a.color}14` }}>
                    <span className="size-1.5 shrink-0 rounded-full" style={{ background: a.color }} aria-hidden />
                    <span className="truncate">{a.employeeName.split(" ")[0]}</span>
                  </span>
                </Tooltip>
              ))}
              {list.length > 3 && <span className="text-[11px] text-ink-500">{list.length - 3} more</span>}
            </div>
          );
        })}
      </div>
      {away.length > 0 && (
        <div className="border-t border-ink-100 px-5 py-4">
          <h3 className="mb-2 text-[13px] font-semibold text-ink-900">Away this month</h3>
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {away.map((a) => (
              <li key={a.id} className="flex items-center gap-2.5 text-[13px]">
                <Avatar name={a.employeeName} photoUrl={a.photoFileId ? `/api/files/${a.photoFileId}` : null} size={28} />
                <span className="min-w-0">
                  <span className="block truncate font-medium text-ink-900">{a.employeeName}</span>
                  <span className="tnum block text-[12px] text-ink-500">{range(a.startDate, a.endDate, a.startSession, a.endSession)}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

/* ───────── Balance administration ───────── */

type FullBal = Bal & { code: string };

export function BalanceAdmin({ employees, selectedId, balances, joiningDate }: { employees: { id: string; label: string }[]; selectedId: string | null; balances: FullBal[]; joiningDate: string | null }) {
  const router = useRouter();
  const [edit, setEdit] = React.useState<FullBal | null>(null);
  if (!employees.length) return <Card><EmptyState icon={<Plane />} title="No employees to show" /></Card>;
  return (
    <Card className="overflow-hidden">
      <CardHeader
        title="Leave balances"
        description={joiningDate ? `Joined ${formatDate(joiningDate, "long")}. Allowances are pro-rated from the joining month.` : undefined}
        action={
          <Select value={selectedId ?? ""} onChange={(e) => router.push(`/leave?tab=balances&employee=${e.target.value}`, { scroll: false })} className="h-8 w-[240px] text-[13px]" aria-label="Employee">
            {employees.map((e) => (
              <option key={e.id} value={e.id}>
                {e.label}
              </option>
            ))}
          </Select>
        }
      />
      <div className="overflow-x-auto scrollbar-thin">
        <table className="w-full text-[13px]">
          <thead>
            <tr className="border-y border-ink-100 text-left text-[12px] text-ink-500">
              <th className="px-5 py-2 font-medium">Type</th>
              <th className="px-3 py-2 text-right font-medium">Allowance</th>
              <th className="px-3 py-2 text-right font-medium">Carried over</th>
              <th className="px-3 py-2 text-right font-medium">Adjustment</th>
              <th className="px-3 py-2 text-right font-medium">Taken</th>
              <th className="px-3 py-2 text-right font-medium">Waiting</th>
              <th className="px-3 py-2 text-right font-medium">Left</th>
              <th className="w-20" />
            </tr>
          </thead>
          <tbody>
            {balances.map((b) => (
              <tr key={b.leaveTypeId} className="border-b border-ink-100 last:border-0">
                <td className="px-5 py-2.5">
                  <span className="inline-flex items-center gap-2 font-medium text-ink-900">
                    <span className="size-2 rounded-full" style={{ background: b.color }} aria-hidden />
                    {b.name}
                  </span>
                </td>
                <td className="tnum px-3 py-2.5 text-right">{b.unlimited ? "No limit" : n(b.allocated)}</td>
                <td className="tnum px-3 py-2.5 text-right">{n(b.carriedForward)}</td>
                <td className="tnum px-3 py-2.5 text-right">{b.adjustment > 0 ? `+${n(b.adjustment)}` : n(b.adjustment)}</td>
                <td className="tnum px-3 py-2.5 text-right">{n(b.used)}</td>
                <td className="tnum px-3 py-2.5 text-right">{n(b.pending)}</td>
                <td className="tnum px-3 py-2.5 text-right font-semibold text-ink-900">{b.unlimited ? "" : n(b.available)}</td>
                <td className="px-3 py-2.5 text-right">
                  {!b.unlimited && (
                    <Button variant="ghost" size="sm" onClick={() => setEdit(b)}>
                      Adjust
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {edit && selectedId && <AdjustDialog bal={edit} employeeId={selectedId} onClose={() => setEdit(null)} />}
    </Card>
  );
}

function AdjustDialog({ bal, employeeId, onClose }: { bal: FullBal; employeeId: string; onClose: () => void }) {
  const [override, setOverride] = React.useState("");
  const [carried, setCarried] = React.useState(String(bal.carriedForward));
  const [adjust, setAdjust] = React.useState(String(bal.adjustment));
  const [reason, setReason] = React.useState("");
  const save = useAction(A.adjustBalanceAction, { onSuccess: onClose });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={`Adjust ${bal.name}`}
        description={`For the ${bal.year} leave year. The change is recorded in the audit log.`}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button loading={save.pending} onClick={() => save.run({ employeeId, leaveTypeId: bal.leaveTypeId, year: bal.year, allocatedOverride: override, carriedForward: carried, adjustment: adjust, reason })}>
              Save
            </Button>
          </>
        }
      >
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Allowance" htmlFor="ad-o" hint={`Policy gives ${n(bal.allocated)}. Leave empty to follow it.`} error={save.fieldErrors.allocatedOverride}>
            <Input id="ad-o" inputMode="decimal" value={override} onChange={(e) => setOverride(e.target.value)} placeholder={n(bal.allocated)} />
          </Field>
          <Field label="Carried over" htmlFor="ad-c" error={save.fieldErrors.carriedForward}>
            <Input id="ad-c" inputMode="decimal" value={carried} onChange={(e) => setCarried(e.target.value)} />
          </Field>
          <Field label="Adjustment" htmlFor="ad-a" hint="Use a minus sign to take days away." error={save.fieldErrors.adjustment}>
            <Input id="ad-a" inputMode="decimal" value={adjust} onChange={(e) => setAdjust(e.target.value)} />
          </Field>
          <Field label="Reason" htmlFor="ad-r" className="sm:col-span-3" error={save.fieldErrors.reason}>
            <Input id="ad-r" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Comp-off for working on 14 November" />
          </Field>
        </div>
      </DialogContent>
    </Dialog>
  );
}
