"use client";
import * as React from "react";
import { CalendarPlus, CircleAlert, FileUp, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, useConfirm } from "@/components/ui/dialog";
import { Checkbox, Field, Input, Textarea } from "@/components/ui/form";
import { FileUpload, type Uploaded } from "@/components/ui/file-upload";
import { Badge } from "@/components/ui/primitives";
import { useAction } from "@/components/ui/use-action";
import { formatDate } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { commitHolidayImportAction, deleteHolidayAction, previewHolidayImportAction, saveHolidayAction } from "./actions";

type B = { id: string; name: string; code: string };
export type HolidayEdit = { id?: string; date: string; name: string; type: string; description: string; branchIds: string[] };

export function HolidayManageBar({ branches }: { branches: B[] }) {
  const [add, setAdd] = React.useState(false);
  const [imp, setImp] = React.useState(false);
  return (
    <>
      <Button variant="secondary" onClick={() => setImp(true)}>
        <FileUp />
        Import from Excel
      </Button>
      <Button onClick={() => setAdd(true)}>
        <CalendarPlus />
        Add holiday
      </Button>
      {add && <HolidayDialog branches={branches} open onOpenChange={setAdd} initial={{ date: "", name: "", type: "Gazetted Holiday", description: "", branchIds: branches.map((b) => b.id) }} />}
      <ImportDialog open={imp} onOpenChange={setImp} branches={branches} />
    </>
  );
}

export function HolidayDialog({ branches, initial, open, onOpenChange }: { branches: B[]; initial: HolidayEdit; open: boolean; onOpenChange: (o: boolean) => void }) {
  const [v, setV] = React.useState(initial);
  const confirm = useConfirm();
  const save = useAction(saveHolidayAction, { onSuccess: () => onOpenChange(false) });
  const del = useAction(deleteHolidayAction, { onSuccess: () => onOpenChange(false) });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={initial.id ? "Edit holiday" : "Add a holiday"}
        size="sm"
        footer={
          <>
            {initial.id && (
              <Button
                variant="danger-ghost"
                className="mr-auto"
                loading={del.pending}
                onClick={async () => {
                  const r = await confirm({ title: `Remove ${initial.name}?`, description: "It will disappear from both calendars, and leave and attendance will stop treating the day as a holiday.", confirmLabel: "Remove", tone: "danger" });
                  if (r.ok) del.run({ id: initial.id! });
                }}
              >
                Remove
              </Button>
            )}
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button loading={save.pending} onClick={() => save.run({ id: initial.id ?? null, ...v })}>
              Save
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Field label="Name" htmlFor="hn" required error={save.fieldErrors.name}>
            <Input id="hn" value={v.name} onChange={(e) => setV((s) => ({ ...s, name: e.target.value }))} placeholder="Diwali" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Date" htmlFor="hd" required error={save.fieldErrors.date}>
              <Input id="hd" type="date" value={v.date} onChange={(e) => setV((s) => ({ ...s, date: e.target.value }))} />
            </Field>
            <Field label="Type" htmlFor="ht">
              <Input id="ht" list="holiday-types" value={v.type} onChange={(e) => setV((s) => ({ ...s, type: e.target.value }))} />
              <datalist id="holiday-types">
                <option value="Gazetted Holiday" />
                <option value="Restricted Holiday" />
              </datalist>
            </Field>
          </div>
          <fieldset>
            <legend className="mb-2 text-[13px] font-medium text-ink-800">Observed at</legend>
            <div className="flex flex-wrap gap-4">
              {branches.map((b) => (
                <Checkbox
                  key={b.id}
                  label={b.name}
                  checked={v.branchIds.includes(b.id)}
                  onChange={(e) => setV((s) => ({ ...s, branchIds: e.target.checked ? [...s.branchIds, b.id] : s.branchIds.filter((x) => x !== b.id) }))}
                />
              ))}
            </div>
            {save.fieldErrors.branchIds && <p className="mt-1.5 text-[12px] text-red-600">{save.fieldErrors.branchIds}</p>}
          </fieldset>
          <Field label="Note" htmlFor="hdesc" hint="Optional. Shown in the list view.">
            <Textarea id="hdesc" value={v.description} onChange={(e) => setV((s) => ({ ...s, description: e.target.value }))} rows={2} className="min-h-[60px]" />
          </Field>
        </div>
      </DialogContent>
    </Dialog>
  );
}

type Sheet = Extract<Awaited<ReturnType<typeof previewHolidayImportAction>>, { ok: true }>["data"][number];
type Pick = { key: string; on: boolean; branchCodes: string[] };

function ImportDialog({ open, onOpenChange, branches }: { open: boolean; onOpenChange: (o: boolean) => void; branches: B[] }) {
  const [file, setFile] = React.useState<Uploaded[]>([]);
  const [sheets, setSheets] = React.useState<Sheet[] | null>(null);
  const [sheetIdx, setSheetIdx] = React.useState(0);
  const [picks, setPicks] = React.useState<Record<string, Pick>>({});
  const preview = useAction(previewHolidayImportAction, {
    refresh: false,
    onSuccess: (d) => {
      setSheets(d);
      const next: Record<string, Pick> = {};
      d.forEach((sh) =>
        sh.rows.forEach((r) => {
          const codes = Object.entries(r.branches)
            .filter(([, v]) => v === true)
            .map(([k]) => k);
          next[`${sh.name}:${r.row}`] = { key: `${sh.name}:${r.row}`, on: !r.errors.length && codes.length > 0 && !r.existing, branchCodes: codes };
        }),
      );
      setPicks(next);
      const yr = new Date().getFullYear();
      const idx = d.findIndex((s) => s.rows.some((r) => r.date?.startsWith(String(yr + 1))));
      setSheetIdx(idx >= 0 ? idx : 0);
    },
  });
  const commit = useAction(commitHolidayImportAction, { onSuccess: () => close() });
  const close = () => {
    onOpenChange(false);
    setFile([]);
    setSheets(null);
  };
  const sheet = sheets?.[sheetIdx];
  const chosen = sheets
    ? sheets.flatMap((sh) =>
        sh.rows
          .filter((r) => picks[`${sh.name}:${r.row}`]?.on && r.date && !r.errors.length)
          .map((r) => ({ date: r.date!, name: r.name, type: r.type, branchCodes: picks[`${sh.name}:${r.row}`].branchCodes, reviewNote: r.warnings.filter((w) => !w.includes("which branch")).join(" ") || null })),
      )
    : [];
  const missingBranch = chosen.filter((r) => !r.branchCodes.length).length;

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? onOpenChange(true) : close())}>
      <DialogContent
        title="Import holidays from Excel"
        description="Each row is checked before anything is saved. Rows already in the calendar are left unticked; ticking them updates their offices."
        size="xl"
        footer={
          sheets ? (
            <>
              <p className="mr-auto text-[12.5px] text-ink-500">{missingBranch ? `${missingBranch} chosen rows still need an office.` : `${chosen.length} holidays selected.`}</p>
              <Button variant="secondary" onClick={close}>
                Cancel
              </Button>
              <Button disabled={!chosen.length || missingBranch > 0} loading={commit.pending} onClick={() => commit.run({ rows: chosen })}>
                Import {chosen.length || ""}
              </Button>
            </>
          ) : undefined
        }
      >
        {!sheets ? (
          <div className="flex flex-col gap-3">
            <FileUpload
              category="import"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              hint="or drop it here. One sheet per year with Date, Name, Type and a column per office works best."
              value={file}
              onChange={(f) => {
                setFile(f);
                if (f[0]) preview.run({ fileId: f[0].id });
              }}
            />
            {preview.pending && <p className="text-[13px] text-ink-500">Reading the workbook</p>}
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {sheets.length > 1 && (
              <div className="flex flex-wrap gap-1.5">
                {sheets.map((s, i) => (
                  <button
                    key={s.name}
                    onClick={() => setSheetIdx(i)}
                    className={cn("h-8 rounded-[8px] border px-3 text-[13px]", i === sheetIdx ? "border-navy-900 bg-navy-900 text-white" : "border-ink-200 text-ink-700 hover:border-ink-300")}
                  >
                    {s.name}
                  </button>
                ))}
              </div>
            )}
            {sheet?.notes.map((n) => (
              <p key={n} className="flex items-start gap-2 rounded-[10px] bg-warn-50 px-3 py-2 text-[12.5px] text-warn-700">
                <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                {n}
              </p>
            ))}
            <div className="overflow-x-auto rounded-[12px] border border-ink-200">
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="border-b border-ink-100 bg-ink-25 text-left text-[12px] text-ink-500">
                    <th className="w-10 px-3 py-2" />
                    <th className="px-3 py-2 font-medium">Date</th>
                    <th className="px-3 py-2 font-medium">Holiday</th>
                    <th className="px-3 py-2 font-medium">Type</th>
                    {branches.map((b) => (
                      <th key={b.id} className="px-3 py-2 text-center font-medium">
                        {b.name}
                      </th>
                    ))}
                    <th className="px-3 py-2 font-medium">Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {sheet?.rows.map((r) => {
                    const k = `${sheet.name}:${r.row}`;
                    const p = picks[k];
                    const disabled = r.errors.length > 0 || !r.date;
                    return (
                      <tr key={k} className={cn("border-b border-ink-100 last:border-0", !p?.on && "bg-ink-25/50")}>
                        <td className="px-3 py-2">
                          <Checkbox aria-label={`Import ${r.name}`} checked={!!p?.on} disabled={disabled} onChange={(e) => setPicks((s) => ({ ...s, [k]: { ...s[k], on: e.target.checked } }))} />
                        </td>
                        <td className="tnum whitespace-nowrap px-3 py-2">{r.date ? formatDate(r.date, "day") : <span className="text-red-600">Unreadable</span>}</td>
                        <td className="px-3 py-2 font-medium text-ink-900">
                          {r.name}
                          {r.existing && (
                            <Badge tone="outline" className="ml-2">
                              Already added
                            </Badge>
                          )}
                        </td>
                        <td className="px-3 py-2 text-ink-600">{r.type}</td>
                        {branches.map((b) => (
                          <td key={b.id} className="px-3 py-2 text-center">
                            <Checkbox
                              aria-label={`${r.name} at ${b.name}`}
                              checked={!!p?.branchCodes.includes(b.code)}
                              disabled={disabled}
                              onChange={(e) =>
                                setPicks((s) => ({
                                  ...s,
                                  [k]: { ...s[k], branchCodes: e.target.checked ? [...s[k].branchCodes, b.code] : s[k].branchCodes.filter((c) => c !== b.code) },
                                }))
                              }
                            />
                          </td>
                        ))}
                        <td className="max-w-[280px] px-3 py-2 text-[12px]">
                          {r.errors.map((e) => (
                            <p key={e} className="flex items-start gap-1 text-red-700">
                              <CircleAlert className="mt-0.5 size-3 shrink-0" aria-hidden />
                              {e}
                            </p>
                          ))}
                          {r.warnings.map((w) => (
                            <p key={w} className="flex items-start gap-1 text-warn-700">
                              <TriangleAlert className="mt-0.5 size-3 shrink-0" aria-hidden />
                              {w}
                            </p>
                          ))}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
