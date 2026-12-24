"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { History } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/primitives";
import { useConfirm } from "@/components/ui/dialog";
import { Field, Input, Select, Switch, Textarea } from "@/components/ui/form";
import { useAction } from "@/components/ui/use-action";
import { formatDateTime } from "@/lib/dates";
import { extractInputs, inputLabel } from "@/lib/template-vars";
import * as A from "../../actions";

type T = {
  id: string | null;
  type: string;
  name: string;
  subject: string;
  body: string;
  useLetterhead: boolean;
  allowStamp: boolean;
  allowSignature: boolean;
  signatoryName: string;
  signatoryTitle: string;
  archived: boolean;
};

export function TemplateEditor({
  initial,
  types,
  placeholders,
  versions,
  current,
}: {
  initial: T;
  types: { value: string; label: string }[];
  placeholders: { key: string; label: string; group: string }[];
  versions: { version: number; editor: string | null; createdAt: string }[];
  current: number;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const [t, setT] = React.useState(initial);
  const [newInput, setNewInput] = React.useState("");
  const bodyRef = React.useRef<HTMLTextAreaElement>(null);
  const set = <K extends keyof T>(k: K, v: T[K]) => setT((s) => ({ ...s, [k]: v }));
  const save = useAction(A.saveDocTemplateAction, { onSuccess: (d) => !initial.id && router.replace(`/documents/templates/${d.id}`) });
  const archive = useAction(A.archiveDocTemplateAction);
  const restore = useAction(A.restoreDocTemplateVersionAction, { onSuccess: () => router.refresh() });
  const [prevInitial, setPrevInitial] = React.useState(initial);
  if (prevInitial !== initial) {
    setPrevInitial(initial);
    setT(initial);
  }

  const insert = (token: string) => {
    const el = bodyRef.current;
    const text = `{{${token}}}`;
    if (!el) return set("body", t.body + text);
    const start = el.selectionStart ?? t.body.length;
    const end = el.selectionEnd ?? start;
    const next = t.body.slice(0, start) + text + t.body.slice(end);
    set("body", next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + text.length, start + text.length);
    });
  };
  const inputs = extractInputs(t.subject, t.body);
  const groups = [...new Set(placeholders.map((p) => p.group))];

  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
      <Card className="flex flex-col gap-4 p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" htmlFor="te-n" error={save.fieldErrors.name}>
            <Input id="te-n" value={t.name} onChange={(e) => set("name", e.target.value)} placeholder="Experience letter" />
          </Field>
          <Field label="Type" htmlFor="te-t">
            <Select id="te-t" value={t.type} onChange={(e) => set("type", e.target.value)}>
              {types.map((x) => (
                <option key={x.value} value={x.value}>
                  {x.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="Subject line" htmlFor="te-s">
          <Input id="te-s" value={t.subject} onChange={(e) => set("subject", e.target.value)} placeholder="Optional, for example Experience certificate" />
        </Field>
        <Field label="Letter" htmlFor="te-b" hint="Click a detail on the right to insert it where your cursor is. **Bold** and lines starting with - work as in the drafts." error={save.fieldErrors.body}>
          <Textarea id="te-b" ref={bodyRef} value={t.body} onChange={(e) => set("body", e.target.value)} rows={22} className="font-mono text-[12.5px] leading-relaxed" />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Signed by" htmlFor="te-sn">
            <Input id="te-sn" value={t.signatoryName} onChange={(e) => set("signatoryName", e.target.value)} />
          </Field>
          <Field label="Their title" htmlFor="te-st">
            <Input id="te-st" value={t.signatoryTitle} onChange={(e) => set("signatoryTitle", e.target.value)} placeholder="Authorised Signatory" />
          </Field>
        </div>
        <div className="flex flex-col gap-3 border-t border-ink-100 pt-4">
          <Switch checked={t.useLetterhead} onCheckedChange={(v) => set("useLetterhead", v)} label="Company letterhead" description="Logo, company name and address at the top." />
          <Switch checked={t.allowStamp} onCheckedChange={(v) => set("allowStamp", v)} label="Allow the company stamp" description="People with stamp permission can add it when issuing." />
          <Switch checked={t.allowSignature} onCheckedChange={(v) => set("allowSignature", v)} label="Allow the authorised signature" />
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-ink-100 pt-4">
          {initial.id && (
            <Button
              variant="ghost"
              className="mr-auto text-ink-500"
              loading={archive.pending}
              onClick={async () => {
                if (!initial.archived) {
                  const r = await confirm({ title: `Archive ${initial.name}?`, description: "It won't be offered for new documents. Documents already issued are not affected.", confirmLabel: "Archive" });
                  if (!r.ok) return;
                }
                archive.run({ id: initial.id!, archived: !initial.archived });
              }}
            >
              {initial.archived ? "Restore template" : "Archive"}
            </Button>
          )}
          <Button loading={save.pending} onClick={() => save.run({ ...t, subject: t.subject || null, signatoryName: t.signatoryName || null, signatoryTitle: t.signatoryTitle || null })}>
            Save template
          </Button>
        </div>
      </Card>

      <div className="flex flex-col gap-4 xl:sticky xl:top-[88px]">
        <Card className="overflow-hidden">
          <CardHeader title="Insert a detail" />
          <div className="max-h-[46vh] overflow-y-auto border-t border-ink-100 px-3 pb-3 scrollbar-thin">
            {groups.map((g) => (
              <div key={g}>
                <p className="px-2 pb-1 pt-3 text-[11.5px] font-medium text-ink-500">{g}</p>
                <div className="flex flex-wrap gap-1.5 px-1">
                  {placeholders
                    .filter((p) => p.group === g)
                    .map((p) => (
                      <button
                        key={p.key}
                        type="button"
                        onClick={() => insert(p.key)}
                        className="rounded-[8px] border border-ink-200 bg-white px-2 py-1 text-[12.5px] text-ink-700 transition-colors hover:border-navy-500 hover:text-navy-800"
                      >
                        {p.label}
                      </button>
                    ))}
                </div>
              </div>
            ))}
            <p className="px-2 pb-1 pt-3 text-[11.5px] font-medium text-ink-500">Asked each time</p>
            <form
              className="flex gap-1.5 px-1"
              onSubmit={(e) => {
                e.preventDefault();
                const key = newInput.trim().replace(/[^a-zA-Z0-9 ]/g, "").replace(/\s+(\w)/g, (_, c: string) => c.toUpperCase()).replace(/^\w/, (c) => c.toLowerCase());
                if (key) insert(`input.${key}`);
                setNewInput("");
              }}
            >
              <Input value={newInput} onChange={(e) => setNewInput(e.target.value)} placeholder="e.g. Offered salary" className="h-8 text-[12.5px]" aria-label="New detail to ask for" />
              <Button size="sm" variant="secondary" type="submit" disabled={!newInput.trim()}>
                Insert
              </Button>
            </form>
            {inputs.length > 0 && <p className="px-2 pt-2 text-[12px] text-ink-500">This template asks for: {inputs.map(inputLabel).join(", ")}.</p>}
          </div>
        </Card>
        {versions.length > 0 && (
          <Card className="overflow-hidden">
            <CardHeader title="Versions" description="Earlier wording is kept. Documents record which version they used." />
            <ul className="max-h-[30vh] divide-y divide-ink-100 overflow-y-auto border-t border-ink-100 scrollbar-thin">
              {versions.map((v) => (
                <li key={v.version} className="flex items-center gap-3 px-5 py-2.5 text-[13px]">
                  <History className="size-3.5 text-ink-400" aria-hidden />
                  <span className="flex-1">
                    Version {v.version}
                    <span className="block text-[12px] text-ink-500">
                      {formatDateTime(v.createdAt)}
                      {v.editor ? `, ${v.editor}` : ""}
                    </span>
                  </span>
                  {v.version === current ? (
                    <span className="text-[12px] text-ink-500">Current</span>
                  ) : (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={async () => {
                        const r = await confirm({ title: `Go back to version ${v.version}?`, description: "Its wording becomes a new version. Nothing is deleted.", confirmLabel: "Restore" });
                        if (r.ok) restore.run({ id: initial.id!, version: v.version });
                      }}
                    >
                      Restore
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </div>
  );
}
