"use client";
import * as React from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, ClipboardCheck, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Avatar, Badge, Card, CardHeader, EmptyState } from "@/components/ui/primitives";
import { Checkbox, Field, Input, RadioCards, Select } from "@/components/ui/form";
import { Dialog, DialogContent, useConfirm } from "@/components/ui/dialog";
import { useAction } from "@/components/ui/use-action";
import { formatDate } from "@/lib/dates";
import { cn } from "@/lib/utils";
import * as A from "./actions";

type Kind = "onboarding" | "offboarding";
type Template = { id: string; kind: Kind; name: string; items: { title: string; description?: string }[] };
type Person = { id: string; label: string; status: string };

const KIND_LABEL: Record<string, string> = { onboarding: "Joining", offboarding: "Exit" };

/* ───────── Board ───────── */

type BoardRow = { id: string; employeeId: string; kind: string; name: string; code: string; branch: string; photoFileId: string | null; date: string | null; total: number; done: number };

export function Board({ rows }: { rows: BoardRow[] }) {
  if (!rows.length) return <Card><EmptyState icon={<ClipboardCheck />} title="No checklists in progress" description="Start one when someone joins or hands in their notice." /></Card>;
  const groups: { kind: Kind; title: string }[] = [
    { kind: "onboarding", title: "Joining" },
    { kind: "offboarding", title: "Leaving" },
  ];
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      {groups.map((g) => {
        const list = rows.filter((r) => r.kind === g.kind);
        return (
          <Card key={g.kind} className="overflow-hidden">
            <CardHeader title={g.title} description={list.length ? undefined : "Nobody right now."} />
            {list.length > 0 && (
              <ul className="divide-y divide-ink-100 border-t border-ink-100">
                {list.map((r) => {
                  const pct = r.total ? Math.round((r.done / r.total) * 100) : 0;
                  return (
                    <li key={r.id}>
                      <Link href={`/onboarding?employee=${r.employeeId}`} className="flex items-center gap-3 px-5 py-3.5 transition-colors hover:bg-ink-50">
                        <Avatar name={r.name} photoUrl={r.photoFileId ? `/api/files/${r.photoFileId}` : null} size={36} />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[14px] font-medium text-ink-900">{r.name}</p>
                          <p className="text-[12.5px] text-ink-500">
                            {r.branch}
                            {r.date && `, ${g.kind === "onboarding" ? "joins" : "leaves"} ${formatDate(r.date)}`}
                          </p>
                        </div>
                        <div className="w-28 shrink-0">
                          <p className="tnum text-right text-[12px] text-ink-600">
                            {r.done} of {r.total}
                          </p>
                          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-ink-100" aria-hidden>
                            <div className={cn("h-full rounded-full", pct === 100 ? "bg-ok-600" : "bg-navy-700")} style={{ width: `${pct}%` }} />
                          </div>
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        );
      })}
    </div>
  );
}

/* ───────── Start ───────── */

export function StartChecklistButton({ templates, people, fixedEmployee, defaultKind = "onboarding" }: { templates: Template[]; people: Person[]; fixedEmployee?: string; defaultKind?: Kind }) {
  const [open, setOpen] = React.useState(false);
  const [employeeId, setEmployeeId] = React.useState(fixedEmployee ?? "");
  const [kind, setKind] = React.useState<Kind>(defaultKind);
  const options = templates.filter((t) => t.kind === kind);
  const [picked, setTemplateId] = React.useState(options[0]?.id ?? "");
  const templateId = options.some((o) => o.id === picked) ? picked : (options[0]?.id ?? "");
  const start = useAction(A.startChecklistAction, { onSuccess: () => setOpen(false) });
  const t = templates.find((x) => x.id === templateId);
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Plus />
        Start a checklist
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          title="Start a checklist"
          footer={
            <>
              <Button variant="secondary" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button loading={start.pending} disabled={!employeeId || !templateId} onClick={() => start.run({ employeeId, templateId })}>
                Start
              </Button>
            </>
          }
        >
          <div className="flex flex-col gap-4">
            <RadioCards
              name="ck"
              className="grid-cols-2"
              value={kind}
              onChange={setKind}
              options={[
                { value: "onboarding", label: "Someone joining" },
                { value: "offboarding", label: "Someone leaving" },
              ]}
            />
            {!fixedEmployee && (
              <Field label="Employee" htmlFor="ck-e">
                <Select id="ck-e" value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
                  <option value="">Choose a person</option>
                  {people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <Field label="Checklist" htmlFor="ck-t" hint={options.length ? undefined : "Create a template for this first, under Checklist templates."}>
              <Select id="ck-t" value={templateId} onChange={(e) => setTemplateId(e.target.value)} disabled={!options.length}>
                {options.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </Select>
            </Field>
            {t && (
              <ul className="flex max-h-[200px] flex-col gap-1 overflow-y-auto rounded-[12px] bg-ink-50 px-4 py-3 text-[13px] text-ink-700 scrollbar-thin">
                {t.items.map((i, idx) => (
                  <li key={idx}>{i.title}</li>
                ))}
              </ul>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

/* ───────── One checklist ───────── */

type List = { id: string; kind: string; name: string; status: string; completedAt: string | null; items: { id: string; title: string; description: string | null; done: boolean; doneAt: string | null }[] };

export function ChecklistCard({ list }: { list: List }) {
  const [items, setItems] = React.useState(list.items);
  const [prevItems, setPrevItems] = React.useState(list.items);
  if (prevItems !== list.items) {
    setPrevItems(list.items);
    setItems(list.items);
  }
  const [adding, setAdding] = React.useState("");
  const toggle = useAction(A.toggleItemAction, { refresh: false });
  const add = useAction(A.addItemAction, { onSuccess: () => setAdding("") });
  const complete = useAction(A.completeChecklistAction);
  const open = list.status === "open";
  const done = items.filter((i) => i.done).length;
  return (
    <Card className="overflow-hidden">
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            {list.name}
            <Badge tone={list.kind === "offboarding" ? "red" : "navy"}>{KIND_LABEL[list.kind]}</Badge>
          </span>
        }
        description={open ? `${done} of ${items.length} done` : `Completed ${list.completedAt ? formatDate(list.completedAt.slice(0, 10)) : ""}`}
        action={
          open && (
            <Button size="sm" variant={done === items.length ? "primary" : "secondary"} disabled={done !== items.length} loading={complete.pending} onClick={() => complete.run({ id: list.id })}>
              Mark complete
            </Button>
          )
        }
      />
      <ul className="divide-y divide-ink-100 border-t border-ink-100">
        {items.map((i) => (
          <li key={i.id} className="flex items-start gap-3 px-5 py-3">
            <Checkbox
              className="mt-0.5"
              checked={i.done}
              disabled={!open}
              aria-label={i.title}
              onChange={async (e) => {
                const v = e.target.checked;
                setItems((xs) => xs.map((x) => (x.id === i.id ? { ...x, done: v } : x)));
                const r = await toggle.run({ id: i.id, done: v });
                if (!r.ok) setItems((xs) => xs.map((x) => (x.id === i.id ? { ...x, done: !v } : x)));
              }}
            />
            <div className="min-w-0 flex-1">
              <p className={cn("text-[14px] text-ink-900", i.done && "text-ink-500 line-through decoration-ink-300")}>{i.title}</p>
              {i.description && <p className="text-[12.5px] text-ink-500">{i.description}</p>}
            </div>
          </li>
        ))}
      </ul>
      {open && (
        <form
          className="flex gap-2 border-t border-ink-100 px-5 py-3"
          onSubmit={(e) => {
            e.preventDefault();
            add.run({ checklistId: list.id, title: adding });
          }}
        >
          <Input value={adding} onChange={(e) => setAdding(e.target.value)} placeholder="Add a task for this person only" aria-label="New task" className="h-9" />
          <Button type="submit" variant="secondary" size="sm" className="h-9" disabled={!adding.trim()} loading={add.pending}>
            Add
          </Button>
        </form>
      )}
    </Card>
  );
}

/* ───────── Templates ───────── */

export function Templates({ templates }: { templates: Template[] }) {
  const [editing, setEditing] = React.useState<Template | "new" | null>(null);
  const confirm = useConfirm();
  const archive = useAction(A.archiveTemplateAction);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex justify-end">
        <Button variant="secondary" onClick={() => setEditing("new")}>
          <Plus />
          New template
        </Button>
      </div>
      {!templates.length && <Card><EmptyState icon={<ClipboardCheck />} title="No checklist templates" /></Card>}
      <div className="grid gap-4 lg:grid-cols-2">
        {templates.map((t) => (
          <Card key={t.id} className="flex flex-col p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[14.5px] font-semibold text-ink-900">{t.name}</p>
                <p className="text-[12.5px] text-ink-500">
                  {KIND_LABEL[t.kind]} checklist, {t.items.length} {t.items.length === 1 ? "task" : "tasks"}
                </p>
              </div>
              <div className="flex gap-1">
                <Button variant="ghost" size="sm" onClick={() => setEditing(t)}>
                  Edit
                </Button>
                <Button
                  variant="danger-ghost"
                  size="sm"
                  onClick={async () => {
                    const c = await confirm({ title: `Archive "${t.name}"?`, description: "Checklists already started from it aren't affected.", confirmLabel: "Archive", tone: "danger" });
                    if (c.ok) archive.run({ id: t.id });
                  }}
                >
                  Archive
                </Button>
              </div>
            </div>
            <ul className="mt-3 flex list-disc flex-col gap-1 pl-5 text-[13px] text-ink-700">
              {t.items.slice(0, 6).map((i, idx) => (
                <li key={idx}>{i.title}</li>
              ))}
              {t.items.length > 6 && <li className="list-none text-ink-500">{t.items.length - 6} more</li>}
            </ul>
          </Card>
        ))}
      </div>
      {editing && <TemplateDialog template={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function TemplateDialog({ template, onClose }: { template: Template | null; onClose: () => void }) {
  const [name, setName] = React.useState(template?.name ?? "");
  const [kind, setKind] = React.useState<Kind>(template?.kind ?? "onboarding");
  const [items, setItems] = React.useState(template?.items.length ? template.items : [{ title: "" }]);
  const save = useAction(A.saveTemplateAction, { onSuccess: onClose });
  const move = (i: number, d: number) =>
    setItems((xs) => {
      const n = [...xs];
      [n[i], n[i + d]] = [n[i + d], n[i]];
      return n;
    });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        size="lg"
        title={template ? "Edit checklist template" : "New checklist template"}
        description="Changes apply to checklists started from now on."
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button loading={save.pending} onClick={() => save.run({ id: template?.id ?? null, kind, name, items })}>
              Save template
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_240px]">
            <Field label="Name" htmlFor="tt-n" error={save.fieldErrors.name}>
              <Input id="tt-n" value={name} onChange={(e) => setName(e.target.value)} placeholder="Standard joining" />
            </Field>
            <Field label="Used when someone is" htmlFor="tt-k">
              <Select id="tt-k" value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
                <option value="onboarding">Joining</option>
                <option value="offboarding">Leaving</option>
              </Select>
            </Field>
          </div>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-[13px] font-medium text-ink-800">Tasks</legend>
            {items.map((it, i) => (
              <div key={i} className="flex items-center gap-1.5">
                <Input value={it.title} aria-label={`Task ${i + 1}`} onChange={(e) => setItems((xs) => xs.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} className="h-9" />
                <Button variant="ghost" size="icon-sm" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>
                  <ArrowUp />
                </Button>
                <Button variant="ghost" size="icon-sm" aria-label="Move down" disabled={i === items.length - 1} onClick={() => move(i, 1)}>
                  <ArrowDown />
                </Button>
                <Button variant="ghost" size="icon-sm" aria-label="Remove task" disabled={items.length === 1} onClick={() => setItems((xs) => xs.filter((_, j) => j !== i))}>
                  <X />
                </Button>
              </div>
            ))}
            <Button variant="ghost" size="sm" className="self-start" onClick={() => setItems((xs) => [...xs, { title: "" }])}>
              <Plus />
              Add a task
            </Button>
          </fieldset>
        </div>
      </DialogContent>
    </Dialog>
  );
}
