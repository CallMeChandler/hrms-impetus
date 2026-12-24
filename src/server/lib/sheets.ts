import "server-only";
import ExcelJS from "exceljs";
import { Readable } from "node:stream";
import { isValidISODate, isoDate } from "@/lib/dates";
import { UserError } from "./errors";

export type SheetRow = { row: number; values: Record<string, string> };

function cellString(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return isoDate(v.getUTCFullYear(), v.getUTCMonth() + 1, v.getUTCDate());
  if (typeof v === "object") {
    if ("richText" in v) return v.richText.map((r) => r.text).join("").trim();
    if ("text" in v && typeof v.text === "string") return v.text.trim();
    if ("result" in v) return cellString(v.result as ExcelJS.CellValue);
    if ("hyperlink" in v) return String((v as { text?: string }).text ?? "").trim();
  }
  return String(v).trim();
}

const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Reads the first sheet of an .xlsx or a .csv into rows keyed by normalised header. */
export async function readSheet(data: Buffer, filename: string): Promise<{ headers: string[]; rows: SheetRow[] }> {
  const wb = new ExcelJS.Workbook();
  try {
    if (/\.csv$/i.test(filename)) await wb.csv.read(Readable.from(data));
    else await wb.xlsx.load(data as unknown as ArrayBuffer);
  } catch {
    throw new UserError("This file couldn't be read. Upload an .xlsx or .csv file.");
  }
  const ws = wb.worksheets[0];
  if (!ws) throw new UserError("The file has no sheets.");
  let headerRow = 0;
  let headers: string[] = [];
  ws.eachRow((row, n) => {
    if (headerRow) return;
    const vals = (row.values as ExcelJS.CellValue[]).slice(1).map(cellString);
    if (vals.filter(Boolean).length >= 2) {
      headerRow = n;
      headers = vals.map(norm);
    }
  });
  if (!headerRow) throw new UserError("Couldn't find a header row in the file.");
  const rows: SheetRow[] = [];
  ws.eachRow((row, n) => {
    if (n <= headerRow) return;
    const vals = (row.values as ExcelJS.CellValue[]).slice(1).map(cellString);
    if (!vals.some(Boolean)) return;
    const values: Record<string, string> = {};
    headers.forEach((h, i) => {
      if (h) values[h] = vals[i] ?? "";
    });
    rows.push({ row: n, values });
  });
  if (rows.length > 2000) throw new UserError("A single import can have at most 2,000 rows.");
  return { headers, rows };
}

/** Accepts 2026-03-01, 01/03/2026, 1-3-2026, 1 Mar 2026. Returns ISO or null. */
export function parseLooseDate(s: string): string | null {
  const t = s.trim();
  if (!t) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return isValidISODate(t) ? t : null;
  let m = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (m) {
    const iso = isoDate(Number(m[3]), Number(m[2]), Number(m[1]));
    return isValidISODate(iso) ? iso : null;
  }
  m = t.match(/^(\d{1,2})[\s-]([A-Za-z]{3,9})[\s-,]*(\d{4})$/);
  if (m) {
    const idx = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].indexOf(m[2].slice(0, 3).toLowerCase());
    if (idx < 0) return null;
    const iso = isoDate(Number(m[3]), idx + 1, Number(m[1]));
    return isValidISODate(iso) ? iso : null;
  }
  return null;
}

export function pick(values: Record<string, string>, ...keys: string[]) {
  for (const k of keys) {
    const v = values[norm(k)];
    if (v) return v;
  }
  return "";
}

export async function workbookBuffer(wb: ExcelJS.Workbook) {
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** Simple styled sheet for exports. */
export function addTableSheet(wb: ExcelJS.Workbook, name: string, columns: { header: string; key: string; width?: number }[], rows: Record<string, unknown>[]) {
  const ws = wb.addWorksheet(name.slice(0, 31));
  ws.columns = columns.map((c) => ({ header: c.header, key: c.key, width: c.width ?? Math.max(12, c.header.length + 2) }));
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF002060" } };
  ws.views = [{ state: "frozen", ySplit: 1 }];
  for (const r of rows) ws.addRow(r);
  return ws;
}
