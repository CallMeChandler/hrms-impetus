import "server-only";
import { and, asc, eq, inArray } from "drizzle-orm";
import type { Tx } from "../db";
import { customFieldSections, customFields, customFieldValues, employees, files, type CustomFieldType } from "../db/schema";
import { AuthError, assertCan, can, isSelf, type Ctx } from "../auth/context";
import { audit } from "../lib/audit";
import { UserError } from "../lib/errors";
import { isValidMoney, normalizeMoney, formatINR } from "@/lib/money";
import { formatDate, isValidISODate } from "@/lib/dates";

export type CustomField = typeof customFields.$inferSelect;
export const FIELD_TYPES: { value: CustomFieldType; label: string }[] = [
  { value: "short_text", label: "Short text" },
  { value: "long_text", label: "Long text" },
  { value: "number", label: "Number" },
  { value: "currency", label: "Currency" },
  { value: "date", label: "Date" },
  { value: "email", label: "Email" },
  { value: "phone", label: "Phone" },
  { value: "dropdown", label: "Dropdown" },
  { value: "multi_select", label: "Multiple selection" },
  { value: "checkbox", label: "Checkbox" },
  { value: "file", label: "File upload" },
];
export const VISIBILITY = [
  { value: "everyone", label: "Everyone in the directory" },
  { value: "managers", label: "The employee, their manager and HR" },
  { value: "self_and_hr", label: "The employee and HR" },
  { value: "hr", label: "HR only" },
] as const;

/* ───────────── Definitions ───────────── */

export async function listDefinitions(db: Tx, opts: { includeArchived?: boolean } = {}) {
  const sections = await db.select().from(customFieldSections).orderBy(asc(customFieldSections.sortOrder), asc(customFieldSections.name));
  const fields = await db.select().from(customFields).orderBy(asc(customFields.sortOrder), asc(customFields.label));
  return {
    sections: opts.includeArchived ? sections : sections.filter((s) => !s.archived),
    fields: opts.includeArchived ? fields : fields.filter((f) => !f.archived),
  };
}

function slugKey(label: string) {
  const base = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
  return /^[a-z]/.test(base) ? base : `f_${base || "field"}`;
}

export type FieldInput = {
  id?: string | null;
  label: string;
  type: CustomFieldType;
  sectionId: string | null;
  required: boolean;
  defaultValue: unknown;
  options: string[] | null;
  helpText: string | null;
  visibility: string;
  employeeEditable: boolean;
};

export async function saveField(ctx: Ctx, db: Tx, input: FieldInput) {
  assertCan(ctx, "settings.manage");
  if (!input.label.trim()) throw new UserError("Give the field a label.", { label: "Required" });
  if (!FIELD_TYPES.some((t) => t.value === input.type)) throw new UserError("Choose a field type.");
  if (!VISIBILITY.some((v) => v.value === input.visibility)) throw new UserError("Choose who can see this field.");
  let options: string[] | null = null;
  if (input.type === "dropdown" || input.type === "multi_select") {
    options = [...new Set((input.options ?? []).map((o) => o.trim()).filter(Boolean))];
    if (!options.length) throw new UserError("Add at least one option.", { options: "Required" });
    if (options.length > 100) throw new UserError("A field can have at most 100 options.");
  }
  const def = input.defaultValue === "" || input.defaultValue === undefined ? null : input.defaultValue;
  const defaultValue = def === null ? null : validateValue({ type: input.type, options, label: input.label } as CustomField, def);
  return db.transaction(async (tx) => {
    if (input.id) {
      const cur = await tx.query.customFields.findFirst({ where: eq(customFields.id, input.id) });
      if (!cur) throw new UserError("This field no longer exists.");
      if (cur.type !== input.type) {
        const used = await tx.select({ e: customFieldValues.employeeId }).from(customFieldValues).where(eq(customFieldValues.fieldId, cur.id)).limit(1);
        if (used.length) throw new UserError("This field already has values, so its type can't change. Archive it and create a new field instead.");
      }
      const [row] = await tx
        .update(customFields)
        .set({ label: input.label.trim(), type: input.type, sectionId: input.sectionId, required: input.required, defaultValue, options, helpText: input.helpText, visibility: input.visibility, employeeEditable: input.employeeEditable })
        .where(eq(customFields.id, cur.id))
        .returning();
      await audit(tx, ctx, { action: "custom_field.update", entityType: "custom_field", entityId: cur.id, summary: `Edited employee field "${row.label}"` });
      return row;
    }
    let key = slugKey(input.label);
    const taken = new Set((await tx.select({ k: customFields.key }).from(customFields)).map((r) => r.k));
    for (let i = 2; taken.has(key); i++) key = `${slugKey(input.label)}_${i}`;
    const count = (await tx.select({ id: customFields.id }).from(customFields)).length;
    const [row] = await tx
      .insert(customFields)
      .values({ key, label: input.label.trim(), type: input.type, sectionId: input.sectionId, required: input.required, defaultValue, options, helpText: input.helpText, visibility: input.visibility, employeeEditable: input.employeeEditable, sortOrder: count })
      .returning();
    await audit(tx, ctx, { action: "custom_field.create", entityType: "custom_field", entityId: row.id, summary: `Added employee field "${row.label}"` });
    return row;
  });
}

export async function setFieldArchived(ctx: Ctx, db: Tx, id: string, archived: boolean) {
  assertCan(ctx, "settings.manage");
  const [row] = await db.update(customFields).set({ archived }).where(eq(customFields.id, id)).returning();
  if (!row) throw new UserError("This field no longer exists.");
  await audit(db, ctx, { action: archived ? "custom_field.archive" : "custom_field.restore", entityType: "custom_field", entityId: id, summary: `${archived ? "Archived" : "Restored"} employee field "${row.label}" (values are kept)` });
}

export async function reorderFields(ctx: Ctx, db: Tx, orderedIds: string[]) {
  assertCan(ctx, "settings.manage");
  await db.transaction(async (tx) => {
    for (const [i, id] of orderedIds.entries()) await tx.update(customFields).set({ sortOrder: i }).where(eq(customFields.id, id));
  });
}

export async function saveSection(ctx: Ctx, db: Tx, input: { id?: string | null; name: string; archived?: boolean }) {
  assertCan(ctx, "settings.manage");
  if (!input.name.trim()) throw new UserError("Give the section a name.", { name: "Required" });
  if (input.id) {
    const [row] = await db.update(customFieldSections).set({ name: input.name.trim(), archived: input.archived ?? false }).where(eq(customFieldSections.id, input.id)).returning();
    return row;
  }
  const count = (await db.select({ id: customFieldSections.id }).from(customFieldSections)).length;
  const [row] = await db.insert(customFieldSections).values({ name: input.name.trim(), sortOrder: count }).returning();
  await audit(db, ctx, { action: "custom_field_section.create", entityType: "custom_field_section", entityId: row.id, summary: `Added field section "${row.name}"` });
  return row;
}

export async function reorderSections(ctx: Ctx, db: Tx, orderedIds: string[]) {
  assertCan(ctx, "settings.manage");
  await db.transaction(async (tx) => {
    for (const [i, id] of orderedIds.entries()) await tx.update(customFieldSections).set({ sortOrder: i }).where(eq(customFieldSections.id, id));
  });
}

/* ───────────── Values ───────────── */

/** Who may see a field's value for a given employee. */
export function canSeeField(ctx: Ctx, field: Pick<CustomField, "visibility">, emp: { id: string; branchId: string; reportingManagerId: string | null }) {
  if (can(ctx, "employees.view", emp.branchId)) return true;
  switch (field.visibility) {
    case "everyone":
      return true;
    case "managers":
      return isSelf(ctx, emp.id) || (!!ctx.user.employeeId && emp.reportingManagerId === ctx.user.employeeId);
    case "self_and_hr":
      return isSelf(ctx, emp.id);
    default:
      return false;
  }
}

export function canEditField(ctx: Ctx, field: Pick<CustomField, "employeeEditable">, emp: { id: string; branchId: string }) {
  if (can(ctx, "employees.edit", emp.branchId)) return true;
  return isSelf(ctx, emp.id) && field.employeeEditable;
}

export function validateValue(field: Pick<CustomField, "type" | "options" | "label">, raw: unknown): unknown {
  if (raw === null || raw === undefined || raw === "" || (Array.isArray(raw) && raw.length === 0)) return null;
  const bad = (msg: string): never => {
    throw new UserError(`${field.label}: ${msg}`);
  };
  switch (field.type) {
    case "short_text": {
      const s = String(raw).trim();
      if (s.length > 200) bad("keep it under 200 characters.");
      return s || null;
    }
    case "long_text": {
      const s = String(raw).trim();
      if (s.length > 5000) bad("keep it under 5,000 characters.");
      return s || null;
    }
    case "number": {
      const n = Number(String(raw).replace(/,/g, ""));
      if (!Number.isFinite(n)) bad("enter a number.");
      return n;
    }
    case "currency": {
      const s = String(raw).replace(/[,₹\s]/g, "");
      if (!isValidMoney(s)) bad("enter an amount like 12500 or 12500.50.");
      return normalizeMoney(s);
    }
    case "date": {
      const s = String(raw);
      if (!isValidISODate(s)) bad("choose a valid date.");
      return s;
    }
    case "email": {
      const s = String(raw).trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)) bad("enter a valid email address.");
      return s;
    }
    case "phone": {
      const s = String(raw).trim();
      if (!/^\+?[0-9 ()-]{7,20}$/.test(s)) bad("enter a valid phone number.");
      return s;
    }
    case "dropdown": {
      const s = String(raw);
      if (!field.options?.includes(s)) bad("choose one of the listed options.");
      return s;
    }
    case "multi_select": {
      const arr = (Array.isArray(raw) ? raw : [raw]).map(String);
      if (arr.some((v) => !field.options?.includes(v))) bad("choose from the listed options.");
      return [...new Set(arr)];
    }
    case "checkbox":
      return raw === true || raw === "true" || raw === "on";
    case "file": {
      const s = String(raw);
      if (!/^[0-9a-f-]{36}$/i.test(s)) bad("upload a file.");
      return s;
    }
  }
}

export function displayValue(field: Pick<CustomField, "type">, v: unknown): string {
  if (v === null || v === undefined) return "";
  switch (field.type) {
    case "currency":
      return formatINR(String(v), { symbol: true });
    case "date":
      return formatDate(String(v));
    case "multi_select":
      return Array.isArray(v) ? v.join(", ") : String(v);
    case "checkbox":
      return v ? "Yes" : "No";
    case "file":
      return "File";
    default:
      return String(v);
  }
}

/** The fields of one employee that the viewer can see, grouped by section. */
export async function fieldsForEmployee(ctx: Ctx, db: Tx, employeeId: string) {
  const emp = await db.query.employees.findFirst({ where: eq(employees.id, employeeId) });
  if (!emp) throw new UserError("This employee no longer exists.");
  const { sections, fields } = await listDefinitions(db);
  const values = await db.select().from(customFieldValues).where(eq(customFieldValues.employeeId, employeeId));
  const byField = new Map(values.map((v) => [v.fieldId, v.value]));
  const fileIds = values.filter((v) => typeof v.value === "string" && /^[0-9a-f-]{36}$/i.test(v.value as string)).map((v) => v.value as string);
  const fileRows = fileIds.length ? await db.select({ id: files.id, name: files.originalName }).from(files).where(inArray(files.id, fileIds)) : [];
  const fileNames = new Map(fileRows.map((f) => [f.id, f.name]));
  const visible = fields
    .filter((f) => canSeeField(ctx, f, emp))
    .map((f) => {
      const value = byField.has(f.id) ? byField.get(f.id) : null;
      return {
        field: f,
        value,
        display: f.type === "file" && typeof value === "string" ? fileNames.get(value) ?? "File" : displayValue(f, value),
        editable: canEditField(ctx, f, emp),
      };
    });
  const grouped = [
    ...sections.map((s) => ({ section: s, items: visible.filter((v) => v.field.sectionId === s.id) })),
    { section: null, items: visible.filter((v) => !v.field.sectionId || !sections.some((s) => s.id === v.field.sectionId)) },
  ].filter((g) => g.items.length);
  return grouped;
}

/** Write custom values. Each field is checked for edit rights; required fields can't be cleared. */
export async function saveFieldValues(ctx: Ctx, db: Tx, employeeId: string, values: Record<string, unknown>, opts: { creating?: boolean } = {}) {
  const emp = await db.query.employees.findFirst({ where: eq(employees.id, employeeId) });
  if (!emp) throw new UserError("This employee no longer exists.");
  const { fields } = await listDefinitions(db);
  const byId = new Map(fields.map((f) => [f.id, f]));
  const changes: string[] = [];
  for (const [fieldId, raw] of Object.entries(values)) {
    const field = byId.get(fieldId);
    if (!field) continue;
    if (!canEditField(ctx, field, emp)) throw new AuthError(`You can't edit ${field.label}.`);
    const v = validateValue(field, raw);
    if (field.required && v === null && !opts.creating) throw new UserError(`${field.label} is required.`);
    if (field.type === "file" && typeof v === "string") {
      const f = await db.query.files.findFirst({ where: eq(files.id, v) });
      if (!f || (f.uploadedBy !== ctx.user.id && !can(ctx, "employees.edit", emp.branchId))) throw new AuthError("That file can't be attached.");
    }
    await db
      .insert(customFieldValues)
      .values({ employeeId, fieldId, value: v, updatedBy: ctx.user.id })
      .onConflictDoUpdate({ target: [customFieldValues.employeeId, customFieldValues.fieldId], set: { value: v, updatedBy: ctx.user.id, updatedAt: new Date() } });
    changes.push(field.label);
  }
  if (opts.creating) {
    for (const f of fields) {
      if (f.required && !(f.id in values) && f.defaultValue === null) throw new UserError(`${f.label} is required.`);
      if (!(f.id in values) && f.defaultValue !== null) {
        await db.insert(customFieldValues).values({ employeeId, fieldId: f.id, value: f.defaultValue, updatedBy: ctx.user.id }).onConflictDoNothing();
      }
    }
  }
  if (changes.length && !opts.creating) {
    await audit(db, ctx, { action: "employee.custom_fields", entityType: "employee", entityId: employeeId, summary: `Updated ${changes.join(", ")} for ${emp.fullName}` });
  }
}

/** For document placeholders: {{custom.key}} with display values. */
export async function customFieldVars(db: Tx, employeeId: string): Promise<Record<string, string | null>> {
  const rows = await db
    .select({ key: customFields.key, type: customFields.type, value: customFieldValues.value })
    .from(customFields)
    .leftJoin(customFieldValues, and(eq(customFieldValues.fieldId, customFields.id), eq(customFieldValues.employeeId, employeeId)))
    .where(eq(customFields.archived, false));
  const out: Record<string, string | null> = {};
  for (const r of rows) if (r.type !== "file") out[`custom.${r.key}`] = r.value === null || r.value === undefined ? null : displayValue({ type: r.type }, r.value);
  return out;
}
