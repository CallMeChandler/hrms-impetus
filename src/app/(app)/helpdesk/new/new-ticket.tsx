"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, Notice } from "@/components/ui/primitives";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/form";
import { FileUpload, type Uploaded } from "@/components/ui/file-upload";
import { useAction } from "@/components/ui/use-action";
import * as A from "../actions";

type Cat = { key: string; label: string; confidentiality: "general" | "confidential" | "statutory" };
type Person = { id: string; name: string };

export function NewTicketForm({ categories, initialCategory, people, reviewers }: { categories: Cat[]; initialCategory: string; people: Person[]; reviewers: { confidential: Person[]; statutory: Person[] } }) {
  const router = useRouter();
  const [category, setCategory] = React.useState(initialCategory);
  const [subject, setSubject] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [priority, setPriority] = React.useState<"low" | "normal" | "high" | "urgent">("normal");
  const [files, setFiles] = React.useState<Uploaded[]>([]);
  const [concerns, setConcerns] = React.useState<string[]>([]);
  const [reviewer, setReviewer] = React.useState("");
  const cat = categories.find((c) => c.key === category)!;
  const secret = cat.confidentiality !== "general";
  const pool = cat.confidentiality === "statutory" ? reviewers.statutory : reviewers.confidential;
  const reviewerOptions = pool.filter((p) => !concerns.includes(p.id));
  const create = useAction(A.createTicketAction, { refresh: false, onSuccess: (d) => router.push(`/helpdesk/${d.id}`) });

  // A reviewer who has since been ticked as concerned (or isn't valid for this category) is dropped.
  const chosenReviewer = reviewerOptions.some((r) => r.id === reviewer) ? reviewer : "";

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    create.run({
      category,
      subject,
      description,
      priority,
      attachmentFileIds: files.map((f) => f.id),
      concernsUserIds: secret ? concerns : [],
      designatedReviewerId: secret && chosenReviewer ? chosenReviewer : null,
    });
  };

  const general = categories.filter((c) => c.confidentiality === "general");
  const confidential = categories.filter((c) => c.confidentiality !== "general");

  return (
    <form onSubmit={submit} className="flex w-full max-w-[780px] flex-col gap-5">
      <Card className="flex flex-col gap-5 p-5 sm:p-6">
        <Field label="What is this about?" htmlFor="tc" error={create.fieldErrors.category}>
          <Select id="tc" value={category} onChange={(e) => setCategory(e.target.value)}>
            <optgroup label="Questions and requests">
              {general.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
            </optgroup>
            <optgroup label="Confidential">
              {confidential.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
            </optgroup>
          </Select>
        </Field>

        {secret && (
          <Notice tone="navy" title={cat.confidentiality === "statutory" ? "This goes only to the people appointed to handle these complaints" : "This stays confidential"}>
            Only the people allowed to handle {cat.confidentiality === "statutory" ? "these complaints" : "confidential matters"} can read it. It never appears in general dashboards, notifications or exports, and every time someone opens it is recorded.
          </Notice>
        )}

        <Field label="Subject" htmlFor="ts" error={create.fieldErrors.subject}>
          <Input id="ts" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} placeholder={secret ? "A short summary" : "My November salary slip shows the wrong bank account"} />
        </Field>
        <Field label="Details" htmlFor="td" hint={secret ? "Include what happened, when, and anyone who saw it." : undefined} error={create.fieldErrors.description}>
          <Textarea id="td" rows={6} value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        <div className="grid gap-5 sm:grid-cols-[200px_minmax(0,1fr)]">
          <Field label="Priority" htmlFor="tp">
            <Select id="tp" value={priority} onChange={(e) => setPriority(e.target.value as typeof priority)}>
              <option value="low">Low</option>
              <option value="normal">Normal</option>
              <option value="high">High</option>
              <option value="urgent">Urgent</option>
            </Select>
          </Field>
          <Field label="Attachments (optional)">
            <FileUpload category="attachment" value={files} onChange={setFiles} multiple max={5} />
          </Field>
        </div>
      </Card>

      {secret && (
        <Card className="flex flex-col gap-5 p-5 sm:p-6">
          <div>
            <h2 className="flex items-center gap-2 text-[14.5px] font-semibold text-ink-900">
              <Lock className="size-4 text-red-600" />
              Is this about someone who handles complaints?
            </h2>
            <p className="mt-1 text-[13px] text-ink-600">Anyone you tick here can&apos;t open this matter or be assigned to it, whatever their role.</p>
          </div>
          {people.length ? (
            <div className="grid gap-2 sm:grid-cols-2">
              {people.map((p) => (
                <Checkbox key={p.id} label={p.name} checked={concerns.includes(p.id)} onChange={(e) => { const v = e.target.checked; setConcerns((c) => (v ? [...c, p.id] : c.filter((x) => x !== p.id))); }} />
              ))}
            </div>
          ) : (
            <p className="text-[13px] text-ink-500">No one handles complaints yet.</p>
          )}
          <Field
            label="Send it only to"
            htmlFor="tr"
            hint={chosenReviewer ? "Only this person will see it." : "Leave this empty to send it to everyone allowed to handle it, apart from anyone ticked above."}
            error={create.fieldErrors.designatedReviewerId}
          >
            <Select id="tr" value={chosenReviewer} onChange={(e) => setReviewer(e.target.value)}>
              <option value="">Everyone allowed to handle it</option>
              {reviewerOptions.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </Select>
          </Field>
        </Card>
      )}

      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={() => router.back()}>
          Cancel
        </Button>
        <Button type="submit" loading={create.pending}>
          {secret ? "Send in confidence" : "Send to HR"}
        </Button>
      </div>
    </form>
  );
}
