"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, Notice } from "@/components/ui/primitives";
import { Field, Input, RadioCards, Select, Textarea } from "@/components/ui/form";
import { FileUpload, type Uploaded } from "@/components/ui/file-upload";
import { useAction } from "@/components/ui/use-action";
import { formatDate } from "@/lib/dates";
import { cn } from "@/lib/utils";
import * as A from "../actions";

type T = { id: string; name: string; color: string; unlimited: boolean; available: number; allowHalfDay: boolean; paid: boolean; attachmentAfterDays: number | null };
type Session = "full" | "first_half" | "second_half";
type Preview = { days: number; breakdown: { date: string; value: number; reason?: string }[] };

const n = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1).replace(/\.0$/, ""));

export function ApplyForm({ types, initialDate }: { types: T[]; initialDate: string }) {
  const router = useRouter();
  const [typeId, setTypeId] = React.useState(types[0]?.id ?? "");
  const [start, setStart] = React.useState(initialDate);
  const [end, setEnd] = React.useState(initialDate);
  const [startSession, setStartSession] = React.useState<Session>("full");
  const [endSession, setEndSession] = React.useState<Session>("full");
  const [reason, setReason] = React.useState("");
  const [files, setFiles] = React.useState<Uploaded[]>([]);
  const [preview, setPreview] = React.useState<Preview | null>(null);
  const [previewError, setPreviewError] = React.useState<string | null>(null);
  const t = types.find((x) => x.id === typeId);
  const single = start === end;
  const halfOk = t?.allowHalfDay ?? false;

  const previewAction = useAction(A.previewLeaveAction, { quiet: true, refresh: false });
  const apply = useAction(A.applyLeaveAction, { onSuccess: () => router.push("/leave"), refresh: false });

  React.useEffect(() => {
    if (!typeId || !start || !end || end < start) return;
    let live = true;
    const h = setTimeout(async () => {
      const r = await previewAction.run({ leaveTypeId: typeId, startDate: start, endDate: end, startSession: halfOk ? startSession : "full", endSession: halfOk && !single ? endSession : halfOk ? startSession : "full" });
      if (!live) return;
      if (r.ok) {
        setPreview(r.data as Preview);
        setPreviewError(null);
      } else {
        setPreview(null);
        setPreviewError(r.error ?? null);
      }
    }, 250);
    return () => {
      live = false;
      clearTimeout(h);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typeId, start, end, startSession, endSession, halfOk, single]);

  if (!types.length) {
    return <Notice tone="warn" title="No leave types are open to you yet">Ask HR to set up leave types for your office.</Notice>;
  }

  const rangeError = start && end && end < start ? "The end date is before the start date." : null;
  const days = rangeError ? 0 : (preview?.days ?? 0);
  const over = t && !t.unlimited && days > t.available;
  const needsFile = t?.attachmentAfterDays !== null && t?.attachmentAfterDays !== undefined && days > t.attachmentAfterDays;
  const skipped = rangeError ? [] : (preview?.breakdown.filter((b) => b.value === 0) ?? []);
  const shownError = rangeError ?? previewError;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    apply.run({
      leaveTypeId: typeId,
      startDate: start,
      endDate: end,
      startSession: halfOk ? startSession : "full",
      endSession: halfOk ? (single ? startSession : endSession) : "full",
      reason,
      attachmentFileId: files[0]?.id ?? null,
    });
  };

  const sessionOptions = (which: "start" | "end") =>
    single
      ? [
          { value: "full", label: "Full day" },
          { value: "first_half", label: "First half" },
          { value: "second_half", label: "Second half" },
        ]
      : which === "start"
        ? [
            { value: "full", label: "Full day" },
            { value: "second_half", label: "From the second half" },
          ]
        : [
            { value: "full", label: "Full day" },
            { value: "first_half", label: "Until the first half" },
          ];

  return (
    <form onSubmit={submit} className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
      <Card className="flex flex-col gap-5 p-5 sm:p-6">
        <Field label="Leave type" htmlFor="lt" error={apply.fieldErrors.leaveTypeId}>
          <Select id="lt" value={typeId} onChange={(e) => setTypeId(e.target.value)}>
            {types.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
                {x.unlimited ? "" : ` (${n(x.available)} left)`}
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="From" htmlFor="ls" error={apply.fieldErrors.startDate}>
            <Input
              id="ls"
              type="date"
              value={start}
              onChange={(e) => {
                const v = e.target.value;
                setStart(v);
                if (!end || end < v) setEnd(v);
              }}
            />
          </Field>
          <Field label="To" htmlFor="le" error={apply.fieldErrors.endDate}>
            <Input id="le" type="date" value={end} min={start} onChange={(e) => setEnd(e.target.value)} />
          </Field>
        </div>
        {halfOk && (
          <div className={cn("grid gap-4", !single && "sm:grid-cols-2")}>
            <Field label={single ? "How much of the day" : "First day"}>
              <RadioCards name="ss" className={single ? "sm:grid-cols-3" : undefined} value={startSession} onChange={(v) => setStartSession(v as Session)} options={sessionOptions("start")} />
            </Field>
            {!single && (
              <Field label="Last day">
                <RadioCards name="es" value={endSession} onChange={(v) => setEndSession(v as Session)} options={sessionOptions("end")} />
              </Field>
            )}
          </div>
        )}
        <Field label="Reason" htmlFor="lr" hint="Only HR and whoever approves your leave can see this." error={apply.fieldErrors.reason}>
          <Textarea id="lr" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <Field
          label={needsFile ? "Supporting document" : "Supporting document (optional)"}
          hint={t?.attachmentAfterDays !== null && t?.attachmentAfterDays !== undefined ? `Needed for ${t.name} longer than ${n(t.attachmentAfterDays)} ${t.attachmentAfterDays === 1 ? "day" : "days"}, such as a medical certificate.` : undefined}
          error={apply.fieldErrors.attachmentFileId}
        >
          <FileUpload category="attachment" value={files} onChange={setFiles} max={1} camera />
        </Field>
      </Card>

      <div className="flex flex-col gap-4 lg:sticky lg:top-20 lg:self-start">
        <Card className="p-5">
          <p className="text-[12.5px] font-medium text-ink-500">This request</p>
          <p className="tnum mt-1 text-[28px] font-semibold leading-tight text-ink-900">
            {previewAction.pending && !preview ? "…" : n(days)} <span className="text-[14px] font-normal text-ink-500">{days === 1 ? "day" : "days"}</span>
          </p>
          {t && (
            <p className="mt-1 text-[13px] text-ink-600">
              {t.unlimited ? (t.paid ? `${t.name} has no yearly limit.` : `${t.name} is unpaid and has no yearly limit.`) : `${n(t.available)} ${t.available === 1 ? "day" : "days"} of ${t.name} available.`}
            </p>
          )}
          {skipped.length > 0 && (
            <ul className="mt-3 flex flex-col gap-1 border-t border-ink-100 pt-3 text-[12.5px] text-ink-600">
              <li className="text-ink-500">Not counted:</li>
              {skipped.slice(0, 6).map((s) => (
                <li key={s.date} className="flex justify-between gap-3">
                  <span className="tnum">{formatDate(s.date, "day")}</span>
                  <span className="truncate text-right">{s.reason}</span>
                </li>
              ))}
              {skipped.length > 6 && <li>{skipped.length - 6} more</li>}
            </ul>
          )}
          {shownError && <p className="mt-3 text-[13px] text-red-700">{shownError}</p>}
          {over && <p className="mt-3 text-[13px] text-red-700">That&apos;s more than you have left. Pick fewer days or a different type.</p>}
          <Button type="submit" className="mt-4 w-full" loading={apply.pending} disabled={!!over || !!shownError || days <= 0 || (needsFile && !files.length) || !reason.trim()}>
            Send request
          </Button>
        </Card>
      </div>
    </form>
  );
}
