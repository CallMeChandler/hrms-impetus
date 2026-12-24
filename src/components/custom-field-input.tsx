"use client";
import * as React from "react";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/form";
import { FileUpload, type Uploaded } from "@/components/ui/file-upload";

export type FieldDef = {
  id: string;
  label: string;
  type: string;
  required: boolean;
  options: string[] | null;
  helpText: string | null;
  defaultValue?: unknown;
};

export function CustomFieldInput({
  field,
  value,
  onChange,
  fileName,
  error,
  disabled,
}: {
  field: FieldDef;
  value: unknown;
  onChange: (v: unknown) => void;
  fileName?: string;
  error?: string;
  disabled?: boolean;
}) {
  const id = `cf-${field.id}`;
  const str = value === null || value === undefined ? "" : String(value);
  let control: React.ReactNode;
  switch (field.type) {
    case "long_text":
      control = <Textarea id={id} value={str} onChange={(e) => onChange(e.target.value)} disabled={disabled} aria-invalid={!!error} />;
      break;
    case "number":
      control = <Input id={id} inputMode="decimal" value={str} onChange={(e) => onChange(e.target.value)} disabled={disabled} aria-invalid={!!error} />;
      break;
    case "currency":
      control = (
        <div className="relative">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[13.5px] text-ink-500">₹</span>
          <Input id={id} inputMode="decimal" value={str} onChange={(e) => onChange(e.target.value)} className="pl-7" disabled={disabled} aria-invalid={!!error} />
        </div>
      );
      break;
    case "date":
      control = <Input id={id} type="date" value={str} onChange={(e) => onChange(e.target.value)} disabled={disabled} aria-invalid={!!error} />;
      break;
    case "email":
      control = <Input id={id} type="email" value={str} onChange={(e) => onChange(e.target.value)} disabled={disabled} aria-invalid={!!error} />;
      break;
    case "phone":
      control = <Input id={id} type="tel" value={str} onChange={(e) => onChange(e.target.value)} disabled={disabled} aria-invalid={!!error} />;
      break;
    case "dropdown":
      control = (
        <Select id={id} value={str} onChange={(e) => onChange(e.target.value)} disabled={disabled} aria-invalid={!!error}>
          <option value="">Choose</option>
          {(field.options ?? []).map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </Select>
      );
      break;
    case "multi_select": {
      const arr = Array.isArray(value) ? (value as string[]) : [];
      control = (
        <div className="flex flex-wrap gap-x-4 gap-y-2 pt-1">
          {(field.options ?? []).map((o) => (
            <Checkbox
              key={o}
              label={o}
              checked={arr.includes(o)}
              disabled={disabled}
              onChange={(e) => onChange(e.target.checked ? [...arr, o] : arr.filter((x) => x !== o))}
            />
          ))}
        </div>
      );
      break;
    }
    case "checkbox":
      control = <Checkbox id={id} label="Yes" checked={value === true} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />;
      break;
    case "file": {
      const files: Uploaded[] = typeof value === "string" && value ? [{ id: value, name: fileName ?? "Attached file", size: 0, mimeType: "" }] : [];
      control = <FileUpload category="employee_document" value={files} onChange={(f) => onChange(f[0]?.id ?? null)} disabled={disabled} />;
      break;
    }
    default:
      control = <Input id={id} value={str} onChange={(e) => onChange(e.target.value)} disabled={disabled} aria-invalid={!!error} />;
  }
  return (
    <Field label={field.label} htmlFor={id} hint={field.helpText ?? undefined} required={field.required} error={error}>
      {control}
    </Field>
  );
}
