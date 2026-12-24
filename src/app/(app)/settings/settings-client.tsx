"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Archive, ArrowDown, ArrowUp, ImageUp, Pencil, Plus, RotateCcw, ShieldAlert, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardHeader, Notice, StatusBadge } from "@/components/ui/primitives";
import { Dialog, DialogContent, useConfirm } from "@/components/ui/dialog";
import { Checkbox, Field, Input, Select, Switch, Textarea } from "@/components/ui/form";
import { useAction } from "@/components/ui/use-action";
import { useStepUp } from "@/components/shell/step-up";
import { MONTHS, WEEKDAYS_SHORT, formatDateTime } from "@/lib/dates";
import { cn } from "@/lib/utils";
import * as A from "./actions";

/* ───────── Company, modules, email ───────── */

type Company = { name: string; displayName: string; address: string; cin: string; email: string; phone: string; website: string };
type Modules = { attendance: boolean; leave: boolean; expenses: boolean; helpdesk: boolean; announcements: boolean; documents: boolean; salary: boolean; onboarding: boolean };

const MODULE_LABELS: Record<keyof Modules, { label: string; description: string }> = {
  attendance: { label: "Attendance", description: "Check-in, check-out and corrections" },
  leave: { label: "Leave", description: "Applications, balances and approvals" },
  salary: { label: "Salary slips", description: "Monthly slips and payroll imports" },
  expenses: { label: "Expenses", description: "Claims, receipts and reimbursements" },
  documents: { label: "Documents", description: "Letters, certificates and requests" },
  helpdesk: { label: "Helpdesk", description: "HR queries and grievances" },
  announcements: { label: "Announcements", description: "Notices and the policy library" },
  onboarding: { label: "Onboarding", description: "Joining and exit checklists" },
};

export function CompanyPanel({
  company,
  modules,
  mail,
  documents,
  isSuperadmin,
  smtpReady,
}: {
  company: Company;
  modules: Modules;
  mail: { emailSalarySlipOnPublish: boolean; emailNotifications: boolean };
  documents: { salarySlipLogo: boolean };
  isSuperadmin: boolean;
  smtpReady: boolean;
}) {
  const [c, setC] = React.useState(company);
  const [m, setM] = React.useState(modules);
  const [ml, setMl] = React.useState(mail);
  const [doc, setDoc] = React.useState(documents);
  const saveC = useAction(A.saveCompanyAction);
  const saveM = useAction(A.saveModulesAction);
  const saveMl = useAction(A.saveMailSettingsAction);
  const saveDoc = useAction(A.saveDocumentSettingsAction);
  const f = (k: keyof Company) => ({ value: c[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setC((s) => ({ ...s, [k]: e.target.value })) });
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card className="h-fit lg:row-span-2">
        <CardHeader title="Company details" description="Printed on salary slips and letters." />
        <div className="grid gap-4 px-5 pb-5 sm:grid-cols-2">
          <Field label="Legal name" htmlFor="cn" className="sm:col-span-2" error={saveC.fieldErrors.name}>
            <Input id="cn" {...f("name")} />
          </Field>
          <Field label="Short name" htmlFor="cdn" error={saveC.fieldErrors.displayName}>
            <Input id="cdn" {...f("displayName")} />
          </Field>
          <Field label="CIN" htmlFor="ccin">
            <Input id="ccin" {...f("cin")} />
          </Field>
          <Field label="Registered address" htmlFor="cad" className="sm:col-span-2" error={saveC.fieldErrors.address}>
            <Textarea id="cad" {...f("address")} rows={2} className="min-h-[64px]" />
          </Field>
          <Field label="Email" htmlFor="cem">
            <Input id="cem" type="email" {...f("email")} />
          </Field>
          <Field label="Phone" htmlFor="cph">
            <Input id="cph" {...f("phone")} />
          </Field>
          <Field label="Website" htmlFor="cweb" className="sm:col-span-2">
            <Input id="cweb" {...f("website")} />
          </Field>
          <div className="flex justify-end sm:col-span-2">
            <Button loading={saveC.pending} onClick={() => saveC.run(c)}>
              Save details
            </Button>
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader title="Modules" description={isSuperadmin ? "Turn off what the company doesn't use. Data is kept and comes back when you turn it on." : "Only a Superadmin can turn modules on or off."} />
        <div className="flex flex-col gap-3 px-5 pb-5">
          {(Object.keys(MODULE_LABELS) as (keyof Modules)[]).map((k) => (
            <Switch key={k} checked={m[k]} disabled={!isSuperadmin} onCheckedChange={(v) => setM((s) => ({ ...s, [k]: v }))} label={MODULE_LABELS[k].label} description={MODULE_LABELS[k].description} />
          ))}
          {isSuperadmin && (
            <div className="flex justify-end pt-1">
              <Button loading={saveM.pending} onClick={() => saveM.run(m)}>
                Save modules
              </Button>
            </div>
          )}
        </div>
      </Card>

      <Card>
        <CardHeader title="Email" description={smtpReady ? "Sent from the jobs@impetus-research.com mailbox." : "The mailbox isn't set up on the server, so no emails are sent yet."} />
        <div className="flex flex-col gap-3 px-5 pb-5">
          <Switch checked={ml.emailNotifications} onCheckedChange={(v) => setMl((s) => ({ ...s, emailNotifications: v }))} label="Email notifications" description="Leave, expense and document updates by email as well as in the portal. People can still turn off each type for themselves." />
          <Switch checked={ml.emailSalarySlipOnPublish} onCheckedChange={(v) => setMl((s) => ({ ...s, emailSalarySlipOnPublish: v }))} label="Email salary slips by default" description="Pre-selects emailing when a slip is published. You can still choose a date or skip it each time." />
          <div className="flex justify-end">
            <Button loading={saveMl.pending} onClick={() => saveMl.run(ml)}>
              Save email settings
            </Button>
          </div>
          <div className="mt-2 border-t border-ink-100 pt-4">
            <Switch checked={doc.salarySlipLogo} onCheckedChange={(v) => setDoc({ salarySlipLogo: v })} label="Logo on salary slips" description="The supplied reference slip has no logo, so this is off by default." />
            <div className="mt-3 flex justify-end">
              <Button variant="secondary" loading={saveDoc.pending} onClick={() => saveDoc.run(doc)}>
                Save
              </Button>
            </div>
          </div>
        </div>
      </Card>
    </div>
  );
}

/* ───────── Offices ───────── */

type Branch = { id?: string; code: string; name: string; city: string; address: string | null; workingDays: number[]; officeStart: string; officeEnd: string; graceMinutes: number };

export function BranchesPanel({ branches, attendance, canAttendance }: { branches: Branch[]; attendance: { allowWorkFromHome: boolean; selfCheckIn: boolean }; canAttendance: boolean }) {
  const [edit, setEdit] = React.useState<Branch | null>(null);
  const [att, setAtt] = React.useState(attendance);
  const saveAtt = useAction(A.saveAttendanceSettingsAction);
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 md:grid-cols-2">
        {branches.map((b) => (
          <Card key={b.id} className="p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[15px] font-semibold text-ink-900">
                  {b.name} <span className="ml-1 text-[12px] font-medium text-ink-400">{b.code}</span>
                </p>
                <p className="mt-0.5 text-[13px] text-ink-500">{b.address || <span className="text-warn-700">Address not added yet</span>}</p>
              </div>
              <Button variant="secondary" size="sm" onClick={() => setEdit(b)}>
                <Pencil />
                Edit
              </Button>
            </div>
            <dl className="mt-4 grid grid-cols-2 gap-3 text-[13px]">
              <div>
                <dt className="text-[12px] text-ink-500">Office hours</dt>
                <dd className="tnum text-ink-900">
                  {b.officeStart} to {b.officeEnd}
                </dd>
              </div>
              <div>
                <dt className="text-[12px] text-ink-500">Late after</dt>
                <dd className="text-ink-900">{b.graceMinutes} minutes grace</dd>
              </div>
              <div className="col-span-2">
                <dt className="mb-1 text-[12px] text-ink-500">Working days</dt>
                <dd className="flex gap-1">
                  {WEEKDAYS_SHORT.map((d, i) => (
                    <span key={d} className={cn("inline-flex h-6 w-9 items-center justify-center rounded-[6px] text-[11.5px] font-medium", b.workingDays.includes(i) ? "bg-navy-900 text-white" : "bg-ink-100 text-ink-400")}>
                      {d}
                    </span>
                  ))}
                </dd>
              </div>
            </dl>
          </Card>
        ))}
      </div>
      <div>
        <Button variant="secondary" onClick={() => setEdit({ code: "", name: "", city: "", address: "", workingDays: [1, 2, 3, 4, 5], officeStart: "09:30", officeEnd: "18:30", graceMinutes: 15 })}>
          <Plus />
          Add an office
        </Button>
      </div>
      {canAttendance && (
        <Card className="max-w-2xl">
          <CardHeader title="Attendance rules" />
          <div className="flex flex-col gap-3 px-5 pb-5">
            <Switch checked={att.selfCheckIn} onCheckedChange={(v) => setAtt((s) => ({ ...s, selfCheckIn: v }))} label="Self check-in" description="Employees check in and out from the portal. Turn off if HR records attendance." />
            <Switch checked={att.allowWorkFromHome} onCheckedChange={(v) => setAtt((s) => ({ ...s, allowWorkFromHome: v }))} label="Work from home" description="Allow checking in as working from home." />
            <div className="flex justify-end">
              <Button loading={saveAtt.pending} onClick={() => saveAtt.run(att)}>
                Save rules
              </Button>
            </div>
          </div>
        </Card>
      )}
      {edit && <BranchDialog branch={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function BranchDialog({ branch, onClose }: { branch: Branch; onClose: () => void }) {
  const [b, setB] = React.useState(branch);
  const save = useAction(A.saveBranchAction, { onSuccess: onClose });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={branch.id ? `Edit ${branch.name}` : "Add an office"}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button loading={save.pending} onClick={() => save.run({ id: b.id ?? null, ...b, address: b.address ?? "" })}>
              Save
            </Button>
          </>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" htmlFor="bn" error={save.fieldErrors.name}>
            <Input id="bn" value={b.name} onChange={(e) => setB((s) => ({ ...s, name: e.target.value }))} />
          </Field>
          <Field label="Code" htmlFor="bc" hint="Used in employee IDs, like IR_DEL_12." error={save.fieldErrors.code}>
            <Input id="bc" value={b.code} onChange={(e) => setB((s) => ({ ...s, code: e.target.value.toUpperCase() }))} disabled={Boolean(branch.id)} />
          </Field>
          <Field label="City" htmlFor="bcity" error={save.fieldErrors.city}>
            <Input id="bcity" value={b.city} onChange={(e) => setB((s) => ({ ...s, city: e.target.value }))} />
          </Field>
          <Field label="Grace before marking late (minutes)" htmlFor="bg">
            <Input id="bg" type="number" min={0} max={180} value={b.graceMinutes} onChange={(e) => setB((s) => ({ ...s, graceMinutes: Number(e.target.value) || 0 }))} />
          </Field>
          <Field label="Address" htmlFor="ba" className="sm:col-span-2">
            <Textarea id="ba" value={b.address ?? ""} onChange={(e) => setB((s) => ({ ...s, address: e.target.value }))} rows={2} className="min-h-[64px]" />
          </Field>
          <Field label="Office opens" htmlFor="bs" error={save.fieldErrors.officeStart}>
            <Input id="bs" type="time" value={b.officeStart} onChange={(e) => setB((s) => ({ ...s, officeStart: e.target.value }))} />
          </Field>
          <Field label="Office closes" htmlFor="be" error={save.fieldErrors.officeEnd}>
            <Input id="be" type="time" value={b.officeEnd} onChange={(e) => setB((s) => ({ ...s, officeEnd: e.target.value }))} />
          </Field>
          <fieldset className="sm:col-span-2">
            <legend className="mb-2 text-[13px] font-medium text-ink-800">Working days</legend>
            <div className="flex flex-wrap gap-1.5">
              {WEEKDAYS_SHORT.map((d, i) => {
                const on = b.workingDays.includes(i);
                return (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setB((s) => ({ ...s, workingDays: on ? s.workingDays.filter((x) => x !== i) : [...s.workingDays, i] }))}
                    className={cn("h-9 w-12 rounded-[8px] border text-[13px] font-medium transition-colors", on ? "border-navy-900 bg-navy-900 text-white" : "border-ink-200 text-ink-600 hover:border-ink-300")}
                  >
                    {d}
                  </button>
                );
              })}
            </div>
          </fieldset>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ───────── Simple lists ───────── */

type Item = { id: string; name: string; archived: boolean };

function ItemList({ title, items, onSave, pending }: { title: string; items: Item[]; onSave: (v: { id?: string | null; name: string; archived?: boolean }) => Promise<unknown>; pending: boolean }) {
  const [adding, setAdding] = React.useState("");
  const [editing, setEditing] = React.useState<{ id: string; name: string } | null>(null);
  const [showArchived, setShowArchived] = React.useState(false);
  const active = items.filter((i) => !i.archived);
  const archived = items.filter((i) => i.archived);
  return (
    <Card>
      <CardHeader title={title} description={`${active.length} in use`} />
      <ul className="max-h-[420px] overflow-y-auto px-2 scrollbar-thin">
        {(showArchived ? items : active).map((i) => (
          <li key={i.id} className="group flex items-center gap-2 rounded-[10px] px-3 py-1.5 hover:bg-ink-50">
            {editing?.id === i.id ? (
              <form
                className="flex flex-1 gap-2"
                onSubmit={async (e) => {
                  e.preventDefault();
                  await onSave({ id: i.id, name: editing.name });
                  setEditing(null);
                }}
              >
                <Input autoFocus value={editing.name} onChange={(e) => setEditing({ id: i.id, name: e.target.value })} className="h-8" />
                <Button size="sm" type="submit" loading={pending}>
                  Save
                </Button>
              </form>
            ) : (
              <>
                <span className={cn("flex-1 text-[13.5px]", i.archived ? "text-ink-400 line-through" : "text-ink-800")}>{i.name}</span>
                {!i.archived && (
                  <Button variant="ghost" size="icon-sm" className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100" aria-label={`Rename ${i.name}`} onClick={() => setEditing({ id: i.id, name: i.name })}>
                    <Pencil />
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                  aria-label={i.archived ? `Restore ${i.name}` : `Archive ${i.name}`}
                  onClick={() => onSave({ id: i.id, name: i.name, archived: !i.archived })}
                >
                  {i.archived ? <RotateCcw /> : <Archive />}
                </Button>
              </>
            )}
          </li>
        ))}
      </ul>
      <form
        className="flex gap-2 border-t border-ink-100 p-3"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!adding.trim()) return;
          await onSave({ name: adding });
          setAdding("");
        }}
      >
        <Input value={adding} onChange={(e) => setAdding(e.target.value)} placeholder={`Add a ${title.toLowerCase().replace(/s$/, "")}`} className="h-8" aria-label={`New ${title}`} />
        <Button size="sm" type="submit" variant="secondary" disabled={!adding.trim()}>
          Add
        </Button>
      </form>
      {archived.length > 0 && (
        <button type="button" onClick={() => setShowArchived((s) => !s)} className="w-full border-t border-ink-100 py-2 text-[12px] text-ink-500 hover:text-ink-800">
          {showArchived ? "Hide archived" : `Show ${archived.length} archived`}
        </button>
      )}
    </Card>
  );
}

export function ListsPanel({ lists }: { lists: { departments: Item[]; designations: Item[]; employmentTypes: Item[] } }) {
  const save = useAction(A.saveListItemAction);
  return (
    <div className="grid gap-4 md:grid-cols-3">
      <ItemList title="Departments" items={lists.departments} pending={save.pending} onSave={(v) => save.run({ list: "departments", ...v })} />
      <ItemList title="Designations" items={lists.designations} pending={save.pending} onSave={(v) => save.run({ list: "designations", ...v })} />
      <ItemList title="Employment types" items={lists.employmentTypes} pending={save.pending} onSave={(v) => save.run({ list: "employmentTypes", ...v })} />
    </div>
  );
}

export function CategoriesPanel({ items }: { items: Item[] }) {
  const save = useAction(A.saveCategoryAction);
  return (
    <div className="max-w-md">
      <ItemList title="Expense categories" items={items} pending={save.pending} onSave={(v) => save.run(v)} />
    </div>
  );
}

/* ───────── Custom employee fields ───────── */

type FieldRow = {
  id: string;
  label: string;
  type: string;
  sectionId: string | null;
  required: boolean;
  defaultValue: unknown;
  options: string[] | null;
  helpText: string | null;
  visibility: string;
  employeeEditable: boolean;
  archived: boolean;
};

export function FieldsPanel({
  defs,
  types,
  visibility,
}: {
  defs: { sections: { id: string; name: string; archived: boolean }[]; fields: FieldRow[] };
  types: { value: string; label: string }[];
  visibility: { value: string; label: string }[];
}) {
  const [edit, setEdit] = React.useState<Partial<FieldRow> | null>(null);
  const [order, setOrder] = React.useState(defs.fields.filter((f) => !f.archived).map((f) => f.id));
  const [prevFields, setPrevFields] = React.useState(defs.fields);
  if (prevFields !== defs.fields) {
    setPrevFields(defs.fields);
    setOrder(defs.fields.filter((f) => !f.archived).map((f) => f.id));
  }
  const reorder = useAction(A.reorderFieldsAction, { refresh: false });
  const archive = useAction(A.archiveFieldAction);
  const section = useAction(A.saveSectionAction);
  const [newSection, setNewSection] = React.useState("");
  const byId = new Map(defs.fields.map((f) => [f.id, f]));
  const archived = defs.fields.filter((f) => f.archived);
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= order.length) return;
    const next = [...order];
    [next[i], next[j]] = [next[j], next[i]];
    setOrder(next);
    reorder.run({ ids: next });
  };
  const typeLabel = (t: string) => types.find((x) => x.value === t)?.label ?? t;
  const visLabel = (v: string) => visibility.find((x) => x.value === v)?.label ?? v;
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_300px]">
      <Card className="overflow-hidden">
        <CardHeader
          title="Employee fields"
          description="Add details your company tracks, without any code changes. They appear on every profile and when adding an employee."
          action={
            <Button size="sm" onClick={() => setEdit({ type: "short_text", visibility: "self_and_hr", required: false, employeeEditable: false, options: [] })}>
              <Plus />
              Add field
            </Button>
          }
        />
        {order.length === 0 ? (
          <p className="px-5 pb-8 pt-2 text-[13px] text-ink-500">No extra fields yet. Common ones are blood group, T-shirt size, laptop serial number or previous employer.</p>
        ) : (
          <ul className="divide-y divide-ink-100 border-t border-ink-100">
            {order.map((id, i) => {
              const f = byId.get(id);
              if (!f) return null;
              return (
                <li key={id} className="flex items-center gap-3 px-5 py-3">
                  <div className="flex flex-col">
                    <button type="button" onClick={() => move(i, -1)} disabled={i === 0} className="rounded p-0.5 text-ink-400 hover:text-ink-800 disabled:opacity-30" aria-label={`Move ${f.label} up`}>
                      <ArrowUp className="size-3.5" />
                    </button>
                    <button type="button" onClick={() => move(i, 1)} disabled={i === order.length - 1} className="rounded p-0.5 text-ink-400 hover:text-ink-800 disabled:opacity-30" aria-label={`Move ${f.label} down`}>
                      <ArrowDown className="size-3.5" />
                    </button>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[13.5px] font-medium text-ink-900">
                      {f.label}
                      {f.required && <span className="ml-1 text-red-600">*</span>}
                    </p>
                    <p className="truncate text-[12px] text-ink-500">
                      {typeLabel(f.type)}, {visLabel(f.visibility).toLowerCase()}
                      {f.employeeEditable ? ", employee can edit" : ""}
                      {f.sectionId ? `, in ${defs.sections.find((s) => s.id === f.sectionId)?.name ?? "a section"}` : ""}
                    </p>
                  </div>
                  <Button variant="ghost" size="icon-sm" aria-label={`Edit ${f.label}`} onClick={() => setEdit(f)}>
                    <Pencil />
                  </Button>
                  <Button variant="ghost" size="icon-sm" aria-label={`Archive ${f.label}`} onClick={() => archive.run({ id: f.id, archived: true })}>
                    <Archive />
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
        {archived.length > 0 && (
          <div className="border-t border-ink-100 px-5 py-3">
            <p className="mb-2 text-[12px] font-medium text-ink-500">Archived (values kept)</p>
            <div className="flex flex-wrap gap-2">
              {archived.map((f) => (
                <button key={f.id} type="button" onClick={() => archive.run({ id: f.id, archived: false })} className="inline-flex items-center gap-1 rounded-full border border-ink-200 px-2.5 py-1 text-[12px] text-ink-600 hover:border-ink-300">
                  <RotateCcw className="size-3" aria-hidden />
                  {f.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </Card>
      <Card className="h-fit">
        <CardHeader title="Sections" description="Group related fields on the profile." />
        <ul className="px-2">
          {defs.sections
            .filter((s) => !s.archived)
            .map((s) => (
              <li key={s.id} className="flex items-center justify-between rounded-[10px] px-3 py-1.5 text-[13.5px] text-ink-800 hover:bg-ink-50">
                {s.name}
                <Button variant="ghost" size="icon-sm" aria-label={`Archive ${s.name}`} onClick={() => section.run({ id: s.id, name: s.name, archived: true })}>
                  <Archive />
                </Button>
              </li>
            ))}
        </ul>
        <form
          className="flex gap-2 border-t border-ink-100 p-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!newSection.trim()) return;
            await section.run({ name: newSection });
            setNewSection("");
          }}
        >
          <Input value={newSection} onChange={(e) => setNewSection(e.target.value)} placeholder="Health and safety" className="h-8" aria-label="New section" />
          <Button size="sm" variant="secondary" type="submit" disabled={!newSection.trim()}>
            Add
          </Button>
        </form>
      </Card>
      {edit && <FieldDialog field={edit} sections={defs.sections.filter((s) => !s.archived)} types={types} visibility={visibility} onClose={() => setEdit(null)} />}
    </div>
  );
}

function FieldDialog({
  field,
  sections,
  types,
  visibility,
  onClose,
}: {
  field: Partial<FieldRow>;
  sections: { id: string; name: string }[];
  types: { value: string; label: string }[];
  visibility: { value: string; label: string }[];
  onClose: () => void;
}) {
  const [f, setF] = React.useState({
    label: field.label ?? "",
    type: field.type ?? "short_text",
    sectionId: field.sectionId ?? "",
    required: field.required ?? false,
    defaultValue: (field.defaultValue as string | null) ?? "",
    options: (field.options ?? []).join("\n"),
    helpText: field.helpText ?? "",
    visibility: field.visibility ?? "self_and_hr",
    employeeEditable: field.employeeEditable ?? false,
  });
  const save = useAction(A.saveFieldAction, { onSuccess: onClose });
  const hasOptions = f.type === "dropdown" || f.type === "multi_select";
  const simpleDefault = ["short_text", "number", "currency", "dropdown", "email", "phone"].includes(f.type);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={field.id ? "Edit field" : "Add a field"}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button
              loading={save.pending}
              onClick={() =>
                save.run({
                  id: field.id ?? null,
                  label: f.label,
                  type: f.type as "short_text",
                  sectionId: f.sectionId,
                  required: f.required,
                  defaultValue: simpleDefault ? f.defaultValue || null : null,
                  options: hasOptions ? f.options.split("\n").map((s) => s.trim()).filter(Boolean) : null,
                  helpText: f.helpText,
                  visibility: f.visibility as "everyone",
                  employeeEditable: f.employeeEditable,
                })
              }
            >
              Save field
            </Button>
          </>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Label" htmlFor="fl" className="sm:col-span-2" error={save.fieldErrors.label}>
            <Input id="fl" value={f.label} onChange={(e) => setF((s) => ({ ...s, label: e.target.value }))} placeholder="Blood group" />
          </Field>
          <Field label="Type" htmlFor="ft" hint={field.id ? "Can't change once the field has values." : undefined}>
            <Select id="ft" value={f.type} onChange={(e) => setF((s) => ({ ...s, type: e.target.value }))}>
              {types.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Section" htmlFor="fs">
            <Select id="fs" value={f.sectionId} onChange={(e) => setF((s) => ({ ...s, sectionId: e.target.value }))}>
              <option value="">More details</option>
              {sections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Field>
          {hasOptions && (
            <Field label="Options" htmlFor="fo" className="sm:col-span-2" hint="One per line." error={save.fieldErrors.options}>
              <Textarea id="fo" value={f.options} onChange={(e) => setF((s) => ({ ...s, options: e.target.value }))} rows={4} placeholder={"A+\nA-\nB+"} />
            </Field>
          )}
          {simpleDefault && (
            <Field label="Default value" htmlFor="fd" hint="Optional. Filled in for new employees.">
              <Input id="fd" value={String(f.defaultValue ?? "")} onChange={(e) => setF((s) => ({ ...s, defaultValue: e.target.value }))} />
            </Field>
          )}
          <Field label="Who can see it" htmlFor="fv" className={simpleDefault ? "" : "sm:col-span-2"}>
            <Select id="fv" value={f.visibility} onChange={(e) => setF((s) => ({ ...s, visibility: e.target.value }))}>
              {visibility.map((v) => (
                <option key={v.value} value={v.value}>
                  {v.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Help text" htmlFor="fh" className="sm:col-span-2">
            <Input id="fh" value={f.helpText} onChange={(e) => setF((s) => ({ ...s, helpText: e.target.value }))} placeholder="Shown under the field" />
          </Field>
          <div className="flex flex-col gap-3 sm:col-span-2">
            <Checkbox label="Required when adding an employee" checked={f.required} onChange={(e) => setF((s) => ({ ...s, required: e.target.checked }))} />
            <Checkbox label="Employees can fill this in themselves" checked={f.employeeEditable} onChange={(e) => setF((s) => ({ ...s, employeeEditable: e.target.checked }))} />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ───────── Leave types ───────── */

type LeaveType = {
  id?: string;
  code: string;
  name: string;
  color: string;
  paid: boolean;
  annualAllocation: string;
  accrual: "annual" | "monthly" | "none";
  carryForwardMax: string;
  allowHalfDay: boolean;
  attachmentAfterDays: string | null;
  unlimited: boolean;
  minServiceMonths: number;
  branchIds: string[] | null;
  resetMonth: number;
  archived: boolean;
};

const n = (s: string | null) => (s === null ? "" : String(Number(s)));

export function LeaveTypesPanel({ types, branches, leaveSettings }: { types: LeaveType[]; branches: { id: string; name: string }[]; leaveSettings: { managerCanApprove: boolean } }) {
  const [edit, setEdit] = React.useState<LeaveType | null>(null);
  const [ls, setLs] = React.useState(leaveSettings);
  const saveLs = useAction(A.saveLeaveSettingsAction);
  const carry = useAction(A.runCarryForwardAction);
  const confirm = useConfirm();
  const noAllocation = types.filter((t) => !t.archived && !t.unlimited && t.accrual !== "none" && Number(t.annualAllocation) === 0);
  const year = new Date().getFullYear();
  return (
    <div className="flex flex-col gap-4">
      {noAllocation.length > 0 && (
        <Notice tone="warn" title="Set yearly allowances">
          {noAllocation.map((t) => t.name).join(", ")} {noAllocation.length === 1 ? "has" : "have"} no yearly allowance yet, so employees see a balance of 0. Your leave policy wasn&apos;t in the files we were given, so enter the numbers here.
        </Notice>
      )}
      <Card className="overflow-hidden">
        <CardHeader
          title="Leave types"
          action={
            <Button
              size="sm"
              onClick={() => setEdit({ code: "", name: "", color: "#2c5bc4", paid: true, annualAllocation: "0", accrual: "annual", carryForwardMax: "0", allowHalfDay: true, attachmentAfterDays: null, unlimited: false, minServiceMonths: 0, branchIds: null, resetMonth: 1, archived: false })}
            >
              <Plus />
              Add leave type
            </Button>
          }
        />
        <div className="overflow-x-auto scrollbar-thin">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-y border-ink-100 text-left text-[12px] text-ink-500">
                <th className="px-5 py-2 font-medium">Type</th>
                <th className="px-3 py-2 font-medium">Per year</th>
                <th className="hidden px-3 py-2 font-medium md:table-cell">Credited</th>
                <th className="hidden px-3 py-2 font-medium md:table-cell">Carry forward</th>
                <th className="hidden px-3 py-2 font-medium lg:table-cell">Offices</th>
                <th className="w-10" />
              </tr>
            </thead>
            <tbody>
              {types.map((t) => (
                <tr key={t.id} className={cn("border-b border-ink-100 last:border-0", t.archived && "text-ink-400")}>
                  <td className="px-5 py-3">
                    <span className="flex items-center gap-2">
                      <span className="size-2.5 rounded-full" style={{ background: t.color }} aria-hidden />
                      <span className="font-medium text-ink-900">{t.name}</span>
                      <span className="text-[12px] text-ink-400">{t.code}</span>
                      {!t.paid && <Badge tone="outline">Unpaid</Badge>}
                      {t.archived && <Badge>Archived</Badge>}
                    </span>
                  </td>
                  <td className="tnum px-3 py-3">{t.unlimited ? "No limit" : t.accrual === "none" ? "Granted by HR" : `${n(t.annualAllocation)} days`}</td>
                  <td className="hidden px-3 py-3 md:table-cell">{t.accrual === "monthly" ? "Monthly" : t.accrual === "annual" ? `Each ${MONTHS[t.resetMonth - 1]}` : "Manually"}</td>
                  <td className="tnum hidden px-3 py-3 md:table-cell">{Number(t.carryForwardMax) > 0 ? `Up to ${n(t.carryForwardMax)} days` : "None"}</td>
                  <td className="hidden px-3 py-3 lg:table-cell">{t.branchIds?.length ? branches.filter((b) => t.branchIds!.includes(b.id)).map((b) => b.name).join(", ") : "All"}</td>
                  <td className="px-2 py-3">
                    <Button variant="ghost" size="icon-sm" aria-label={`Edit ${t.name}`} onClick={() => setEdit(t)}>
                      <Pencil />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader title="Approvals" />
          <div className="flex flex-col gap-3 px-5 pb-5">
            <Switch checked={ls.managerCanApprove} onCheckedChange={(v) => setLs({ managerCanApprove: v })} label="Reporting managers approve leave" description="Off: HR approves everything. On: managers can also approve their direct reports." />
            <div className="flex justify-end">
              <Button loading={saveLs.pending} onClick={() => saveLs.run(ls)}>
                Save
              </Button>
            </div>
          </div>
        </Card>
        <Card>
          <CardHeader title="Year-end carry forward" description={`Moves unused leave from ${year - 1} into ${year}, up to each type's limit. Safe to run again: it recalculates.`} />
          <div className="px-5 pb-5">
            <Button
              variant="secondary"
              loading={carry.pending}
              onClick={async () => {
                const r = await confirm({ title: `Carry forward leave from ${year - 1}?`, description: "Each employee's unused balance, capped per leave type, is added to this year.", confirmLabel: "Carry forward" });
                if (r.ok) carry.run({ fromYear: year - 1 });
              }}
            >
              Carry forward from {year - 1}
            </Button>
          </div>
        </Card>
      </div>
      {edit && <LeaveTypeDialog type={edit} branches={branches} onClose={() => setEdit(null)} />}
    </div>
  );
}

function LeaveTypeDialog({ type, branches, onClose }: { type: LeaveType; branches: { id: string; name: string }[]; onClose: () => void }) {
  const [t, setT] = React.useState({ ...type, annualAllocation: n(type.annualAllocation), carryForwardMax: n(type.carryForwardMax), attachmentAfterDays: type.attachmentAfterDays === null ? "" : n(type.attachmentAfterDays) });
  const save = useAction(A.saveLeaveTypeAction, { onSuccess: onClose });
  const set = <K extends keyof typeof t>(k: K, v: (typeof t)[K]) => setT((s) => ({ ...s, [k]: v }));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={type.id ? `Edit ${type.name}` : "Add a leave type"}
        size="lg"
        footer={
          <>
            {type.id && (
              <Button variant="ghost" className="mr-auto" onClick={() => save.run({ ...t, id: type.id, attachmentAfterDays: t.attachmentAfterDays || null, archived: !type.archived })}>
                {type.archived ? "Restore" : "Archive"}
              </Button>
            )}
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button loading={save.pending} onClick={() => save.run({ ...t, id: type.id ?? null, attachmentAfterDays: t.attachmentAfterDays || null })}>
              Save
            </Button>
          </>
        }
      >
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Name" htmlFor="ln" className="sm:col-span-2" error={save.fieldErrors.name}>
            <Input id="ln" value={t.name} onChange={(e) => set("name", e.target.value)} placeholder="Casual leave" />
          </Field>
          <Field label="Short code" htmlFor="lc" error={save.fieldErrors.code}>
            <Input id="lc" value={t.code} onChange={(e) => set("code", e.target.value.toUpperCase())} placeholder="CL" />
          </Field>
          <Field label="How it's credited" htmlFor="la">
            <Select id="la" value={t.accrual} onChange={(e) => set("accrual", e.target.value as LeaveType["accrual"])} disabled={t.unlimited}>
              <option value="annual">All at the start of the year</option>
              <option value="monthly">A share each month</option>
              <option value="none">Granted by HR only</option>
            </Select>
          </Field>
          <Field label="Days per year" htmlFor="lal" error={save.fieldErrors.annualAllocation}>
            <Input id="lal" inputMode="decimal" value={t.annualAllocation} onChange={(e) => set("annualAllocation", e.target.value)} disabled={t.unlimited || t.accrual === "none"} />
          </Field>
          <Field label="Leave year starts in" htmlFor="lrm">
            <Select id="lrm" value={t.resetMonth} onChange={(e) => set("resetMonth", Number(e.target.value))}>
              {MONTHS.map((m, i) => (
                <option key={m} value={i + 1}>
                  {m}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Carry forward up to (days)" htmlFor="lcf" error={save.fieldErrors.carryForwardMax}>
            <Input id="lcf" inputMode="decimal" value={t.carryForwardMax} onChange={(e) => set("carryForwardMax", e.target.value)} disabled={t.unlimited} />
          </Field>
          <Field label="Proof needed beyond (days)" htmlFor="lat" hint="Leave empty if never needed.">
            <Input id="lat" inputMode="decimal" value={t.attachmentAfterDays} onChange={(e) => set("attachmentAfterDays", e.target.value)} />
          </Field>
          <Field label="Months of service first" htmlFor="lms">
            <Input id="lms" type="number" min={0} max={120} value={t.minServiceMonths} onChange={(e) => set("minServiceMonths", Number(e.target.value) || 0)} />
          </Field>
          <Field label="Colour" htmlFor="lcol">
            <Input id="lcol" type="color" value={t.color} onChange={(e) => set("color", e.target.value)} className="h-9 w-16 p-1" />
          </Field>
          <fieldset className="sm:col-span-2">
            <legend className="mb-2 text-[13px] font-medium text-ink-800">Available at</legend>
            <div className="flex flex-wrap gap-4">
              {branches.map((b) => (
                <Checkbox
                  key={b.id}
                  label={b.name}
                  checked={!t.branchIds || t.branchIds.includes(b.id)}
                  onChange={(e) => {
                    const cur = t.branchIds ?? branches.map((x) => x.id);
                    const next = e.target.checked ? [...cur, b.id] : cur.filter((x) => x !== b.id);
                    set("branchIds", next.length === branches.length ? null : next);
                  }}
                />
              ))}
            </div>
          </fieldset>
          <div className="flex flex-col gap-2.5 sm:col-span-3">
            <Checkbox label="Paid leave" checked={t.paid} onChange={(e) => set("paid", e.target.checked)} />
            <Checkbox label="Half days allowed" checked={t.allowHalfDay} onChange={(e) => set("allowHalfDay", e.target.checked)} />
            <Checkbox label="No balance limit (for unpaid leave)" checked={t.unlimited} onChange={(e) => set("unlimited", e.target.checked)} />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ───────── Official stamp and signature ───────── */

type Asset = { id: string; kind: string; version: number; label: string; status: string; createdAt: string; uploader: string | null };
type Usage = { id: string; kind: string; version: number; documentType: string; documentRef: string | null; documentRevision: number; userName: string | null; employeeName: string | null; createdAt: string };

export function AssetsPanel({ assets, usage }: { assets: Asset[]; usage: Usage[] }) {
  const router = useRouter();
  const stepUp = useStepUp();
  const confirm = useConfirm();
  const revoke = useAction(A.revokeAssetAction);
  const reactivate = useAction(A.reactivateAssetAction);
  const [uploading, setUploading] = React.useState<string | null>(null);
  const fileRef = React.useRef<HTMLInputElement>(null);
  const kindRef = React.useRef<"stamp" | "signature">("stamp");

  const upload = async (file: File, retried = false): Promise<void> => {
    setUploading(kindRef.current);
    const fd = new FormData();
    fd.append("file", file);
    fd.append("kind", kindRef.current);
    try {
      const res = await fetch("/api/official-assets", { method: "POST", body: fd });
      const json = await res.json();
      if (json.ok) {
        toast.success(`New ${kindRef.current} uploaded. It's now the active version.`);
        router.refresh();
      } else if (json.stepUp && !retried) {
        setUploading(null);
        if (await stepUp()) return upload(file, true);
      } else toast.error(json.error);
    } finally {
      setUploading(null);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <Notice tone="navy" title="These are images of the stamp and signature, not a digital signature">
        They are placed on documents as pictures. They don&apos;t carry cryptographic proof of who signed. They are kept encrypted in private storage and are only ever added to documents on the server.
      </Notice>
      <div className="grid gap-4 md:grid-cols-2">
        {(["stamp", "signature"] as const).map((kind) => {
          const list = assets.filter((a) => a.kind === kind);
          const active = list.find((a) => a.status === "active");
          return (
            <Card key={kind}>
              <CardHeader
                title={kind === "stamp" ? "Company stamp" : "Authorised signature"}
                description={active ? `Version ${active.version} is in use` : "None active. Documents can't be stamped or signed."}
                action={
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={uploading === kind}
                    onClick={() => {
                      kindRef.current = kind;
                      fileRef.current?.click();
                    }}
                  >
                    <Upload />
                    Replace
                  </Button>
                }
              />
              <div className="px-5 pb-5">
                <div className="flex h-40 items-center justify-center rounded-[12px] border border-ink-200 bg-[repeating-conic-gradient(#f5f7fa_0_25%,#fff_0_50%)] bg-[length:16px_16px]">
                  {active ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={`/api/official-assets/${active.id}`} alt={`${kind} version ${active.version}`} className="max-h-32 max-w-[80%] object-contain" />
                  ) : (
                    <ImageUp className="size-6 text-ink-300" aria-hidden />
                  )}
                </div>
                <ul className="mt-3 divide-y divide-ink-100">
                  {list.map((a) => (
                    <li key={a.id} className="flex items-center gap-3 py-2 text-[13px]">
                      <span className="text-ink-800">Version {a.version}</span>
                      <StatusBadge status={a.status} />
                      <span className="flex-1 truncate text-[12px] text-ink-500">{a.uploader ? `by ${a.uploader}` : "from the supplied slip"}</span>
                      {a.status === "retired" && (
                        <Button variant="ghost" size="sm" onClick={() => reactivate.run({ id: a.id })}>
                          Use this
                        </Button>
                      )}
                      {a.status !== "revoked" && (
                        <Button
                          variant="danger-ghost"
                          size="sm"
                          onClick={async () => {
                            const r = await confirm({
                              title: `Revoke ${kind} version ${a.version}?`,
                              description: "It can never be applied again. Documents already issued keep their copy.",
                              confirmLabel: "Revoke",
                              tone: "danger",
                            });
                            if (r.ok) revoke.run({ id: a.id });
                          }}
                        >
                          <ShieldAlert />
                          Revoke
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            </Card>
          );
        })}
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/png"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) upload(f);
        }}
      />
      <Card className="overflow-hidden">
        <CardHeader title="Where they've been used" description="Every stamped or signed document, newest first." />
        {usage.length === 0 ? (
          <p className="px-5 pb-6 text-[13px] text-ink-500">Nothing has been stamped or signed yet.</p>
        ) : (
          <div className="overflow-x-auto scrollbar-thin">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="border-y border-ink-100 text-left text-[12px] text-ink-500">
                  <th className="px-5 py-2 font-medium">When</th>
                  <th className="px-3 py-2 font-medium">Applied</th>
                  <th className="px-3 py-2 font-medium">Document</th>
                  <th className="px-3 py-2 font-medium">Employee</th>
                  <th className="px-3 py-2 font-medium">By</th>
                </tr>
              </thead>
              <tbody>
                {usage.map((u) => (
                  <tr key={u.id} className="border-b border-ink-100 last:border-0">
                    <td className="whitespace-nowrap px-5 py-2.5 text-ink-600">{formatDateTime(u.createdAt)}</td>
                    <td className="px-3 py-2.5">
                      {u.kind === "stamp" ? "Stamp" : "Signature"} v{u.version}
                    </td>
                    <td className="px-3 py-2.5">
                      <span className="tnum">{u.documentRef}</span>
                      {u.documentRevision > 1 ? <span className="text-ink-500">, rev {u.documentRevision}</span> : null}
                    </td>
                    <td className="px-3 py-2.5">{u.employeeName}</td>
                    <td className="px-3 py-2.5">{u.userName}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
