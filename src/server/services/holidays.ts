import "server-only";
import { and, asc, eq, gte, inArray, lte } from "drizzle-orm";
import type { Tx } from "../db";
import { branches, holidayBranches, holidays } from "../db/schema";
import { parseHolidayWorkbook, type ParsedHoliday } from "./holiday-import";
import { assertCan, type Ctx } from "../auth/context";
import { audit } from "../lib/audit";
import { UserError } from "../lib/errors";
import { isValidISODate } from "@/lib/dates";

export type HolidayRow = {
  id: string;
  date: string;
  name: string;
  type: string | null;
  description: string | null;
  reviewNote: string | null;
  branchIds: string[];
};

export async function listHolidays(db: Tx, opts: { from: string; to: string; branchId?: string | null }): Promise<HolidayRow[]> {
  const rows = await db
    .select({ h: holidays, branchId: holidayBranches.branchId })
    .from(holidays)
    .leftJoin(holidayBranches, eq(holidayBranches.holidayId, holidays.id))
    .where(and(gte(holidays.date, opts.from), lte(holidays.date, opts.to)))
    .orderBy(asc(holidays.date));
  const map = new Map<string, HolidayRow>();
  for (const r of rows) {
    const cur = map.get(r.h.id) ?? {
      id: r.h.id,
      date: r.h.date,
      name: r.h.name,
      type: r.h.type,
      description: r.h.description,
      reviewNote: r.h.reviewNote,
      branchIds: [],
    };
    if (r.branchId) cur.branchIds.push(r.branchId);
    map.set(r.h.id, cur);
  }
  const all = [...map.values()];
  return opts.branchId ? all.filter((h) => h.branchIds.includes(opts.branchId!)) : all;
}

/** Holiday dates for one branch in a range: used by leave and attendance calculations. */
export async function holidayDatesForBranch(db: Tx, branchId: string, from: string, to: string): Promise<Map<string, string>> {
  const rows = await db
    .select({ date: holidays.date, name: holidays.name })
    .from(holidays)
    .innerJoin(holidayBranches, eq(holidayBranches.holidayId, holidays.id))
    .where(and(eq(holidayBranches.branchId, branchId), gte(holidays.date, from), lte(holidays.date, to)));
  return new Map(rows.map((r) => [r.date, r.name]));
}

async function branchCodeMap(db: Tx) {
  const all = await db.select().from(branches);
  return new Map(all.map((b) => [b.code, b.id]));
}

export type ImportRow = {
  date: string;
  name: string;
  type: string | null;
  branchCodes: string[];
  reviewNote: string | null;
};

/** Inserts rows; existing (same date + name) holidays get their branch mapping updated. */
async function commitRows(db: Tx, rows: ImportRow[], userId: string | null) {
  const codes = await branchCodeMap(db);
  let created = 0;
  let updated = 0;
  for (const r of rows) {
    const existing = await db.query.holidays.findFirst({ where: and(eq(holidays.date, r.date), eq(holidays.name, r.name)) });
    let id: string;
    if (existing) {
      id = existing.id;
      await db
        .update(holidays)
        .set({ type: r.type, reviewNote: r.reviewNote, updatedAt: new Date() })
        .where(eq(holidays.id, id));
      await db.delete(holidayBranches).where(eq(holidayBranches.holidayId, id));
      updated++;
    } else {
      const [h] = await db
        .insert(holidays)
        .values({ date: r.date, name: r.name, type: r.type, reviewNote: r.reviewNote, createdBy: userId })
        .returning();
      id = h.id;
      created++;
    }
    const ids = r.branchCodes.map((c) => codes.get(c)).filter(Boolean) as string[];
    if (ids.length) await db.insert(holidayBranches).values(ids.map((branchId) => ({ holidayId: id, branchId })));
  }
  return { created, updated };
}

function toImportRow(p: ParsedHoliday): ImportRow {
  return {
    date: p.date!,
    name: p.name,
    type: p.type,
    branchCodes: Object.entries(p.branches)
      .filter(([, v]) => v === true)
      .map(([k]) => k),
    reviewNote: p.warnings.filter((w) => !w.includes("which branch")).join(" ") || null,
  };
}

/**
 * First-run import of the supplied workbook. Imports the current year and later. Rows with
 * errors, or with no branch marked, are skipped (they would otherwise be guesses).
 */
export async function importHolidaySeed(db: Tx, data: Buffer) {
  const sheets = await parseHolidayWorkbook(data);
  const minYear = new Date().getFullYear();
  const rows: ImportRow[] = [];
  const skipped: string[] = [];
  for (const sh of sheets) {
    for (const r of sh.rows) {
      if (!r.date || Number(r.date.slice(0, 4)) < minYear) continue;
      if (r.errors.length) {
        skipped.push(`${sh.name} row ${r.row} (${r.name}): ${r.errors.join(" ")}`);
        continue;
      }
      if (Object.values(r.branches).every((v) => v !== true)) {
        skipped.push(`${sh.name} row ${r.row} (${r.name}, ${r.date}): no branch marked as observing it`);
        continue;
      }
      rows.push(toImportRow(r));
    }
  }
  const res = await commitRows(db, rows, null);
  return { imported: res.created + res.updated, skipped };
}

/* ───── Admin operations ───── */

export type PreviewRow = ParsedHoliday & { existing: boolean };

export async function previewHolidayImport(ctx: Ctx, db: Tx, data: Buffer) {
  assertCan(ctx, "holidays.manage");
  let sheets;
  try {
    sheets = await parseHolidayWorkbook(data);
  } catch {
    throw new UserError("That file couldn't be read as an Excel workbook (.xlsx).");
  }
  if (!sheets.length) throw new UserError("No holiday table was found. The sheet needs at least Date and Name columns.");
  const out = [];
  for (const sh of sheets) {
    const rows: PreviewRow[] = [];
    for (const r of sh.rows) {
      const existing = r.date
        ? Boolean(await db.query.holidays.findFirst({ where: and(eq(holidays.date, r.date), eq(holidays.name, r.name)) }))
        : false;
      rows.push({ ...r, existing });
    }
    out.push({ ...sh, rows });
  }
  return out;
}

export async function commitHolidayImport(ctx: Ctx, db: Tx, rows: ImportRow[]) {
  assertCan(ctx, "holidays.manage");
  for (const r of rows) {
    if (!isValidISODate(r.date)) throw new UserError(`Invalid date for ${r.name}.`);
    if (!r.branchCodes.length) throw new UserError(`Choose at least one branch for ${r.name} (${r.date}).`);
  }
  return db.transaction(async (tx) => {
    const res = await commitRows(tx, rows, ctx.user.id);
    await audit(tx, ctx, {
      action: "holiday.import",
      entityType: "holiday",
      summary: `Imported holidays: ${res.created} added, ${res.updated} updated`,
      metadata: { count: rows.length },
    });
    return res;
  });
}

export async function saveHoliday(
  ctx: Ctx,
  db: Tx,
  input: { id?: string | null; date: string; name: string; type: string | null; description: string | null; branchIds: string[] },
) {
  assertCan(ctx, "holidays.manage");
  if (!input.branchIds.length) throw new UserError("Choose at least one branch.", { branchIds: "Choose at least one branch" });
  const valid = await db.select().from(branches).where(inArray(branches.id, input.branchIds));
  if (valid.length !== input.branchIds.length) throw new UserError("Unknown branch.");
  return db.transaction(async (tx) => {
    let id = input.id ?? null;
    if (id) {
      const before = await tx.query.holidays.findFirst({ where: eq(holidays.id, id) });
      if (!before) throw new UserError("That holiday no longer exists.");
      await tx
        .update(holidays)
        .set({ date: input.date, name: input.name, type: input.type, description: input.description, reviewNote: null, updatedAt: new Date() })
        .where(eq(holidays.id, id));
      await tx.delete(holidayBranches).where(eq(holidayBranches.holidayId, id));
      await audit(tx, ctx, {
        action: "holiday.update",
        entityType: "holiday",
        entityId: id,
        summary: `Updated holiday ${input.name} (${input.date})`,
        metadata: { before: { date: before.date, name: before.name } },
      });
    } else {
      const [h] = await tx
        .insert(holidays)
        .values({ date: input.date, name: input.name, type: input.type, description: input.description, createdBy: ctx.user.id })
        .returning();
      id = h.id;
      await audit(tx, ctx, { action: "holiday.create", entityType: "holiday", entityId: id, summary: `Added holiday ${input.name} (${input.date})` });
    }
    await tx.insert(holidayBranches).values(input.branchIds.map((branchId) => ({ holidayId: id!, branchId })));
    return { id };
  });
}

export async function deleteHoliday(ctx: Ctx, db: Tx, id: string) {
  assertCan(ctx, "holidays.manage");
  const h = await db.query.holidays.findFirst({ where: eq(holidays.id, id) });
  if (!h) throw new UserError("That holiday no longer exists.");
  await db.transaction(async (tx) => {
    await tx.delete(holidays).where(eq(holidays.id, id));
    await audit(tx, ctx, { action: "holiday.delete", entityType: "holiday", entityId: id, summary: `Removed holiday ${h.name} (${h.date})` });
  });
}
