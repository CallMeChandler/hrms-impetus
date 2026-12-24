"use client";
import * as React from "react";
import { Check, LockKeyhole, LogOut, Plus, Shield, Trash2, Minus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, Badge, Avatar } from "@/components/ui/primitives";
import { Dialog, DialogContent, useConfirm } from "@/components/ui/dialog";
import { Checkbox, Field, Input, Select } from "@/components/ui/form";
import { DataTable, type Column } from "@/components/ui/data-table";
import { useAction } from "@/components/ui/use-action";
import { relativeTime } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { deleteRoleAction, saveRoleAction, setUserAccessAction, signOutEverywhereAction } from "./actions";

type ModuleDef = { key: string; label: string; description: string; branchScoped: boolean; actions: { key: string; label: string; privileged: boolean }[] };
type Role = { id: string; key: string; name: string; description: string | null; isSystem: boolean; permissions: string[]; memberCount: number };

/* ───────── Roles ───────── */

export function RolesManager({ roles, modules, actionLabels }: { roles: Role[]; modules: ModuleDef[]; actionLabels: Record<string, string> }) {
  const [selected, setSelected] = React.useState<string | "new">(roles.find((r) => r.key === "hr")?.id ?? roles[0]?.id ?? "new");
  const role = selected === "new" ? null : roles.find((r) => r.id === selected) ?? null;
  return (
    <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
      <Card className="h-fit overflow-hidden">
        <ul className="p-1.5">
          {roles.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                onClick={() => setSelected(r.id)}
                className={cn("flex w-full items-center justify-between gap-2 rounded-[10px] px-3 py-2.5 text-left transition-colors", selected === r.id ? "bg-navy-50" : "hover:bg-ink-50")}
              >
                <span className="min-w-0">
                  <span className={cn("block truncate text-[13.5px] font-medium", selected === r.id ? "text-navy-900" : "text-ink-900")}>{r.name}</span>
                  <span className="block text-[12px] text-ink-500">
                    {r.memberCount} {r.memberCount === 1 ? "person" : "people"}, {r.permissions.length} permissions
                  </span>
                </span>
                {r.isSystem && <Badge tone="outline">Built in</Badge>}
              </button>
            </li>
          ))}
        </ul>
        <div className="border-t border-ink-100 p-1.5">
          <button type="button" onClick={() => setSelected("new")} className={cn("flex w-full items-center gap-2 rounded-[10px] px-3 py-2.5 text-[13.5px] font-medium text-navy-700 hover:bg-navy-50", selected === "new" && "bg-navy-50")}>
            <Plus className="size-4" aria-hidden />
            New role
          </button>
        </div>
        <p className="border-t border-ink-100 px-4 py-3 text-[12px] leading-relaxed text-ink-500">
          <Shield className="mr-1 inline size-3.5 align-[-2px] text-navy-700" aria-hidden />
          Superadmin isn&apos;t a role. It belongs only to the two named accounts and can&apos;t be granted.
        </p>
      </Card>
      <RoleEditor key={selected} role={role} modules={modules} actionLabels={actionLabels} onCreated={(id) => setSelected(id)} onDeleted={() => setSelected(roles[0]?.id ?? "new")} />
    </div>
  );
}

function RoleEditor({ role, modules, actionLabels, onCreated, onDeleted }: { role: Role | null; modules: ModuleDef[]; actionLabels: Record<string, string>; onCreated: (id: string) => void; onDeleted: () => void }) {
  const [name, setName] = React.useState(role?.name ?? "");
  const [description, setDescription] = React.useState(role?.description ?? "");
  const [perms, setPerms] = React.useState<Set<string>>(new Set(role?.permissions ?? []));
  const confirm = useConfirm();
  const save = useAction(saveRoleAction, { onSuccess: (d) => !role && onCreated(d.id) });
  const del = useAction(deleteRoleAction, { onSuccess: onDeleted });
  const columns = Object.keys(actionLabels).filter((a) => modules.some((m) => m.actions.some((x) => x.key === a)));
  const dirty = !role || name !== role.name || description !== (role.description ?? "") || perms.size !== role.permissions.length || role.permissions.some((p) => !perms.has(p));
  const toggle = (p: string, on: boolean) => setPerms((s) => {
    const n = new Set(s);
    if (on) n.add(p);
    else n.delete(p);
    return n;
  });
  const isEmployeeRole = role?.key === "employee";

  return (
    <Card className="min-w-0 overflow-hidden">
      <div className="grid gap-4 border-b border-ink-100 p-5 sm:grid-cols-2">
        <Field label="Role name" htmlFor="rn" error={save.fieldErrors.name}>
          <Input id="rn" value={name} onChange={(e) => setName(e.target.value)} disabled={role?.isSystem} placeholder="Payroll assistant" />
        </Field>
        <Field label="Description" htmlFor="rd">
          <Input id="rd" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What this role is for" />
        </Field>
      </div>
      {isEmployeeRole && (
        <p className="border-b border-ink-100 bg-ink-25 px-5 py-3 text-[12.5px] text-ink-600">
          Everyone has the Employee role. Their own records (salary slips, leave, expenses) are always available to them, so this role usually needs no extra permissions.
        </p>
      )}
      <div className="overflow-x-auto scrollbar-thin">
        <table className="w-full border-collapse text-[12.5px]">
          <thead>
            <tr className="border-b border-ink-100">
              <th className="sticky left-0 z-10 min-w-[200px] bg-white px-5 py-2.5 text-left font-medium text-ink-500">Area</th>
              {columns.map((a) => (
                <th key={a} className="whitespace-nowrap px-2 py-2.5 text-center font-medium text-ink-500">
                  {actionLabels[a]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {modules.map((m) => {
              const all = m.actions.map((a) => `${m.key}.${a.key}`);
              const allOn = all.every((p) => perms.has(p));
              return (
                <tr key={m.key} className="border-b border-ink-100 last:border-0 hover:bg-ink-25">
                  <th scope="row" className="sticky left-0 z-10 bg-white px-5 py-2.5 text-left font-normal">
                    <button type="button" className="group text-left" onClick={() => all.forEach((p) => toggle(p, !allOn))} title={allOn ? "Clear this row" : "Select this row"}>
                      <span className="block text-[13px] font-medium text-ink-900 group-hover:text-navy-700">{m.label}</span>
                      <span className="block max-w-[260px] text-[11.5px] leading-snug text-ink-500">{m.description}</span>
                    </button>
                  </th>
                  {columns.map((a) => {
                    const act = m.actions.find((x) => x.key === a);
                    if (!act) return <td key={a} className="px-2 py-2.5" />;
                    const p = `${m.key}.${a}`;
                    return (
                      <td key={a} className="px-2 py-2.5 text-center">
                        <label className="relative inline-flex cursor-pointer items-center justify-center" title={act.label}>
                          <Checkbox checked={perms.has(p)} onChange={(e) => toggle(p, e.target.checked)} aria-label={`${m.label}: ${act.label}`} />
                          {act.privileged && <LockKeyhole className="absolute -right-3 -top-1.5 size-3 text-red-600" aria-label="Sensitive permission" />}
                        </label>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex flex-col gap-3 border-t border-ink-100 px-5 py-4 sm:flex-row sm:items-center">
        <p className="flex items-center gap-1.5 text-[12px] text-ink-500">
          <LockKeyhole className="size-3.5 text-red-600" aria-hidden />
          Official stamp, signature and statutory complaints. Grant these only to people who must have them.
        </p>
        <div className="flex gap-2 sm:ml-auto">
          {role && !role.isSystem && (
            <Button
              variant="danger-ghost"
              loading={del.pending}
              onClick={async () => {
                const r = await confirm({ title: `Delete the ${role.name} role?`, description: role.memberCount ? "Remove it from everyone first." : "This can't be undone.", confirmLabel: "Delete", tone: "danger" });
                if (r.ok) del.run({ id: role.id });
              }}
            >
              <Trash2 />
              Delete
            </Button>
          )}
          <Button disabled={!dirty} loading={save.pending} onClick={() => save.run({ id: role?.id ?? null, name, description, permissions: [...perms] })}>
            {role ? "Save role" : "Create role"}
          </Button>
        </div>
      </div>
    </Card>
  );
}

/* ───────── People ───────── */

type Person = {
  id: string;
  email: string;
  displayName: string;
  status: string;
  lastLoginAt: string | null;
  employeeName: string | null;
  employeeCode: string | null;
  isSuperadmin: boolean;
  roles: { roleId: string; branchIds: string[] | null; name: string; key: string }[];
  grants: { permission: string; allow: boolean; branchIds: string[] | null }[];
};

export function PeopleAccess({ people, roles, branches, modules }: { people: Person[]; roles: { id: string; key: string; name: string }[]; branches: { id: string; name: string }[]; modules: ModuleDef[] }) {
  const [editing, setEditing] = React.useState<Person | null>(null);
  const branchName = (ids: string[] | null) => (!ids || !ids.length ? null : ids.map((id) => branches.find((b) => b.id === id)?.name ?? "?").join(", "));
  const columns: Column<Person>[] = [
    {
      key: "name",
      header: "Person",
      sortable: true,
      value: (p) => `${p.displayName} ${p.email}`,
      cell: (p) => (
        <div className="flex items-center gap-3">
          <Avatar name={p.displayName} size={32} />
          <div className="min-w-0">
            <p className="truncate font-medium text-ink-900">{p.displayName}</p>
            <p className="truncate text-[12px] text-ink-500">{p.email}</p>
          </div>
        </div>
      ),
    },
    {
      key: "roles",
      header: "Access",
      value: (p) => (p.isSuperadmin ? "Superadmin" : p.roles.map((r) => r.name).join(" ")),
      cell: (p) =>
        p.isSuperadmin ? (
          <Badge tone="red">Superadmin</Badge>
        ) : (
          <div className="flex flex-wrap gap-1">
            {p.roles
              .filter((r) => r.key !== "employee" || p.roles.length === 1)
              .map((r) => (
                <Badge key={r.roleId} tone={r.key === "employee" ? "neutral" : "navy"}>
                  {r.name}
                  {branchName(r.branchIds) ? ` (${branchName(r.branchIds)})` : ""}
                </Badge>
              ))}
            {p.grants.length > 0 && <Badge tone="outline">{p.grants.length} individual</Badge>}
          </div>
        ),
    },
    { key: "status", header: "Sign-in", value: (p) => p.status, cell: (p) => (p.status === "active" ? <span className="text-ink-700">Allowed</span> : <span className="text-ink-400">Off</span>), hideBelow: "md" },
    { key: "last", header: "Last sign-in", sortable: true, value: (p) => p.lastLoginAt ?? "", cell: (p) => <span className="text-ink-600">{p.lastLoginAt ? relativeTime(p.lastLoginAt) : "Never"}</span>, hideBelow: "lg" },
  ];
  return (
    <>
      <Card className="overflow-hidden">
        <DataTable rows={people} columns={columns} rowKey={(p) => p.id} onRowClick={(p) => !p.isSuperadmin && setEditing(p)} searchPlaceholder="Search people" />
      </Card>
      {editing && <PersonDialog person={editing} roles={roles} branches={branches} modules={modules} onClose={() => setEditing(null)} />}
    </>
  );
}

function BranchScope({ value, onChange, branches }: { value: string[] | null; onChange: (v: string[] | null) => void; branches: { id: string; name: string }[] }) {
  return (
    <Select value={value?.length === 1 ? value[0] : ""} onChange={(e) => onChange(e.target.value ? [e.target.value] : null)} className="h-8 w-auto text-[12.5px]" aria-label="Branch scope">
      <option value="">All branches</option>
      {branches.map((b) => (
        <option key={b.id} value={b.id}>
          {b.name} only
        </option>
      ))}
    </Select>
  );
}

function PersonDialog({ person, roles, branches, modules, onClose }: { person: Person; roles: { id: string; key: string; name: string }[]; branches: { id: string; name: string }[]; modules: ModuleDef[]; onClose: () => void }) {
  const confirm = useConfirm();
  const [assigned, setAssigned] = React.useState(person.roles.map((r) => ({ roleId: r.roleId, branchIds: r.branchIds })));
  const [grants, setGrants] = React.useState(person.grants);
  const [newPerm, setNewPerm] = React.useState("");
  const save = useAction(setUserAccessAction, { onSuccess: onClose });
  const signOut = useAction(signOutEverywhereAction);
  const allPerms = modules.flatMap((m) => m.actions.map((a) => ({ key: `${m.key}.${a.key}`, label: `${m.label}: ${a.label}`, scoped: m.branchScoped })));
  const label = (p: string) => allPerms.find((x) => x.key === p)?.label ?? p;
  const scoped = (p: string) => allPerms.find((x) => x.key === p)?.scoped ?? false;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={person.displayName}
        description={person.email}
        size="lg"
        footer={
          <>
            <Button
              variant="ghost"
              className="mr-auto"
              loading={signOut.pending}
              onClick={async () => {
                const r = await confirm({ title: `Sign ${person.displayName} out everywhere?`, description: "Every open session ends now. They can sign in again with a new code.", confirmLabel: "Sign out" });
                if (r.ok) signOut.run({ userId: person.id });
              }}
            >
              <LogOut />
              Sign out everywhere
            </Button>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button loading={save.pending} onClick={() => save.run({ userId: person.id, roles: assigned, grants })}>
              Save access
            </Button>
          </>
        }
      >
        <section className="flex flex-col gap-2">
          <h3 className="text-[13.5px] font-semibold text-ink-900">Roles</h3>
          <p className="mb-1 text-[12.5px] text-ink-500">Limit a role to one office when someone handles only that branch.</p>
          {roles.map((r) => {
            const a = assigned.find((x) => x.roleId === r.id);
            const fixed = r.key === "employee" && !!person.employeeCode;
            return (
              <div key={r.id} className="flex items-center justify-between gap-3 rounded-[10px] border border-ink-200 px-3 py-2">
                <Checkbox
                  label={r.name}
                  checked={!!a}
                  disabled={fixed}
                  onChange={(e) => setAssigned((s) => (e.target.checked ? [...s, { roleId: r.id, branchIds: null }] : s.filter((x) => x.roleId !== r.id)))}
                />
                {a && r.key !== "employee" && <BranchScope value={a.branchIds} branches={branches} onChange={(v) => setAssigned((s) => s.map((x) => (x.roleId === r.id ? { ...x, branchIds: v } : x)))} />}
              </div>
            );
          })}
        </section>

        <section className="mt-6 flex flex-col gap-2">
          <h3 className="text-[13.5px] font-semibold text-ink-900">Individual permissions</h3>
          <p className="mb-1 text-[12.5px] text-ink-500">Add a single permission without a whole role, or take one away. A removal wins over any role that grants it.</p>
          {grants.length === 0 && <p className="text-[12.5px] text-ink-400">None.</p>}
          {grants.map((g) => (
            <div key={g.permission} className="flex flex-wrap items-center gap-2 rounded-[10px] border border-ink-200 px-3 py-2">
              <span className={cn("inline-flex size-5 items-center justify-center rounded-full", g.allow ? "bg-ok-50 text-ok-700" : "bg-red-50 text-red-700")} aria-hidden>
                {g.allow ? <Check className="size-3" /> : <Minus className="size-3" />}
              </span>
              <span className="min-w-0 flex-1 text-[13px] text-ink-800">{label(g.permission)}</span>
              <Select
                value={g.allow ? "allow" : "deny"}
                onChange={(e) => setGrants((s) => s.map((x) => (x.permission === g.permission ? { ...x, allow: e.target.value === "allow" } : x)))}
                className="h-8 w-auto text-[12.5px]"
                aria-label="Grant or remove"
              >
                <option value="allow">Grant</option>
                <option value="deny">Remove</option>
              </Select>
              {g.allow && scoped(g.permission) && <BranchScope value={g.branchIds} branches={branches} onChange={(v) => setGrants((s) => s.map((x) => (x.permission === g.permission ? { ...x, branchIds: v } : x)))} />}
              <Button variant="ghost" size="icon-sm" aria-label={`Remove ${label(g.permission)}`} onClick={() => setGrants((s) => s.filter((x) => x.permission !== g.permission))}>
                <Trash2 />
              </Button>
            </div>
          ))}
          <div className="flex gap-2">
            <Select value={newPerm} onChange={(e) => setNewPerm(e.target.value)} aria-label="Permission to add">
              <option value="">Choose a permission</option>
              {modules.map((m) => (
                <optgroup key={m.key} label={m.label}>
                  {m.actions
                    .filter((a) => !grants.some((g) => g.permission === `${m.key}.${a.key}`))
                    .map((a) => (
                      <option key={a.key} value={`${m.key}.${a.key}`}>
                        {a.label}
                        {a.privileged ? " (sensitive)" : ""}
                      </option>
                    ))}
                </optgroup>
              ))}
            </Select>
            <Button
              variant="secondary"
              disabled={!newPerm}
              onClick={() => {
                setGrants((s) => [...s, { permission: newPerm, allow: true, branchIds: null }]);
                setNewPerm("");
              }}
            >
              Add
            </Button>
          </div>
        </section>
      </DialogContent>
    </Dialog>
  );
}
