"use client";
import * as React from "react";
import { FileText, MoreHorizontal, Pencil, Plus, Trash2, UserCheck, UserX, LogOut as ExitIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { useConfirm } from "@/components/ui/dialog";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/form";
import { FileUpload, type Uploaded } from "@/components/ui/file-upload";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui/menu";
import { CustomFieldInput, type FieldDef } from "@/components/custom-field-input";
import { useAction } from "@/components/ui/use-action";
import { Badge } from "@/components/ui/primitives";
import { formatDate } from "@/lib/dates";
import {
  addEmployeeDocAction,
  archiveEmployeeDocAction,
  saveCustomFieldsAction,
  setAccountStatusAction,
  setEmployeeRolesAction,
  setEmploymentStatusAction,
  updateEmployeeAction,
} from "../actions";

/* ───────── Self edit (contact details) ───────── */

export function SelfEditButton({
  employeeId,
  initial,
}: {
  employeeId: string;
  initial: { personalEmail: string; phone: string; address: string; emergencyContactName: string; emergencyContactPhone: string; emergencyContactRelation: string };
}) {
  const [open, setOpen] = React.useState(false);
  const [v, setV] = React.useState(initial);
  const save = useAction(updateEmployeeAction, { onSuccess: () => setOpen(false) });
  const set = (k: keyof typeof v, val: string) => setV((s) => ({ ...s, [k]: val }));
  const err = (k: string) => save.fieldErrors[`data.${k}`];
  return (
    <>
      <Button variant="secondary" onClick={() => (setV(initial), setOpen(true))}>
        <Pencil />
        Update my details
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          title="Update your details"
          description="HR manages your job details. Ask them if anything else needs to change."
          footer={
            <>
              <Button variant="secondary" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button onClick={() => save.run({ id: employeeId, data: v })} loading={save.pending}>
                Save
              </Button>
            </>
          }
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Personal email" htmlFor="pe" error={err("personalEmail")}>
              <Input id="pe" type="email" value={v.personalEmail} onChange={(e) => set("personalEmail", e.target.value)} />
            </Field>
            <Field label="Phone" htmlFor="ph" error={err("phone")}>
              <Input id="ph" type="tel" value={v.phone} onChange={(e) => set("phone", e.target.value)} />
            </Field>
            <Field label="Address" htmlFor="ad" className="sm:col-span-2">
              <Textarea id="ad" value={v.address} onChange={(e) => set("address", e.target.value)} rows={2} className="min-h-[64px]" />
            </Field>
            <Field label="Emergency contact" htmlFor="ecn">
              <Input id="ecn" value={v.emergencyContactName} onChange={(e) => set("emergencyContactName", e.target.value)} />
            </Field>
            <Field label="Relation" htmlFor="ecr">
              <Input id="ecr" value={v.emergencyContactRelation} onChange={(e) => set("emergencyContactRelation", e.target.value)} />
            </Field>
            <Field label="Their phone" htmlFor="ecp" error={err("emergencyContactPhone")}>
              <Input id="ecp" type="tel" value={v.emergencyContactPhone} onChange={(e) => set("emergencyContactPhone", e.target.value)} />
            </Field>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

/* ───────── Admin actions menu ───────── */

export function AdminMenu({
  employeeId,
  name,
  status,
  accountStatus,
  canArchive,
  resignationDate,
  lastWorkingDate,
  links,
}: {
  employeeId: string;
  name: string;
  status: string;
  accountStatus: string | null;
  canArchive: boolean;
  resignationDate: string | null;
  lastWorkingDate: string | null;
  links: { href: string; label: string }[];
}) {
  const confirm = useConfirm();
  const account = useAction(setAccountStatusAction);
  const [statusOpen, setStatusOpen] = React.useState(false);
  if (!canArchive && !links.length) return null;
  return (
    <>
      <Menu>
        <MenuTrigger asChild>
          <Button variant="secondary" size="icon" aria-label="More actions">
            <MoreHorizontal />
          </Button>
        </MenuTrigger>
        <MenuContent>
          {links.map((l) => (
            <MenuItem key={l.href} href={l.href}>
              <FileText />
              {l.label}
            </MenuItem>
          ))}
          {canArchive && links.length > 0 && <MenuSeparator />}
          {canArchive && (
            <>
              <MenuItem onSelect={() => setStatusOpen(true)}>
                <ExitIcon />
                Change employment status
              </MenuItem>
              {accountStatus && status !== "exited" && (
                <MenuItem
                  tone={accountStatus === "active" ? "danger" : undefined}
                  onSelect={async () => {
                    const on = accountStatus !== "active";
                    const r = await confirm({
                      title: on ? `Let ${name} sign in?` : `Turn off sign-in for ${name}?`,
                      description: on
                        ? "They'll be able to sign in with a code sent to their official email."
                        : "They'll be signed out of every device straight away. Their records stay as they are.",
                      confirmLabel: on ? "Allow sign-in" : "Turn off sign-in",
                      tone: on ? "default" : "danger",
                    });
                    if (r.ok) account.run({ employeeId, active: on });
                  }}
                >
                  {accountStatus === "active" ? <UserX /> : <UserCheck />}
                  {accountStatus === "active" ? "Turn off sign-in" : "Allow sign-in"}
                </MenuItem>
              )}
            </>
          )}
        </MenuContent>
      </Menu>
      {canArchive && (
        <StatusDialog open={statusOpen} onOpenChange={setStatusOpen} employeeId={employeeId} name={name} status={status} resignationDate={resignationDate} lastWorkingDate={lastWorkingDate} />
      )}
    </>
  );
}

function StatusDialog({
  open,
  onOpenChange,
  employeeId,
  name,
  status,
  resignationDate,
  lastWorkingDate,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  employeeId: string;
  name: string;
  status: string;
  resignationDate: string | null;
  lastWorkingDate: string | null;
}) {
  const [v, setV] = React.useState({ status, resignationDate: resignationDate ?? "", lastWorkingDate: lastWorkingDate ?? "", exitReason: "" });
  const [wasOpen, setWasOpen] = React.useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) setV({ status, resignationDate: resignationDate ?? "", lastWorkingDate: lastWorkingDate ?? "", exitReason: "" });
  }
  const save = useAction(setEmploymentStatusAction, { onSuccess: () => onOpenChange(false) });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="Employment status"
        description={`Record a resignation or departure for ${name}. Their history stays in the system.`}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              variant={v.status === "exited" ? "danger" : "primary"}
              onClick={() => save.run({ employeeId, status: v.status as "active" | "notice" | "exited", resignationDate: v.resignationDate, lastWorkingDate: v.lastWorkingDate, exitReason: v.exitReason })}
              loading={save.pending}
            >
              Save
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Field label="Status" htmlFor="st">
            <Select id="st" value={v.status} onChange={(e) => setV((s) => ({ ...s, status: e.target.value }))}>
              <option value="active">Active</option>
              <option value="notice">Serving notice</option>
              <option value="exited">Exited</option>
            </Select>
          </Field>
          {v.status !== "active" && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Resignation date" htmlFor="rd">
                  <Input id="rd" type="date" value={v.resignationDate} onChange={(e) => setV((s) => ({ ...s, resignationDate: e.target.value }))} />
                </Field>
                <Field label="Last working date" htmlFor="lwd" required={v.status === "exited"} error={save.fieldErrors.lastWorkingDate}>
                  <Input id="lwd" type="date" value={v.lastWorkingDate} onChange={(e) => setV((s) => ({ ...s, lastWorkingDate: e.target.value }))} />
                </Field>
              </div>
              <Field label="Reason" htmlFor="er" hint="Only visible to HR.">
                <Textarea id="er" value={v.exitReason} onChange={(e) => setV((s) => ({ ...s, exitReason: e.target.value }))} rows={2} className="min-h-[64px]" />
              </Field>
            </>
          )}
          {v.status === "exited" && (
            <p className="rounded-[10px] bg-red-50 px-3 py-2 text-[12.5px] text-red-700">Marking them as exited turns off their sign-in and signs them out everywhere.</p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ───────── Custom fields ───────── */

export function CustomFieldsPanel({
  employeeId,
  groups,
}: {
  employeeId: string;
  groups: { section: string | null; items: { field: FieldDef; value: unknown; display: string; editable: boolean }[] }[];
}) {
  const [editing, setEditing] = React.useState(false);
  const [values, setValues] = React.useState<Record<string, unknown>>({});
  const save = useAction(saveCustomFieldsAction, { onSuccess: () => setEditing(false) });
  const editable = groups.flatMap((g) => g.items).filter((i) => i.editable);
  const start = () => {
    setValues(Object.fromEntries(editable.map((i) => [i.field.id, i.value])));
    setEditing(true);
  };
  if (!groups.length) return null;
  return (
    <div className="flex flex-col gap-6">
      {groups.map((g, gi) => (
        <div key={gi}>
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-[13.5px] font-semibold text-ink-900">{g.section ?? "More details"}</h3>
            {gi === 0 && editable.length > 0 && !editing && (
              <Button variant="ghost" size="sm" onClick={start}>
                <Pencil />
                Edit
              </Button>
            )}
          </div>
          {editing ? (
            <div className="grid gap-4 sm:grid-cols-2">
              {g.items.map((i) =>
                i.editable ? (
                  <CustomFieldInput
                    key={i.field.id}
                    field={i.field}
                    value={values[i.field.id]}
                    fileName={i.display}
                    onChange={(v) => setValues((s) => ({ ...s, [i.field.id]: v }))}
                  />
                ) : (
                  <div key={i.field.id}>
                    <p className="text-[12px] font-medium text-ink-500">{i.field.label}</p>
                    <p className="mt-0.5 text-[13.5px] text-ink-900">{i.display || <span className="text-ink-400">Not added</span>}</p>
                  </div>
                ),
              )}
            </div>
          ) : (
            <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
              {g.items.map((i) => (
                <div key={i.field.id} className="min-w-0">
                  <dt className="text-[12px] font-medium text-ink-500">{i.field.label}</dt>
                  <dd className="mt-0.5 break-words text-[13.5px] text-ink-900">
                    {i.field.type === "file" && typeof i.value === "string" ? (
                      <a className="text-navy-700 hover:underline" href={`/api/files/${i.value}`} target="_blank" rel="noreferrer">
                        {i.display}
                      </a>
                    ) : (
                      i.display || <span className="text-ink-400">Not added</span>
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      ))}
      {editing && (
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setEditing(false)}>
            Cancel
          </Button>
          <Button onClick={() => save.run({ employeeId, values })} loading={save.pending}>
            Save
          </Button>
        </div>
      )}
    </div>
  );
}

/* ───────── Documents ───────── */

export function DocumentsPanel({
  employeeId,
  docs,
  types,
  isAdmin,
  canEdit,
}: {
  employeeId: string;
  docs: { id: string; title: string; docType: string; fileId: string; name: string; size: number; createdAt: string; uploader: string | null; visibleToEmployee: boolean }[];
  types: Record<string, string>;
  isAdmin: boolean;
  canEdit: boolean;
}) {
  const confirm = useConfirm();
  const [open, setOpen] = React.useState(false);
  const [file, setFile] = React.useState<Uploaded[]>([]);
  const [v, setV] = React.useState({ title: "", docType: "identity", visibleToEmployee: true });
  const add = useAction(addEmployeeDocAction, {
    onSuccess: () => {
      setOpen(false);
      setFile([]);
      setV({ title: "", docType: "identity", visibleToEmployee: true });
    },
  });
  const remove = useAction(archiveEmployeeDocAction);
  return (
    <div className="flex flex-col">
      <div className="flex items-center justify-between border-b border-ink-100 px-5 py-3">
        <p className="text-[13px] text-ink-500">{docs.length ? `${docs.length} ${docs.length === 1 ? "document" : "documents"}` : "No documents yet"}</p>
        <Button size="sm" onClick={() => setOpen(true)}>
          <Plus />
          Add document
        </Button>
      </div>
      {docs.length === 0 ? (
        <p className="px-5 py-10 text-center text-[13px] text-ink-500">ID proofs, certificates and signed agreements go here. Only HR and the employee can see them.</p>
      ) : (
        <ul className="divide-y divide-ink-100">
          {docs.map((d) => (
            <li key={d.id} className="flex items-center gap-3 px-5 py-3">
              <FileText className="size-5 shrink-0 text-ink-400" aria-hidden />
              <div className="min-w-0 flex-1">
                <a href={`/api/files/${d.fileId}`} target="_blank" rel="noreferrer" className="block truncate text-[13.5px] font-medium text-ink-900 hover:text-navy-700 hover:underline">
                  {d.title}
                </a>
                <p className="truncate text-[12px] text-ink-500">
                  {types[d.docType] ?? d.docType}, added {formatDate(d.createdAt.slice(0, 10))}
                  {d.uploader ? ` by ${d.uploader}` : ""}
                </p>
              </div>
              {isAdmin && !d.visibleToEmployee && <Badge tone="outline">HR only</Badge>}
              {canEdit && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Remove ${d.title}`}
                  onClick={async () => {
                    const r = await confirm({ title: `Remove "${d.title}"?`, description: "It will no longer appear on this profile.", confirmLabel: "Remove", tone: "danger" });
                    if (r.ok) remove.run({ id: d.id });
                  }}
                >
                  <Trash2 />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          title="Add a document"
          size="sm"
          footer={
            <>
              <Button variant="secondary" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button disabled={!file.length} loading={add.pending} onClick={() => add.run({ employeeId, fileId: file[0].id, ...v })}>
                Add
              </Button>
            </>
          }
        >
          <div className="flex flex-col gap-4">
            <FileUpload
              category="employee_document"
              accept="image/jpeg,image/png,application/pdf,.doc,.docx"
              value={file}
              onChange={setFile}
              onUploaded={(f) => setV((s) => (s.title ? s : { ...s, title: f.name.replace(/\.[^.]+$/, "") }))}
            />
            <Field label="Title" htmlFor="dt" error={add.fieldErrors.title}>
              <Input id="dt" value={v.title} onChange={(e) => setV((s) => ({ ...s, title: e.target.value }))} />
            </Field>
            <Field label="Type" htmlFor="dty">
              <Select id="dty" value={v.docType} onChange={(e) => setV((s) => ({ ...s, docType: e.target.value }))}>
                {Object.entries(types).map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </Select>
            </Field>
            {isAdmin && <Checkbox label="The employee can see this document" checked={v.visibleToEmployee} onChange={(e) => setV((s) => ({ ...s, visibleToEmployee: e.target.checked }))} />}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/* ───────── Roles ───────── */

export function RolesPanel({
  employeeId,
  roles,
  current,
  hasAccount,
}: {
  employeeId: string;
  roles: { id: string; key: string; name: string; description: string | null; assignable: boolean }[];
  current: string[];
  hasAccount: boolean;
}) {
  const [sel, setSel] = React.useState(current);
  const save = useAction(setEmployeeRolesAction);
  const dirty = sel.length !== current.length || sel.some((x) => !current.includes(x));
  if (!hasAccount) return <p className="text-[13px] text-ink-500">This employee has no portal account.</p>;
  return (
    <div className="flex flex-col gap-2.5">
      {roles.map((r) => {
        const locked = r.key === "employee" || !r.assignable;
        return (
          <label key={r.id} className={`flex items-start gap-3 rounded-[12px] border px-3.5 py-3 ${locked ? "border-ink-100 bg-ink-25" : "cursor-pointer border-ink-200 hover:border-ink-300"}`}>
            <Checkbox className="mt-0.5" checked={sel.includes(r.id)} disabled={locked} onChange={(e) => setSel((s) => (e.target.checked ? [...s, r.id] : s.filter((x) => x !== r.id)))} />
            <span className="min-w-0">
              <span className="block text-[13.5px] font-medium text-ink-900">{r.name}</span>
              <span className="block text-[12.5px] text-ink-500">
                {r.key === "employee" ? "Everyone has this role." : !r.assignable ? "Only a Superadmin can change this role." : (r.description ?? "")}
              </span>
            </span>
          </label>
        );
      })}
      <div className="mt-2 flex justify-end gap-2">
        {dirty && (
          <Button variant="ghost" onClick={() => setSel(current)}>
            Undo
          </Button>
        )}
        <Button disabled={!dirty} loading={save.pending} onClick={() => save.run({ employeeId, roleIds: sel })}>
          Save roles
        </Button>
      </div>
    </div>
  );
}

