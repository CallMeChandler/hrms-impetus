import "server-only";
import { asc, eq } from "drizzle-orm";
import type { Tx } from "../db";
import { branches, departments, designations, employmentTypes } from "../db/schema";
import { assertCan, assertElevated, type Ctx } from "../auth/context";
import { audit } from "../lib/audit";
import { UserError } from "../lib/errors";
import { getSetting, putSetting, type Settings } from "./settings";

/* ───────────── Company settings ───────────── */

export async function saveCompany(ctx: Ctx, db: Tx, input: Settings["company"]) {
  assertCan(ctx, "settings.manage");
  if (!input.name.trim() || !input.displayName.trim()) throw new UserError("Company name is required.");
  const before = await getSetting(db, "company");
  await putSetting(db, "company", input, ctx.user.id);
  const changed = (Object.keys(input) as (keyof typeof input)[]).filter((k) => input[k] !== before[k]);
  await audit(db, ctx, { action: "settings.company", entityType: "settings", entityId: null, summary: `Changed company details: ${changed.join(", ") || "no changes"}`, metadata: { before, after: input } });
}

/** Turning modules on or off changes what everyone can use, so it is a Superadmin action with step-up. */
export async function saveModules(ctx: Ctx, db: Tx, input: Settings["modules"]) {
  assertElevated(ctx);
  const before = await getSetting(db, "modules");
  await putSetting(db, "modules", input, ctx.user.id);
  const changed = (Object.keys(input) as (keyof typeof input)[]).filter((k) => input[k] !== before[k]).map((k) => `${k} ${input[k] ? "on" : "off"}`);
  await audit(db, ctx, { action: "settings.modules", entityType: "settings", entityId: null, summary: `Modules changed: ${changed.join(", ") || "no changes"}` });
}

export async function savePolicy<K extends "mail" | "leave" | "attendance" | "documents">(ctx: Ctx, db: Tx, key: K, value: Settings[K]) {
  const perm = key === "leave" ? "leave.manage" : key === "attendance" ? "attendance.edit" : "settings.manage";
  assertCan(ctx, perm);
  const before = await getSetting(db, key);
  await putSetting(db, key, value, ctx.user.id);
  await audit(db, ctx, { action: `settings.${key}`, entityType: "settings", entityId: null, summary: `Changed ${key} settings`, metadata: { before, after: value } });
}

/* ───────────── Branches ───────────── */

export async function listBranches(db: Tx) {
  return db.select().from(branches).orderBy(asc(branches.name));
}

export type BranchInput = {
  id?: string | null;
  code: string;
  name: string;
  city: string;
  address: string | null;
  workingDays: number[];
  officeStart: string;
  officeEnd: string;
  graceMinutes: number;
};

export async function saveBranch(ctx: Ctx, db: Tx, input: BranchInput) {
  assertCan(ctx, "settings.manage");
  if (!/^[A-Z]{2,5}$/.test(input.code)) throw new UserError("Use a short code of 2 to 5 capital letters, like DEL.", { code: "Like DEL or BLR" });
  if (!input.workingDays.length) throw new UserError("Choose at least one working day.");
  if (input.officeEnd <= input.officeStart) throw new UserError("Office end must be after the start.", { officeEnd: "After the start time" });
  const values = { ...input, id: undefined, workingDays: [...new Set(input.workingDays)].filter((d) => d >= 0 && d <= 6).sort() };
  if (input.id) {
    const [row] = await db.update(branches).set(values).where(eq(branches.id, input.id)).returning();
    if (!row) throw new UserError("This office no longer exists.");
    await audit(db, ctx, { action: "settings.branch", entityType: "branch", entityId: row.id, summary: `Updated the ${row.name} office`, metadata: values });
    return row;
  }
  const [row] = await db.insert(branches).values(values).returning();
  await audit(db, ctx, { action: "settings.branch", entityType: "branch", entityId: row.id, summary: `Added the ${row.name} office` });
  return row;
}

/* ───────────── Simple lists ───────────── */

const LISTS = { departments, designations, employmentTypes } as const;
export type ListKey = keyof typeof LISTS;
const LIST_LABEL: Record<ListKey, string> = { departments: "department", designations: "designation", employmentTypes: "employment type" };

export async function allLists(db: Tx) {
  const [d, g, t] = await Promise.all([
    db.select().from(departments).orderBy(asc(departments.name)),
    db.select().from(designations).orderBy(asc(designations.name)),
    db.select().from(employmentTypes).orderBy(asc(employmentTypes.name)),
  ]);
  return { departments: d, designations: g, employmentTypes: t };
}

export async function saveListItem(ctx: Ctx, db: Tx, list: ListKey, input: { id?: string | null; name: string; archived?: boolean }) {
  assertCan(ctx, "employees.manage");
  const table = LISTS[list];
  const name = input.name.trim();
  if (!name) throw new UserError("Enter a name.", { name: "Required" });
  const dupe = (await db.select().from(table)).find((r) => r.name.toLowerCase() === name.toLowerCase() && r.id !== input.id);
  if (dupe) throw new UserError(`That ${LIST_LABEL[list]} already exists.`, { name: "Already exists" });
  if (input.id) {
    await db.update(table).set({ name, archived: input.archived ?? false }).where(eq(table.id, input.id));
  } else {
    await db.insert(table).values({ name });
  }
  await audit(db, ctx, { action: `settings.${list}`, entityType: list, entityId: input.id ?? null, summary: `${input.id ? (input.archived ? "Archived" : "Renamed") : "Added"} ${LIST_LABEL[list]} "${name}"` });
}
