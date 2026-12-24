"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { Ban, Download, Eye, FilePenLine, Send, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, Notice } from "@/components/ui/primitives";
import { Dialog, DialogContent, useConfirm } from "@/components/ui/dialog";
import { Checkbox, Field, Input, RadioCards, Select, Textarea } from "@/components/ui/form";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu";
import { useAction } from "@/components/ui/use-action";
import { MONTHS } from "@/lib/dates";
import { computeSalaryTotals, formatINR, isValidMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { LineEditor, type Line } from "./line-editor";
import * as A from "./actions";

export type EmployeeOpt = { id: string; fullName: string; employeeCode: string; designation: string | null };
export type TemplateOpt = { id: string; name: string; earnings: Line[]; deductions: Line[] };
export type DraftState = {
  id: string | null;
  employeeId: string;
  periodYear: number;
  periodMonth: number;
  issueDate: string;
  designation: string;
  earnings: Line[];
  deductions: Line[];
  notes: string;
  revision: number;
  revisionReason: string | null;
};

function safeTotals(e: Line[], d: Line[]) {
  const ok = [...e, ...d].every((l) => l.amount.trim() === "" || isValidMoney(l.amount));
  return ok ? computeSalaryTotals(e, d) : null;
}

export function SlipEditor({
  initial,
  employees,
  templates,
  publish,
}: {
  initial: DraftState;
  employees: EmployeeOpt[];
  templates: TemplateOpt[];
  publish: React.ComponentProps<typeof PublishButton> | null;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const [s, setS] = React.useState(initial);
  const [dirty, setDirty] = React.useState(false);
  const [previewKey, setPreviewKey] = React.useState(0);
  const set = <K extends keyof DraftState>(k: K, v: DraftState[K]) => {
    setS((x) => ({ ...x, [k]: v }));
    setDirty(true);
  };
  const create = useAction(A.createSlipAction, { refresh: false, onSuccess: (d) => router.replace(`/payslips/${d.id}`) });
  const update = useAction(A.updateSlipAction, {
    onSuccess: () => {
      setDirty(false);
      setPreviewKey((k) => k + 1);
    },
  });
  const discard = useAction(A.voidSlipAction, { refresh: false, onSuccess: () => router.push("/payslips") });
  const totals = safeTotals(s.earnings, s.deductions);
  const emp = employees.find((e) => e.id === s.employeeId);
  const isRevision = s.revision > 1;
  const errors = { ...create.fieldErrors, ...update.fieldErrors };

  React.useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const payload = {
    periodYear: s.periodYear,
    periodMonth: s.periodMonth,
    earnings: s.earnings,
    deductions: s.deductions,
    issueDate: s.issueDate,
    notes: s.notes,
    designation: s.designation || null,
  };
  const save = () => (s.id ? update.run({ id: s.id, ...payload }) : create.run({ employeeId: s.employeeId, ...payload }));

  const applyTemplate = async (id: string) => {
    const t = templates.find((x) => x.id === id);
    if (!t) return;
    const hasAmounts = [...s.earnings, ...s.deductions].some((l) => l.amount.trim() !== "" && Number(l.amount) !== 0);
    if (hasAmounts) {
      const r = await confirm({ title: `Replace the lines with ${t.name}?`, description: "The amounts you've entered will be replaced by the template's.", confirmLabel: "Replace" });
      if (!r.ok) return;
    }
    setS((x) => ({ ...x, earnings: t.earnings.map((l) => ({ ...l })), deductions: t.deductions.map((l) => ({ ...l })) }));
    setDirty(true);
  };

  const years = [s.periodYear - 1, s.periodYear, s.periodYear + 1];

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="flex flex-col gap-5">
        {isRevision && (
          <Notice tone="warn" title={`Revision ${s.revision}`}>
            Publishing this replaces the earlier slip for the employee. The original is kept in the history. Reason: {s.revisionReason}
          </Notice>
        )}
        <Card className="p-5">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Employee" htmlFor="sl-emp" className="sm:col-span-2" error={errors.employeeId}>
              <Select
                id="sl-emp"
                value={s.employeeId}
                disabled={Boolean(s.id)}
                onChange={(e) => {
                  const next = employees.find((x) => x.id === e.target.value);
                  setS((x) => ({ ...x, employeeId: e.target.value, designation: next?.designation ?? "" }));
                  setDirty(true);
                }}
              >
                <option value="">Choose an employee</option>
                {employees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.fullName} ({e.employeeCode})
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Month" htmlFor="sl-m">
              <Select id="sl-m" value={s.periodMonth} disabled={isRevision} onChange={(e) => set("periodMonth", Number(e.target.value))}>
                {MONTHS.map((m, i) => (
                  <option key={m} value={i + 1}>
                    {m}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Year" htmlFor="sl-y">
              <Select id="sl-y" value={s.periodYear} disabled={isRevision} onChange={(e) => set("periodYear", Number(e.target.value))}>
                {years.map((y) => (
                  <option key={y}>{y}</option>
                ))}
              </Select>
            </Field>
            <Field label="Designation on the slip" htmlFor="sl-d" className="sm:col-span-2" hint={emp?.designation && s.designation !== emp.designation ? `Profile says ${emp.designation}` : undefined}>
              <Input id="sl-d" value={s.designation} onChange={(e) => set("designation", e.target.value)} placeholder="From the employee's profile" />
            </Field>
            <Field label="Dated" htmlFor="sl-i" error={errors.issueDate}>
              <Input id="sl-i" type="date" value={s.issueDate} onChange={(e) => set("issueDate", e.target.value)} />
            </Field>
            {templates.length > 0 && (
              <Field label="Fill from a template" htmlFor="sl-t">
                <Select
                  id="sl-t"
                  value=""
                  onChange={(e) => {
                    applyTemplate(e.target.value);
                    e.target.value = "";
                  }}
                >
                  <option value="">Choose</option>
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
          </div>
        </Card>
        <Card className="grid gap-8 p-5 2xl:grid-cols-2">
          <LineEditor title="Earnings" lines={s.earnings} onChange={(l) => set("earnings", l)} total={totals?.totalEarnings ?? "0"} addLabel="Add an earning" />
          <LineEditor title="Deductions" lines={s.deductions} onChange={(l) => set("deductions", l)} total={totals?.totalDeductions ?? "0"} addLabel="Add a deduction" />
        </Card>
        <Card className="p-5">
          <Field label="Internal note" htmlFor="sl-n" hint="Only HR sees this. It isn't printed.">
            <Textarea id="sl-n" value={s.notes} onChange={(e) => set("notes", e.target.value)} rows={2} className="min-h-[60px]" />
          </Field>
        </Card>
      </div>

      <aside className="flex flex-col gap-4 lg:sticky lg:top-[88px]">
        <Card className="p-5">
          <p className="text-[12.5px] font-medium text-ink-500">{emp ? `${emp.fullName}, ${MONTHS[s.periodMonth - 1]} ${s.periodYear}` : "Net pay"}</p>
          <p className={cn("tnum mt-1 text-[30px] font-semibold leading-tight", totals && totals.netPay.startsWith("-") ? "text-red-600" : "text-ink-900")}>
            {totals ? `₹${formatINR(totals.netPay)}` : "Check amounts"}
          </p>
          <dl className="mt-4 flex flex-col gap-2 border-t border-ink-100 pt-4 text-[13px]">
            <div className="flex justify-between">
              <dt className="text-ink-500">Total earnings</dt>
              <dd className="tnum text-ink-900">₹{formatINR(totals?.totalEarnings ?? "0")}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-ink-500">Total deductions</dt>
              <dd className="tnum text-ink-900">₹{formatINR(totals?.totalDeductions ?? "0")}</dd>
            </div>
          </dl>
          {totals?.netPay.startsWith("-") && <p className="mt-3 text-[12.5px] text-red-600">Deductions are larger than earnings.</p>}
          <div className="mt-5 flex flex-col gap-2">
            <Button onClick={save} loading={create.pending || update.pending} disabled={!s.employeeId || !totals} variant={s.id && !dirty ? "secondary" : "primary"}>
              {s.id ? (dirty ? "Save changes" : "Saved") : "Save draft"}
            </Button>
            {s.id && (
              <PreviewButton id={s.id} key={previewKey} disabled={dirty} />
            )}
            {s.id && publish && <PublishButton {...publish} disabled={dirty} />}
          </div>
          {s.id && dirty && <p className="mt-3 text-[12px] text-ink-500">Save your changes to preview or publish.</p>}
          {!s.id && <p className="mt-3 text-[12px] text-ink-500">Drafts are only visible to HR. You can preview and publish after saving.</p>}
        </Card>
        {s.id && (
          <Button
            variant="ghost"
            className="self-start text-ink-500"
            loading={discard.pending}
            onClick={async () => {
              const r = await confirm({ title: "Discard this draft?", description: "It stays in the audit log but disappears from the list.", confirmLabel: "Discard", tone: "danger", reason: { label: "Why?", required: true, placeholder: "Created by mistake" } });
              if (r.ok && r.reason) discard.run({ id: s.id!, reason: r.reason });
            }}
          >
            Discard draft
          </Button>
        )}
      </aside>
    </div>
  );
}

function PreviewButton({ id, disabled }: { id: string; disabled?: boolean }) {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)} disabled={disabled}>
        <Eye />
        Preview
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent size="lg" title="Preview" description="Marked as a draft. Dashed boxes show where the stamp and signature go if you add them when publishing." className="h-[calc(100dvh-32px)]">
          <iframe title="Salary slip preview" src={`/api/payslips/${id}/preview?stamp=1&signature=1#toolbar=0&view=FitH`} className="h-full min-h-[480px] w-full rounded-[10px] border border-ink-200" />
        </DialogContent>
      </Dialog>
    </>
  );
}

/* ───────── Publish ───────── */

export function PublishButton({
  id,
  employeeName,
  canStamp,
  canSign,
  stampAvailable,
  signatureAvailable,
  smtpReady,
  emailDefault,
  disabled,
}: {
  id: string;
  employeeName: string;
  canStamp: boolean;
  canSign: boolean;
  stampAvailable: boolean;
  signatureAvailable: boolean;
  smtpReady: boolean;
  emailDefault: boolean;
  disabled?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [stamp, setStamp] = React.useState(canStamp && stampAvailable);
  const [sign, setSign] = React.useState(canSign && signatureAvailable);
  const [confirmed, setConfirmed] = React.useState(false);
  const [email, setEmail] = React.useState<"none" | "now" | "scheduled">(emailDefault ? "now" : "none");
  const [at, setAt] = React.useState("");
  const publish = useAction(A.publishSlipAction, {
    onSuccess: () => {
      setOpen(false);
      router.refresh();
    },
  });
  const official = stamp || sign;
  const blocked = (official && !confirmed) || (email === "scheduled" && !at);

  return (
    <>
      <Button onClick={() => setOpen(true)} disabled={disabled}>
        <Send />
        Publish
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          title={`Publish to ${employeeName}`}
          description="They'll get a notification and can download the PDF. Published slips can't be edited, only corrected with a revision."
          footer={
            <>
              <Button variant="secondary" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button
                loading={publish.pending}
                disabled={blocked}
                onClick={() =>
                  publish.run({ id, applyStamp: stamp, applySignature: sign, confirmOfficial: confirmed, email, emailAt: email === "scheduled" && at ? new Date(at).toISOString() : null })
                }
              >
                {official ? "Publish official slip" : "Publish"}
              </Button>
            </>
          }
        >
          <fieldset>
            <legend className="mb-2 text-[13px] font-medium text-ink-800">Stamp and signature</legend>
            {!canStamp && !canSign ? (
              <p className="text-[13px] text-ink-500">You don&apos;t have permission to add the company stamp or signature. A Superadmin can grant it.</p>
            ) : (
              <div className="flex flex-col gap-2.5">
                {canStamp && (
                  <Checkbox
                    label={stampAvailable ? "Add the company stamp" : "Company stamp (none active, upload one in Settings)"}
                    checked={stamp}
                    disabled={!stampAvailable}
                    onChange={(e) => {
                      setStamp(e.target.checked);
                      setConfirmed(false);
                    }}
                  />
                )}
                {canSign && (
                  <Checkbox
                    label={signatureAvailable ? "Add the authorised signature" : "Authorised signature (none active)"}
                    checked={sign}
                    disabled={!signatureAvailable}
                    onChange={(e) => {
                      setSign(e.target.checked);
                      setConfirmed(false);
                    }}
                  />
                )}
              </div>
            )}
          </fieldset>
          {official && (
            <div className="mt-4 rounded-[12px] border border-navy-100 bg-navy-50 p-3.5">
              <Checkbox
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
                label={
                  <span className="text-[13px] text-navy-900">
                    <ShieldCheck className="mr-1 inline size-4 align-[-3px]" aria-hidden />
                    I confirm the amounts are correct and I&apos;m authorised to issue this as an official {stamp && sign ? "stamped and signed" : stamp ? "stamped" : "signed"} document. This is recorded with my name.
                  </span>
                }
              />
            </div>
          )}
          <fieldset className="mt-5">
            <legend className="mb-2 text-[13px] font-medium text-ink-800">Email the PDF</legend>
            <RadioCards
              name="email"
              value={email}
              onChange={setEmail}
              className="sm:grid-cols-3"
              options={[
                { value: "none", label: "Don't email" },
                { value: "now", label: "Email now" },
                { value: "scheduled", label: "On a date" },
              ]}
            />
            {email === "scheduled" && (
              <Field label="Send at" htmlFor="pub-at" className="mt-3">
                <Input id="pub-at" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} />
              </Field>
            )}
            {email !== "none" && !smtpReady && <p className="mt-2 text-[12.5px] text-warn-700">The mailbox isn&apos;t set up yet. The email waits in the queue until it is.</p>}
          </fieldset>
        </DialogContent>
      </Dialog>
    </>
  );
}

/* ───────── Published slip actions ───────── */

export function PublishedActions({ id, status, canRevise, canVoid, label }: { id: string; status: string; canRevise: boolean; canVoid: boolean; label: string }) {
  const router = useRouter();
  const confirm = useConfirm();
  const revise = useAction(A.reviseSlipAction, { refresh: false, onSuccess: (d) => router.push(`/payslips/${d.id}`) });
  const voidIt = useAction(A.voidSlipAction);
  return (
    <div className="flex flex-wrap gap-2">
      {status !== "voided" && (
        <Button variant="secondary" asChild>
          <a href={`/api/payslips/${id}/pdf?download=1`}>
            <Download />
            Download
          </a>
        </Button>
      )}
      {status === "published" && (canRevise || canVoid) && (
        <Menu>
          <MenuTrigger asChild>
            <Button variant="secondary">Correct</Button>
          </MenuTrigger>
          <MenuContent>
            {canRevise && (
              <MenuItem
                onSelect={async () => {
                  const r = await confirm({
                    title: "Correct this slip?",
                    description: "This starts a revision with the same numbers for you to fix. The employee keeps seeing the current slip until you publish the revision.",
                    confirmLabel: "Start revision",
                    reason: { label: "What needs correcting?", required: true, placeholder: "Arrears were missed" },
                  });
                  if (r.ok && r.reason) revise.run({ id, reason: r.reason });
                }}
              >
                <FilePenLine />
                Start a revision
              </MenuItem>
            )}
            {canVoid && (
              <MenuItem
                tone="danger"
                onSelect={async () => {
                  const r = await confirm({
                    title: `Void ${label}?`,
                    description: "The employee can no longer see or download it, and any unsent email is cancelled. It stays in the audit log.",
                    confirmLabel: "Void slip",
                    tone: "danger",
                    reason: { label: "Reason", required: true },
                  });
                  if (r.ok && r.reason) voidIt.run({ id, reason: r.reason });
                }}
              >
                <Ban />
                Void
              </MenuItem>
            )}
          </MenuContent>
        </Menu>
      )}
    </div>
  );
}
