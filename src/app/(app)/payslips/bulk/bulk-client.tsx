"use client";
import * as React from "react";
import Link from "next/link";
import { CheckCircle2, Download, FileSpreadsheet, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, Notice } from "@/components/ui/primitives";
import { Checkbox, Field, Input, RadioCards, Select } from "@/components/ui/form";
import { FileUpload, type Uploaded } from "@/components/ui/file-upload";
import { useAction } from "@/components/ui/use-action";
import { MONTHS } from "@/lib/dates";
import { formatINR } from "@/lib/money";
import { cn } from "@/lib/utils";
import * as A from "../actions";

type Defaults = { year: number; month: number; issueDate: string };

function PeriodFields({ year, month, issueDate, onChange }: Defaults & { onChange: (p: Partial<Defaults>) => void }) {
  const years = [year - 1, year, year + 1];
  return (
    <div className="grid grid-cols-2 gap-4">
      <Field label="Month" htmlFor="b-m">
        <Select id="b-m" value={month} onChange={(e) => onChange({ month: Number(e.target.value) })}>
          {MONTHS.map((m, i) => (
            <option key={m} value={i + 1}>
              {m}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Year" htmlFor="b-y">
        <Select id="b-y" value={year} onChange={(e) => onChange({ year: Number(e.target.value) })}>
          {years.map((y) => (
            <option key={y}>{y}</option>
          ))}
        </Select>
      </Field>
      <Field label="Dated" htmlFor="b-i" className="col-span-2">
        <Input id="b-i" type="date" value={issueDate} onChange={(e) => onChange({ issueDate: e.target.value })} />
      </Field>
    </div>
  );
}

type Result = { employeeId: string; name: string; ok: boolean; message: string; slipId?: string };

export function BulkCreate({
  employees,
  branches,
  templates,
  defaults,
}: {
  employees: { id: string; fullName: string; employeeCode: string; branchId: string; designation: string | null }[];
  branches: { id: string; name: string }[];
  templates: { id: string; name: string }[];
  defaults: Defaults;
}) {
  const [p, setP] = React.useState(defaults);
  const [source, setSource] = React.useState<"previous" | "template">("previous");
  const [templateId, setTemplateId] = React.useState(templates[0]?.id ?? "");
  const [branch, setBranch] = React.useState("");
  const [picked, setPicked] = React.useState<Set<string>>(new Set());
  const [results, setResults] = React.useState<Result[] | null>(null);
  const run = useAction(A.bulkCreateAction, { onSuccess: (r) => setResults(r) });
  const visible = employees.filter((e) => !branch || e.branchId === branch);
  const allOn = visible.length > 0 && visible.every((e) => picked.has(e.id));
  const toggle = (id: string) =>
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  if (results) return <Results results={results} onReset={() => setResults(null)} />;

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
      <Card className="overflow-hidden">
        <CardHeader
          title="Employees"
          description={`${picked.size} chosen`}
          action={
            branches.length > 1 ? (
              <Select value={branch} onChange={(e) => setBranch(e.target.value)} aria-label="Office" className="h-8 w-40 text-[13px]">
                <option value="">All offices</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            ) : undefined
          }
        />
        <div className="border-t border-ink-100 px-5 py-2.5">
          <Checkbox
            label={<span className="font-medium">Everyone shown ({visible.length})</span>}
            checked={allOn}
            onChange={(e) =>
              setPicked((s) => {
                const n = new Set(s);
                visible.forEach((v) => (e.target.checked ? n.add(v.id) : n.delete(v.id)));
                return n;
              })
            }
          />
        </div>
        <ul className="max-h-[60vh] divide-y divide-ink-100 overflow-y-auto border-t border-ink-100 scrollbar-thin">
          {visible.map((e) => (
            <li key={e.id} className="px-5 py-2.5">
              <Checkbox
                checked={picked.has(e.id)}
                onChange={() => toggle(e.id)}
                label={
                  <span>
                    {e.fullName} <span className="tnum text-[12px] text-ink-500">{e.employeeCode}</span>
                    {e.designation && <span className="block text-[12px] text-ink-500">{e.designation}</span>}
                  </span>
                }
              />
            </li>
          ))}
        </ul>
      </Card>
      <Card className="flex flex-col gap-5 p-5 lg:sticky lg:top-[88px]">
        <PeriodFields {...p} onChange={(x) => setP((s) => ({ ...s, ...x }))} />
        <fieldset>
          <legend className="mb-2 text-[13px] font-medium text-ink-800">Starting amounts</legend>
          <RadioCards
            name="source"
            value={source}
            onChange={setSource}
            options={[
              { value: "previous", label: "Copy each person's last published slip", description: "Best when salaries rarely change. People without an earlier slip are skipped." },
              { value: "template", label: "Use a template", description: "Same components for everyone. Fill in amounts in each draft.", disabled: !templates.length },
            ]}
          />
          {source === "template" && (
            <Select value={templateId} onChange={(e) => setTemplateId(e.target.value)} className="mt-3" aria-label="Template">
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Select>
          )}
        </fieldset>
        <Button
          loading={run.pending}
          disabled={!picked.size}
          onClick={() => run.run({ employeeIds: [...picked], periodYear: p.year, periodMonth: p.month, source, templateId: source === "template" ? templateId : null, issueDate: p.issueDate })}
        >
          Create {picked.size || ""} {picked.size === 1 ? "draft" : "drafts"}
        </Button>
      </Card>
    </div>
  );
}

function Results({ results, onReset }: { results: Result[]; onReset: () => void }) {
  const ok = results.filter((r) => r.ok).length;
  return (
    <Card className="overflow-hidden">
      <CardHeader
        title={`${ok} of ${results.length} drafts created`}
        description="Open each draft to check the amounts, then publish it."
        action={
          <>
            <Button variant="secondary" size="sm" onClick={onReset}>
              Create more
            </Button>
            <Button size="sm" asChild>
              <Link href="/payslips">Go to salary slips</Link>
            </Button>
          </>
        }
      />
      <ul className="divide-y divide-ink-100 border-t border-ink-100">
        {results.map((r) => (
          <li key={r.employeeId} className="flex items-center gap-3 px-5 py-2.5 text-[13px]">
            {r.ok ? <CheckCircle2 className="size-4 text-ok-600" aria-label="Created" /> : <XCircle className="size-4 text-red-600" aria-label="Skipped" />}
            <span className="font-medium text-ink-900">{r.name}</span>
            <span className={cn("flex-1", r.ok ? "text-ink-500" : "text-red-700")}>{r.message}</span>
            {r.slipId && (
              <Link href={`/payslips/${r.slipId}`} className="text-navy-700 hover:underline">
                Open
              </Link>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

type PreviewRow = {
  row: number;
  employeeCode: string;
  employeeName: string | null;
  totals: { totalEarnings: string; totalDeductions: string; netPay: string } | null;
  errors: string[];
};

export function SalaryImport({ templates, defaults }: { templates: { id: string; name: string }[]; defaults: Defaults }) {
  const [p, setP] = React.useState(defaults);
  const [templateId, setTemplateId] = React.useState(templates[0]?.id ?? "");
  const [files, setFiles] = React.useState<Uploaded[]>([]);
  const [preview, setPreview] = React.useState<PreviewRow[] | null>(null);
  const [done, setDone] = React.useState<{ code: string; ok: boolean; slipId?: string; error?: string }[] | null>(null);
  const prev = useAction(A.previewSalaryImportAction, { refresh: false, onSuccess: (r) => setPreview(r) });
  const commit = useAction(A.commitSalaryImportAction, { onSuccess: (r) => setDone(r) });
  const fileId = files[0]?.id;
  const good = preview?.filter((r) => !r.errors.length) ?? [];

  const inputsKey = `${fileId}|${templateId}|${p.year}|${p.month}`;
  const [prevKey, setPrevKey] = React.useState(inputsKey);
  if (prevKey !== inputsKey) {
    setPrevKey(inputsKey);
    setPreview(null);
  }

  if (!templates.length)
    return (
      <Notice tone="warn" title="Create a salary template first">
        The Excel sheet&apos;s columns come from a template. Add one in Salary slips, Templates.
      </Notice>
    );

  if (done)
    return (
      <Results
        results={done.map((d) => ({ employeeId: d.code, name: d.code, ok: d.ok, message: d.ok ? "Draft created" : (d.error ?? "Skipped"), slipId: d.slipId }))}
        onReset={() => {
          setDone(null);
          setPreview(null);
          setFiles([]);
        }}
      />
    );

  return (
    <div className="flex flex-col gap-5">
      <Card className="p-5">
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="flex flex-col gap-4">
            <Field label="Template" htmlFor="imp-t" hint="Its components become the sheet's columns.">
              <Select id="imp-t" value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </Select>
            </Field>
            <div>
              <Button variant="secondary" asChild>
                <a href={`/api/templates/salary?template=${templateId}`}>
                  <Download />
                  Download the sheet
                </a>
              </Button>
              <p className="mt-2 text-[12.5px] text-ink-500">It lists your current employees. Fill in the amounts and upload it here.</p>
            </div>
            <PeriodFields {...p} onChange={(x) => setP((s) => ({ ...s, ...x }))} />
          </div>
          <div className="flex flex-col gap-3">
            <FileUpload category="import" value={files} onChange={setFiles} accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hint="The filled-in .xlsx sheet" />
            <Button className="self-start" disabled={!fileId} loading={prev.pending} onClick={() => fileId && prev.run({ fileId, templateId, periodYear: p.year, periodMonth: p.month })}>
              <FileSpreadsheet />
              Check the sheet
            </Button>
          </div>
        </div>
      </Card>
      {preview && (
        <Card className="overflow-hidden">
          <CardHeader
            title={`${good.length} of ${preview.length} rows ready`}
            description={preview.length - good.length ? "Rows with problems are skipped. Fix them in the sheet and upload again if needed." : `Drafts for ${MONTHS[p.month - 1]} ${p.year}.`}
            action={
              <Button disabled={!good.length} loading={commit.pending} onClick={() => fileId && commit.run({ fileId, templateId, periodYear: p.year, periodMonth: p.month, issueDate: p.issueDate })}>
                Create {good.length} {good.length === 1 ? "draft" : "drafts"}
              </Button>
            }
          />
          <div className="overflow-x-auto scrollbar-thin">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="border-y border-ink-100 text-left text-[12px] text-ink-500">
                  <th className="px-5 py-2 font-medium">Row</th>
                  <th className="px-3 py-2 font-medium">Employee</th>
                  <th className="px-3 py-2 text-right font-medium">Earnings</th>
                  <th className="px-3 py-2 text-right font-medium">Deductions</th>
                  <th className="px-3 py-2 text-right font-medium">Net pay</th>
                  <th className="px-3 py-2 font-medium">Check</th>
                </tr>
              </thead>
              <tbody>
                {preview.map((r) => (
                  <tr key={r.row} className={cn("border-b border-ink-100 last:border-0", r.errors.length && "bg-red-50/40")}>
                    <td className="tnum px-5 py-2.5 text-ink-500">{r.row}</td>
                    <td className="px-3 py-2.5">
                      {r.employeeName ?? <span className="text-ink-500">Unknown</span>} <span className="tnum text-[12px] text-ink-500">{r.employeeCode}</span>
                    </td>
                    <td className="tnum px-3 py-2.5 text-right">{r.totals ? formatINR(r.totals.totalEarnings) : ""}</td>
                    <td className="tnum px-3 py-2.5 text-right">{r.totals ? formatINR(r.totals.totalDeductions) : ""}</td>
                    <td className="tnum px-3 py-2.5 text-right font-medium">{r.totals ? formatINR(r.totals.netPay) : ""}</td>
                    <td className="px-3 py-2.5">{r.errors.length ? <span className="text-red-700">{r.errors.join(" ")}</span> : <span className="text-ok-700">Ready</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
