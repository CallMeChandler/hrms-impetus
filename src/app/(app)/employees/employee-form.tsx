"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/primitives";
import { Checkbox, Field, Input, Select, Switch, Textarea } from "@/components/ui/form";
import { FileUpload, type Uploaded } from "@/components/ui/file-upload";
import { CustomFieldInput, type FieldDef } from "@/components/custom-field-input";
import { useAction } from "@/components/ui/use-action";
import { createEmployeeAction, suggestCodeAction, updateEmployeeAction } from "./actions";

type Option = { id: string; name: string };
export type EmployeeFormValues = {
  employeeCode: string;
  fullName: string;
  officialEmail: string;
  personalEmail: string;
  phone: string;
  dateOfBirth: string;
  joiningDate: string;
  departmentId: string;
  designationId: string;
  employmentTypeId: string;
  reportingManagerId: string;
  branchId: string;
  address: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  emergencyContactRelation: string;
  photo: Uploaded | null;
  sensitive: {
    bankName: string;
    bankAccountName: string;
    bankAccountNumber: string;
    bankIfsc: string;
    pan: string;
    aadhaar: string;
    uan: string;
    esicNumber: string;
    annualCtc: string;
  };
};

export const EMPTY_SENSITIVE = { bankName: "", bankAccountName: "", bankAccountNumber: "", bankIfsc: "", pan: "", aadhaar: "", uan: "", esicNumber: "", annualCtc: "" };

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <Card className="grid gap-6 p-5 md:grid-cols-[220px_1fr] md:p-6">
      <div>
        <h2 className="text-[14.5px] font-semibold text-ink-900">{title}</h2>
        {description && <p className="mt-1 text-[12.5px] leading-relaxed text-ink-500">{description}</p>}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </Card>
  );
}

export function EmployeeForm({
  mode,
  employeeId,
  initial,
  lookups,
  managers,
  roles,
  customFields,
  canSensitive,
  canAssignRoles,
}: {
  mode: "create" | "edit";
  employeeId?: string;
  initial: EmployeeFormValues;
  lookups: { branches: (Option & { code: string })[]; departments: Option[]; designations: Option[]; employmentTypes: Option[] };
  managers: { id: string; fullName: string; employeeCode: string }[];
  roles: { id: string; name: string; key: string; description: string | null }[];
  customFields: FieldDef[];
  canSensitive: boolean;
  canAssignRoles: boolean;
}) {
  const router = useRouter();
  const [v, setV] = React.useState(initial);
  const [roleIds, setRoleIds] = React.useState<string[]>([]);
  const [createAccount, setCreateAccount] = React.useState(true);
  const [custom, setCustom] = React.useState<Record<string, unknown>>(() => Object.fromEntries(customFields.filter((f) => f.defaultValue !== null && f.defaultValue !== undefined).map((f) => [f.id, f.defaultValue])));
  const [codeTouched, setCodeTouched] = React.useState(mode === "edit");
  const create = useAction(createEmployeeAction, { onSuccess: (d) => router.push(`/employees/${d.id}`), refresh: false });
  const update = useAction(updateEmployeeAction, { onSuccess: () => router.push(`/employees/${employeeId}`) });
  const suggest = useAction(suggestCodeAction, { refresh: false });
  const errs = mode === "create" ? create.fieldErrors : update.fieldErrors;
  const set = <K extends keyof EmployeeFormValues>(k: K, val: EmployeeFormValues[K]) => setV((s) => ({ ...s, [k]: val }));
  const setS = (k: keyof EmployeeFormValues["sensitive"], val: string) => setV((s) => ({ ...s, sensitive: { ...s.sensitive, [k]: val } }));

  const suggestRun = suggest.run;
  React.useEffect(() => {
    if (mode !== "create" || codeTouched || !v.branchId) return;
    suggestRun({ branchId: v.branchId }).then((r) => {
      if (r.ok && typeof r.data === "string") setV((s) => ({ ...s, employeeCode: r.data as string }));
    });
  }, [v.branchId, codeTouched, mode, suggestRun]);

  const payload = () => ({
    employeeCode: v.employeeCode,
    fullName: v.fullName,
    officialEmail: v.officialEmail,
    personalEmail: v.personalEmail,
    phone: v.phone,
    dateOfBirth: v.dateOfBirth,
    joiningDate: v.joiningDate,
    departmentId: v.departmentId,
    designationId: v.designationId,
    employmentTypeId: v.employmentTypeId,
    reportingManagerId: v.reportingManagerId,
    branchId: v.branchId,
    address: v.address,
    emergencyContactName: v.emergencyContactName,
    emergencyContactPhone: v.emergencyContactPhone,
    emergencyContactRelation: v.emergencyContactRelation,
    photoFileId: v.photo?.id ?? "",
    ...(canSensitive ? { sensitive: v.sensitive } : {}),
  });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === "create") create.run({ ...payload(), roleIds, createAccount, custom });
    else update.run({ id: employeeId!, data: payload() });
  };

  const err = (k: string) => errs[k] ?? errs[`data.${k}`];
  const pending = create.pending || update.pending;
  const customRequired = customFields.filter((f) => f.required);

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <Section title="Basics" description="Used across the portal, on salary slips and on letters.">
        <Field label="Full name" htmlFor="fullName" required error={err("fullName")} className="sm:col-span-2">
          <Input id="fullName" value={v.fullName} onChange={(e) => set("fullName", e.target.value)} autoComplete="off" aria-invalid={!!err("fullName")} />
        </Field>
        <Field label="Official email" htmlFor="officialEmail" required error={err("officialEmail")} hint="They'll sign in with this address.">
          <Input id="officialEmail" type="email" value={v.officialEmail} onChange={(e) => set("officialEmail", e.target.value)} placeholder="name@impetus-research.com" autoComplete="off" aria-invalid={!!err("officialEmail")} />
        </Field>
        <Field label="Branch" htmlFor="branchId" required error={err("branchId")}>
          <Select id="branchId" value={v.branchId} onChange={(e) => set("branchId", e.target.value)} aria-invalid={!!err("branchId")}>
            <option value="">Choose a branch</option>
            {lookups.branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Employee ID" htmlFor="employeeCode" error={err("employeeCode")} hint={mode === "create" ? "Suggested from the branch. You can change it." : undefined}>
          <Input
            id="employeeCode"
            value={v.employeeCode}
            onChange={(e) => {
              setCodeTouched(true);
              set("employeeCode", e.target.value);
            }}
            className="tnum"
          />
        </Field>
        <Field label="Joining date" htmlFor="joiningDate" required error={err("joiningDate")}>
          <Input id="joiningDate" type="date" value={v.joiningDate} onChange={(e) => set("joiningDate", e.target.value)} aria-invalid={!!err("joiningDate")} />
        </Field>
        <Field label="Photo" className="sm:col-span-2">
          <FileUpload category="photo" accept="image/jpeg,image/png,image/webp" value={v.photo ? [v.photo] : []} onChange={(f) => set("photo", f[0] ?? null)} hint="JPG or PNG, square works best." />
        </Field>
      </Section>

      <Section title="Job" description="Where they sit in the company.">
        <Field label="Department" htmlFor="departmentId">
          <Select id="departmentId" value={v.departmentId} onChange={(e) => set("departmentId", e.target.value)}>
            <option value="">None</option>
            {lookups.departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Designation" htmlFor="designationId">
          <Select id="designationId" value={v.designationId} onChange={(e) => set("designationId", e.target.value)}>
            <option value="">None</option>
            {lookups.designations.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Employment type" htmlFor="employmentTypeId">
          <Select id="employmentTypeId" value={v.employmentTypeId} onChange={(e) => set("employmentTypeId", e.target.value)}>
            <option value="">None</option>
            {lookups.employmentTypes.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Reporting manager" htmlFor="reportingManagerId" error={err("reportingManagerId")}>
          <Select id="reportingManagerId" value={v.reportingManagerId} onChange={(e) => set("reportingManagerId", e.target.value)}>
            <option value="">None</option>
            {managers
              .filter((m) => m.id !== employeeId)
              .map((m) => (
                <option key={m.id} value={m.id}>
                  {m.fullName} ({m.employeeCode})
                </option>
              ))}
          </Select>
        </Field>
      </Section>

      <Section title="Personal" description="Visible to the employee and HR only.">
        <Field label="Personal email" htmlFor="personalEmail" error={err("personalEmail")}>
          <Input id="personalEmail" type="email" value={v.personalEmail} onChange={(e) => set("personalEmail", e.target.value)} />
        </Field>
        <Field label="Phone" htmlFor="phone" error={err("phone")}>
          <Input id="phone" type="tel" value={v.phone} onChange={(e) => set("phone", e.target.value)} />
        </Field>
        <Field label="Date of birth" htmlFor="dateOfBirth" error={err("dateOfBirth")}>
          <Input id="dateOfBirth" type="date" value={v.dateOfBirth} onChange={(e) => set("dateOfBirth", e.target.value)} />
        </Field>
        <Field label="Address" htmlFor="address" className="sm:col-span-2">
          <Textarea id="address" value={v.address} onChange={(e) => set("address", e.target.value)} rows={2} className="min-h-[64px]" />
        </Field>
        <Field label="Emergency contact" htmlFor="emergencyContactName">
          <Input id="emergencyContactName" value={v.emergencyContactName} onChange={(e) => set("emergencyContactName", e.target.value)} placeholder="Name" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Relation" htmlFor="emergencyContactRelation">
            <Input id="emergencyContactRelation" value={v.emergencyContactRelation} onChange={(e) => set("emergencyContactRelation", e.target.value)} />
          </Field>
          <Field label="Their phone" htmlFor="emergencyContactPhone" error={err("emergencyContactPhone")}>
            <Input id="emergencyContactPhone" type="tel" value={v.emergencyContactPhone} onChange={(e) => set("emergencyContactPhone", e.target.value)} />
          </Field>
        </div>
      </Section>

      {canSensitive && (
        <Section title="Bank and statutory" description="Stored encrypted. Only people with access to sensitive details can see these.">
          <Field label="Bank name" htmlFor="bankName">
            <Input id="bankName" value={v.sensitive.bankName} onChange={(e) => setS("bankName", e.target.value)} />
          </Field>
          <Field label="Account holder name" htmlFor="bankAccountName">
            <Input id="bankAccountName" value={v.sensitive.bankAccountName} onChange={(e) => setS("bankAccountName", e.target.value)} />
          </Field>
          <Field label="Account number" htmlFor="bankAccountNumber" error={err("sensitive.bankAccountNumber")}>
            <Input id="bankAccountNumber" inputMode="numeric" value={v.sensitive.bankAccountNumber} onChange={(e) => setS("bankAccountNumber", e.target.value)} className="tnum" autoComplete="off" />
          </Field>
          <Field label="IFSC" htmlFor="bankIfsc" error={err("sensitive.bankIfsc")}>
            <Input id="bankIfsc" value={v.sensitive.bankIfsc} onChange={(e) => setS("bankIfsc", e.target.value.toUpperCase())} className="uppercase" autoComplete="off" />
          </Field>
          <Field label="PAN" htmlFor="pan" error={err("sensitive.pan")}>
            <Input id="pan" value={v.sensitive.pan} onChange={(e) => setS("pan", e.target.value.toUpperCase())} className="uppercase" autoComplete="off" />
          </Field>
          <Field label="Aadhaar" htmlFor="aadhaar" error={err("sensitive.aadhaar")}>
            <Input id="aadhaar" inputMode="numeric" value={v.sensitive.aadhaar} onChange={(e) => setS("aadhaar", e.target.value)} autoComplete="off" />
          </Field>
          <Field label="UAN" htmlFor="uan">
            <Input id="uan" value={v.sensitive.uan} onChange={(e) => setS("uan", e.target.value)} />
          </Field>
          <Field label="ESIC number" htmlFor="esicNumber">
            <Input id="esicNumber" value={v.sensitive.esicNumber} onChange={(e) => setS("esicNumber", e.target.value)} />
          </Field>
          <Field label="Annual CTC" htmlFor="annualCtc" error={err("sensitive.annualCtc")}>
            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[13.5px] text-ink-500">₹</span>
              <Input id="annualCtc" inputMode="decimal" value={v.sensitive.annualCtc} onChange={(e) => setS("annualCtc", e.target.value)} className="tnum pl-7" />
            </div>
          </Field>
        </Section>
      )}

      {mode === "create" && customFields.length > 0 && (
        <Section title="More details" description={customRequired.length ? "Fields your company added. Starred ones are required." : "Fields your company added."}>
          {customFields.map((f) => (
            <div key={f.id} className={f.type === "long_text" || f.type === "multi_select" || f.type === "file" ? "sm:col-span-2" : undefined}>
              <CustomFieldInput field={f} value={custom[f.id]} onChange={(val) => setCustom((c) => ({ ...c, [f.id]: val }))} />
            </div>
          ))}
        </Section>
      )}

      {mode === "create" && (
        <Section title="Portal access" description="Everyone gets the Employee role. Add more if this person helps run HR.">
          <div className="sm:col-span-2">
            <Switch checked={createAccount} onCheckedChange={setCreateAccount} label="Allow sign-in now" description="They can sign in with a one-time code sent to their official email. Turn this off to add them before their joining date." />
          </div>
          {canAssignRoles && roles.filter((r) => r.key !== "employee").length > 0 && (
            <fieldset className="flex flex-col gap-2.5 sm:col-span-2">
              <legend className="mb-1 text-[13px] font-medium text-ink-800">Additional roles</legend>
              {roles
                .filter((r) => r.key !== "employee")
                .map((r) => (
                  <label key={r.id} className="flex cursor-pointer items-start gap-2.5 rounded-[10px] border border-ink-200 px-3 py-2.5 hover:border-ink-300">
                    <Checkbox className="mt-0.5" checked={roleIds.includes(r.id)} onChange={(e) => setRoleIds((ids) => (e.target.checked ? [...ids, r.id] : ids.filter((x) => x !== r.id)))} />
                    <span>
                      <span className="block text-[13.5px] font-medium text-ink-900">{r.name}</span>
                      {r.description && <span className="block text-[12.5px] text-ink-500">{r.description}</span>}
                    </span>
                  </label>
                ))}
            </fieldset>
          )}
        </Section>
      )}

      <div className="sticky bottom-3 z-10 flex justify-end gap-2 rounded-[20px] border border-ink-200 bg-white/90 p-2.5 shadow-[var(--shadow-pop)] [-webkit-backdrop-filter:blur(14px)] [backdrop-filter:blur(14px)]">
        <Button type="button" variant="secondary" onClick={() => router.back()}>
          Cancel
        </Button>
        <Button type="submit" loading={pending}>
          {mode === "create" ? "Add employee" : "Save changes"}
        </Button>
      </div>
    </form>
  );
}
