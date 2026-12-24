"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, Notice } from "@/components/ui/primitives";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { useAction } from "@/components/ui/use-action";
import { extractInputs, inputLabel } from "@/lib/template-vars";
import * as A from "../actions";

type Tpl = { id: string; name: string; typeLabel: string; subject: string | null; body: string };

export function NewDocument({
  employees,
  templates,
  initial,
}: {
  employees: { id: string; label: string }[];
  templates: Tpl[];
  initial: { employeeId: string; templateId: string; issueDate: string; requestId: string | null };
}) {
  const router = useRouter();
  const [employeeId, setEmployeeId] = React.useState(initial.employeeId);
  const [templateId, setTemplateId] = React.useState(initial.templateId);
  const [issueDate, setIssueDate] = React.useState(initial.issueDate);
  const [inputs, setInputs] = React.useState<Record<string, string>>({});
  const create = useAction(A.createDocAction, { refresh: false, onSuccess: (d) => router.push(`/documents/${d.id}`) });
  const tpl = templates.find((t) => t.id === templateId);
  const keys = tpl ? extractInputs(tpl.subject, tpl.body) : [];
  const groups = [...new Set(templates.map((t) => t.typeLabel))];
  const long = (k: string) => /(terms|responsibilit|details|text|paragraph|body|note)/i.test(k);

  return (
    <Card className="max-w-3xl p-6">
      {initial.requestId && (
        <div className="mb-5">
          <Notice>This document answers an employee&apos;s request. Issuing it marks the request as done and lets them know.</Notice>
        </div>
      )}
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Employee" htmlFor="nd-e" className="sm:col-span-2">
          <Select id="nd-e" value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
            <option value="">Choose an employee</option>
            {employees.map((e) => (
              <option key={e.id} value={e.id}>
                {e.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Template" htmlFor="nd-t">
          <Select id="nd-t" value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
            <option value="">Choose a template</option>
            {groups.map((g) => (
              <optgroup key={g} label={g}>
                {templates
                  .filter((t) => t.typeLabel === g)
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
              </optgroup>
            ))}
          </Select>
        </Field>
        <Field label="Dated" htmlFor="nd-d">
          <Input id="nd-d" type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} />
        </Field>
        {keys.length > 0 && (
          <div className="flex flex-col gap-4 border-t border-ink-100 pt-5 sm:col-span-2">
            <p className="text-[13px] text-ink-600">This template needs a few details that aren&apos;t on the employee&apos;s profile.</p>
            {keys.map((k) => (
              <Field key={k} label={inputLabel(k)} htmlFor={`nd-in-${k}`}>
                {long(k) ? (
                  <Textarea id={`nd-in-${k}`} value={inputs[k] ?? ""} onChange={(e) => setInputs((s) => ({ ...s, [k]: e.target.value }))} rows={3} />
                ) : (
                  <Input id={`nd-in-${k}`} value={inputs[k] ?? ""} onChange={(e) => setInputs((s) => ({ ...s, [k]: e.target.value }))} />
                )}
              </Field>
            ))}
          </div>
        )}
      </div>
      <div className="mt-6 flex justify-end">
        <Button disabled={!employeeId || !templateId} loading={create.pending} onClick={() => create.run({ employeeId, templateId, issueDate, inputs, requestId: initial.requestId })}>
          Create draft
        </Button>
      </div>
    </Card>
  );
}
