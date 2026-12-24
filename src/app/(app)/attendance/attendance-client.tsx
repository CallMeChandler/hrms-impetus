"use client";
import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight, Clock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Avatar, Card, CardHeader, EmptyState, StatusBadge } from "@/components/ui/primitives";
import { Dialog, DialogContent, useConfirm } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { Tooltip } from "@/components/ui/menu";
import { useAction } from "@/components/ui/use-action";
import { MONTHS, WEEKDAYS_SHORT, formatDate, formatTime, weekdayOf } from "@/lib/dates";
import { cn } from "@/lib/utils";
import * as A from "./actions";

type Cell = {
  date: string;
  status: string;
  label?: string;
  checkInAt?: string | null;
  checkOutAt?: string | null;
  workedMinutes?: number | null;
  isLate?: boolean;
  isEarlyExit?: boolean;
  source?: string;
  note?: string | null;
};

const STYLE: Record<string, { cls: string; label: string }> = {
  present: { cls: "bg-ok-50 text-ok-700 border-transparent", label: "Present" },
  wfh: { cls: "bg-navy-50 text-navy-800 border-transparent", label: "From home" },
  half_day: { cls: "bg-warn-50 text-warn-700 border-transparent", label: "Half day" },
  leave: { cls: "bg-white text-navy-700 border-navy-200", label: "Leave" },
  absent: { cls: "bg-red-50 text-red-700 border-transparent", label: "Absent" },
  holiday: { cls: "bg-white text-red-700 border-red-200", label: "Holiday" },
  weekly_off: { cls: "bg-ink-50 text-ink-400 border-transparent", label: "Weekly off" },
  upcoming: { cls: "bg-white text-ink-400 border-ink-100", label: "" },
  today: { cls: "bg-white text-ink-900 border-navy-500", label: "Today" },
};

function hm(mins: number | null | undefined) {
  if (!mins) return null;
  return `${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, "0")}m`;
}

function shiftMonth(y: number, m: number, d: number) {
  const dt = new Date(y, m - 1 + d, 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}`;
}

export function MonthCalendar({
  cells,
  year,
  month,
  today,
  canRequest,
  canEdit,
  allowWfh,
  employeeId,
}: {
  cells: Cell[];
  year: number;
  month: number;
  today: string;
  canRequest: boolean;
  canEdit: boolean;
  allowWfh: boolean;
  employeeId: string;
}) {
  const pathname = usePathname();
  const sp = useSearchParams();
  const [open, setOpen] = React.useState<Cell | null>(null);
  const href = (d: number) => {
    const q = new URLSearchParams(sp.toString());
    q.set("month", shiftMonth(year, month, d));
    return `${pathname}?${q}`;
  };
  const lead = cells.length ? weekdayOf(cells[0].date) : 0;
  const nextDisabled = shiftMonth(year, month, 1) > today.slice(0, 7);
  const clickable = (c: Cell) => c.date <= today && c.status !== "upcoming" && (canRequest || canEdit);
  const legend = ["present", "wfh", "half_day", "leave", "absent", "holiday", "weekly_off"].filter((s) => cells.some((c) => c.status === s));

  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between gap-3 px-5 pb-3 pt-4">
        <h2 className="text-[14.5px] font-semibold text-ink-900">
          {MONTHS[month - 1]} {year}
        </h2>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon-sm" asChild aria-label="Previous month">
            <Link href={href(-1)} scroll={false}>
              <ChevronLeft />
            </Link>
          </Button>
          {nextDisabled ? (
            <Button variant="ghost" size="icon-sm" disabled aria-label="Next month">
              <ChevronRight />
            </Button>
          ) : (
            <Button variant="ghost" size="icon-sm" asChild aria-label="Next month">
              <Link href={href(1)} scroll={false}>
                <ChevronRight />
              </Link>
            </Button>
          )}
        </div>
      </div>
      <div className="grid grid-cols-7 gap-1.5 px-3 pb-3 sm:px-5">
        {WEEKDAYS_SHORT.map((d) => (
          <div key={d} className="pb-1 text-center text-[11.5px] font-medium text-ink-500">
            {d}
          </div>
        ))}
        {Array.from({ length: lead }).map((_, i) => (
          <div key={`l${i}`} />
        ))}
        {cells.map((c) => {
          const st = STYLE[c.status] ?? STYLE.upcoming;
          const tip = [
            st.label,
            c.label,
            c.checkInAt ? `In ${formatTime(c.checkInAt)}` : null,
            c.checkOutAt ? `Out ${formatTime(c.checkOutAt)}` : null,
            hm(c.workedMinutes),
            c.isLate ? "Late" : null,
            c.note,
          ]
            .filter(Boolean)
            .join(", ");
          const inner = (
            <>
              <span className={cn("text-[12.5px] font-semibold", c.date === today && "text-navy-900")}>{Number(c.date.slice(8))}</span>
              <span className="hidden truncate text-[11px] leading-tight sm:block">{c.label ?? (c.checkInAt ? formatTime(c.checkInAt) : st.label)}</span>
              {c.isLate && <span className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-warn-600" aria-hidden />}
            </>
          );
          const cls = cn("relative flex h-14 flex-col items-start justify-between rounded-[10px] border p-1.5 text-left sm:h-[68px] sm:p-2", st.cls);
          return (
            <Tooltip key={c.date} content={tip || formatDate(c.date, "long")}>
              {clickable(c) ? (
                <button type="button" onClick={() => setOpen(c)} className={cn(cls, "transition-shadow hover:shadow-[0_0_0_2px_var(--color-navy-200)]")} aria-label={`${formatDate(c.date, "long")}: ${tip}`}>
                  {inner}
                </button>
              ) : (
                <div className={cls} aria-label={`${formatDate(c.date, "long")}: ${tip}`}>
                  {inner}
                </div>
              )}
            </Tooltip>
          );
        })}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1.5 border-t border-ink-100 px-5 py-3 text-[12px] text-ink-600">
        {legend.map((s) => (
          <span key={s} className="inline-flex items-center gap-1.5">
            <span className={cn("size-3 rounded-[4px] border", STYLE[s].cls)} aria-hidden />
            {STYLE[s].label}
          </span>
        ))}
        {cells.some((c) => c.isLate) && (
          <span className="inline-flex items-center gap-1.5">
            <span className="size-1.5 rounded-full bg-warn-600" aria-hidden />
            Late arrival
          </span>
        )}
        {(canRequest || canEdit) && <span className="ml-auto text-ink-500">{canEdit ? "Click a day to update it." : "Click a day to ask for a correction."}</span>}
      </div>
      {open && canRequest && <CorrectionDialog cell={open} allowWfh={allowWfh} onClose={() => setOpen(null)} />}
      {open && canEdit && <ManualDialog cell={open} employeeId={employeeId} onClose={() => setOpen(null)} />}
    </Card>
  );
}

function to24(iso: string | null | undefined) {
  if (!iso) return "";
  const d = new Date(iso);
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
  return parts;
}

function CorrectionDialog({ cell, allowWfh, onClose }: { cell: Cell; allowWfh: boolean; onClose: () => void }) {
  const [inT, setIn] = React.useState(to24(cell.checkInAt));
  const [outT, setOut] = React.useState(to24(cell.checkOutAt));
  const [status, setStatus] = React.useState<"present" | "half_day" | "absent">(cell.status === "half_day" ? "half_day" : "present");
  const [mode, setMode] = React.useState<"office" | "wfh">(cell.status === "wfh" ? "wfh" : "office");
  const [reason, setReason] = React.useState("");
  const req = useAction(A.requestCorrectionAction, { onSuccess: onClose });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={`Correct ${formatDate(cell.date, "long")}`}
        description="HR reviews the change before it's applied."
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button
              loading={req.pending}
              onClick={() => req.run({ date: cell.date, requestedCheckIn: inT, requestedCheckOut: outT, requestedStatus: status, requestedWorkMode: mode, reason })}
            >
              Send request
            </Button>
          </>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Should be" htmlFor="cr-s">
            <Select id="cr-s" value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
              <option value="present">Present</option>
              <option value="half_day">Half day</option>
              <option value="absent">Absent</option>
            </Select>
          </Field>
          {allowWfh && (
            <Field label="Where" htmlFor="cr-m">
              <Select id="cr-m" value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}>
                <option value="office">Office</option>
                <option value="wfh">From home</option>
              </Select>
            </Field>
          )}
          <Field label="Check in" htmlFor="cr-in" error={req.fieldErrors.requestedCheckIn}>
            <Input id="cr-in" type="time" value={inT} onChange={(e) => setIn(e.target.value)} />
          </Field>
          <Field label="Check out" htmlFor="cr-out" error={req.fieldErrors.requestedCheckOut}>
            <Input id="cr-out" type="time" value={outT} onChange={(e) => setOut(e.target.value)} />
          </Field>
          <Field label="Reason" htmlFor="cr-r" className="sm:col-span-2" error={req.fieldErrors.reason}>
            <Textarea id="cr-r" value={reason} onChange={(e) => setReason(e.target.value)} rows={2} placeholder="Forgot to check in, I was in from 9:45" />
          </Field>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ManualDialog({ cell, employeeId, onClose, name }: { cell: Cell; employeeId: string; onClose: () => void; name?: string }) {
  const [inT, setIn] = React.useState(to24(cell.checkInAt));
  const [outT, setOut] = React.useState(to24(cell.checkOutAt));
  const initialStatus = ["present", "half_day", "absent", "leave", "holiday"].includes(cell.status) ? cell.status : "present";
  const [status, setStatus] = React.useState(initialStatus as "present" | "half_day" | "absent" | "leave" | "holiday");
  const [mode, setMode] = React.useState<"office" | "wfh">(cell.status === "wfh" ? "wfh" : "office");
  const [note, setNote] = React.useState("");
  const save = useAction(A.manualUpdateAction, { onSuccess: onClose });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={`${name ? `${name}, ` : ""}${formatDate(cell.date, "long")}`}
        description="Your change is recorded in the audit log."
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button loading={save.pending} onClick={() => save.run({ employeeId, date: cell.date, checkIn: inT, checkOut: outT, status, workMode: mode, note })}>
              Save
            </Button>
          </>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Status" htmlFor="mu-s">
            <Select id="mu-s" value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
              <option value="present">Present</option>
              <option value="half_day">Half day</option>
              <option value="absent">Absent</option>
              <option value="leave">Leave</option>
              <option value="holiday">Holiday</option>
            </Select>
          </Field>
          <Field label="Where" htmlFor="mu-m">
            <Select id="mu-m" value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}>
              <option value="office">Office</option>
              <option value="wfh">From home</option>
            </Select>
          </Field>
          <Field label="Check in" htmlFor="mu-in" error={save.fieldErrors.checkIn}>
            <Input id="mu-in" type="time" value={inT} onChange={(e) => setIn(e.target.value)} />
          </Field>
          <Field label="Check out" htmlFor="mu-out" error={save.fieldErrors.checkOut}>
            <Input id="mu-out" type="time" value={outT} onChange={(e) => setOut(e.target.value)} />
          </Field>
          <Field label="Note" htmlFor="mu-n" className="sm:col-span-2">
            <Input id="mu-n" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" />
          </Field>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ───────── Team day board ───────── */

type BoardRow = {
  id: string;
  fullName: string;
  employeeCode: string;
  photoFileId: string | null;
  branchName: string;
  status: string;
  label: string | null;
  checkInAt: string | null;
  checkOutAt: string | null;
  isLate: boolean;
  workedMinutes: number | null;
};

export function DayBoard({ rows, date, today, branchId, branches, canEdit }: { rows: BoardRow[]; date: string; today: string; branchId: string | null; branches: { id: string; name: string }[]; canEdit: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [edit, setEdit] = React.useState<BoardRow | null>(null);
  const go = (k: string, v: string | null) => {
    const q = new URLSearchParams(sp.toString());
    if (v) q.set(k, v);
    else q.delete(k);
    router.push(`${pathname}?${q}`, { scroll: false });
  };
  const counts = {
    in: rows.filter((r) => ["present", "wfh", "half_day"].includes(r.status)).length,
    wfh: rows.filter((r) => r.status === "wfh").length,
    leave: rows.filter((r) => r.status === "leave").length,
    notYet: rows.filter((r) => r.status === "today" || r.status === "absent").length,
    late: rows.filter((r) => r.isLate).length,
  };
  const groups: { title: string; match: (r: BoardRow) => boolean }[] = [
    { title: date === today ? "Not checked in yet" : "Absent", match: (r) => r.status === "today" || r.status === "absent" },
    { title: "In", match: (r) => ["present", "wfh", "half_day"].includes(r.status) },
    { title: "Away", match: (r) => ["leave", "holiday", "weekly_off", "upcoming"].includes(r.status) },
  ];
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Input type="date" value={date} max={today} onChange={(e) => go("date", e.target.value || null)} className="h-9 w-[170px]" aria-label="Date" />
        {branches.length > 1 && (
          <Select value={branchId ?? ""} onChange={(e) => go("branch", e.target.value || null)} className="h-9 w-[160px]" aria-label="Office">
            <option value="">All offices</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        )}
        <p className="ml-auto text-[13px] text-ink-600">
          <span className="font-semibold text-ink-900">{counts.in}</span> in{counts.wfh ? ` (${counts.wfh} from home)` : ""}, <span className="font-semibold text-ink-900">{counts.leave}</span> on leave, <span className="font-semibold text-ink-900">{counts.late}</span> late
        </p>
      </div>
      {rows.length === 0 ? (
        <Card>
          <EmptyState icon={<Clock />} title="Nobody to show" description="There are no employees in this office on that date." />
        </Card>
      ) : (
        groups.map((g) => {
          const list = rows.filter(g.match);
          if (!list.length) return null;
          return (
            <Card key={g.title} className="overflow-hidden">
              <CardHeader title={`${g.title} (${list.length})`} />
              <ul className="divide-y divide-ink-100 border-t border-ink-100">
                {list.map((r) => (
                  <li key={r.id} className="flex items-center gap-3 px-5 py-2.5">
                    <Avatar name={r.fullName} photoUrl={r.photoFileId ? `/api/files/${r.photoFileId}` : null} size={32} />
                    <Link href={`/attendance?employee=${r.id}`} className="min-w-0 flex-1 hover:underline">
                      <p className="truncate text-[13.5px] font-medium text-ink-900">{r.fullName}</p>
                      <p className="text-[12px] text-ink-500">{r.branchName}</p>
                    </Link>
                    <span className="tnum hidden text-[12.5px] text-ink-600 sm:block">
                      {r.checkInAt ? formatTime(r.checkInAt) : ""}
                      {r.checkOutAt ? ` to ${formatTime(r.checkOutAt)}` : ""}
                      {r.workedMinutes ? `, ${hm(r.workedMinutes)}` : ""}
                    </span>
                    {r.isLate && <StatusBadge status="pending" label="Late" />}
                    <StatusBadge status={r.status === "today" ? "pending" : r.status} label={r.status === "today" ? "Not yet" : (r.label ?? STYLE[r.status]?.label)} />
                    {canEdit && date <= today && (
                      <Button variant="ghost" size="sm" onClick={() => setEdit(r)}>
                        Edit
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          );
        })
      )}
      {edit && <ManualDialog name={edit.fullName} cell={{ date, status: edit.status, checkInAt: edit.checkInAt, checkOutAt: edit.checkOutAt }} employeeId={edit.id} onClose={() => setEdit(null)} />}
    </div>
  );
}

/* ───────── Corrections ───────── */

type Q = { id: string; employeeName: string; date: string; requestedCheckIn: string | null; requestedCheckOut: string | null; requestedStatus: string | null; requestedWorkMode: string | null; reason: string; createdAt: string };

export function CorrectionQueue({ rows }: { rows: Q[] }) {
  const confirm = useConfirm();
  const review = useAction(A.reviewCorrectionAction);
  if (!rows.length) return <EmptyState icon={<Clock />} title="No corrections waiting" className="py-10" />;
  return (
    <ul className="divide-y divide-ink-100 border-t border-ink-100">
      {rows.map((r) => (
        <li key={r.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1">
            <p className="text-[14px] font-medium text-ink-900">
              {r.employeeName}, {formatDate(r.date, "long")}
            </p>
            <p className="mt-0.5 text-[13px] text-ink-700">
              {[
                r.requestedStatus && (r.requestedStatus === "half_day" ? "Half day" : r.requestedStatus === "absent" ? "Absent" : "Present"),
                r.requestedWorkMode === "wfh" ? "from home" : null,
                r.requestedCheckIn && `in at ${r.requestedCheckIn}`,
                r.requestedCheckOut && `out at ${r.requestedCheckOut}`,
              ]
                .filter(Boolean)
                .join(", ")}
            </p>
            <p className="mt-0.5 text-[12.5px] text-ink-500">{r.reason}</p>
          </div>
          <div className="flex shrink-0 gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={async () => {
                const c = await confirm({ title: "Decline this correction?", confirmLabel: "Decline", reason: { label: "Note for the employee", required: true } });
                if (c.ok) review.run({ id: r.id, approve: false, note: c.reason ?? null });
              }}
            >
              Decline
            </Button>
            <Button size="sm" loading={review.pending} onClick={() => review.run({ id: r.id, approve: true, note: null })}>
              Approve
            </Button>
          </div>
        </li>
      ))}
    </ul>
  );
}

export function CorrectionRequests({ rows }: { rows: { id: string; date: string; status: string; reason: string; reviewNote: string | null }[] }) {
  return (
    <Card className="overflow-hidden">
      <CardHeader title="Your correction requests" />
      <ul className="divide-y divide-ink-100 border-t border-ink-100">
        {rows.map((r) => (
          <li key={r.id} className="flex items-center gap-3 px-5 py-3 text-[13px]">
            <span className="w-28 shrink-0 text-ink-900">{formatDate(r.date)}</span>
            <span className="min-w-0 flex-1 truncate text-ink-600">{r.reviewNote ?? r.reason}</span>
            <StatusBadge status={r.status} label={r.status === "rejected" ? "Declined" : undefined} />
          </li>
        ))}
      </ul>
    </Card>
  );
}
