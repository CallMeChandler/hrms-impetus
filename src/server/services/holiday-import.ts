import "server-only";
import ExcelJS from "exceljs";
import { WEEKDAYS, isValidISODate, isoDate, weekdayOf } from "@/lib/dates";

/**
 * Parses holiday workbooks such as "LIST OF HOLIDAYS _2027.xlsx".
 *
 * Observed structure of the supplied workbook (one sheet per year):
 *   Date | Year | Day | Name | Type | Bengaluru | Delhi
 * - The Date cells carry day + month but an unreliable year (e.g. 2024-01-01 on the 2027 sheet;
 *   Excel displays them as "1-Jan"). The "Year" column is authoritative for the year.
 * - Branch applicability is marked with ✅ / ❌. Some rows have no mark for either branch.
 * - The "Day" column is used to cross-check the computed date and flag inconsistencies.
 */

export type ParsedHoliday = {
  sheet: string;
  row: number;
  date: string | null;
  name: string;
  type: string | null;
  /** branch code → applies? null = not specified in the file */
  branches: Record<string, boolean | null>;
  warnings: string[];
  errors: string[];
};

export type ParsedSheet = { name: string; rows: ParsedHoliday[]; notes: string[]; branchColumns: string[] };

const BRANCH_HEADER_ALIASES: Record<string, string> = {
  bengaluru: "BLR",
  bangalore: "BLR",
  blr: "BLR",
  delhi: "DEL",
  "new delhi": "DEL",
  del: "DEL",
};

function cellText(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v.trim();
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "object") {
    if ("richText" in v) return v.richText.map((r) => r.text).join("").trim();
    if ("text" in v && typeof v.text === "string") return v.text.trim();
    if ("result" in v) return cellText(v.result as ExcelJS.CellValue);
  }
  return String(v).trim();
}

function flag(v: string): boolean | null {
  const s = v.trim().toLowerCase();
  if (!s) return null;
  if (["✅", "✔", "✔️", "yes", "y", "true", "1", "x"].includes(s)) return true;
  if (["❌", "✖", "no", "n", "false", "0", "-"].includes(s)) return false;
  return null;
}

function lev(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}

/** Resolves "Sturday" → 6. Returns null when the text doesn't look like a weekday. */
export function resolveWeekday(text: string): number | null {
  const t = text.trim().toLowerCase();
  if (!t) return null;
  let best: { idx: number; d: number } | null = null;
  WEEKDAYS.forEach((w, idx) => {
    const wl = w.toLowerCase();
    const d = t.length <= 3 ? (wl.startsWith(t) ? 0 : 9) : lev(t, wl);
    if (!best || d < best.d) best = { idx, d };
  });
  const b = best as { idx: number; d: number } | null;
  return b && b.d <= 2 ? b.idx : null;
}

function parseDateCell(v: ExcelJS.CellValue): { m: number; d: number; y: number } | null {
  if (v instanceof Date) return { y: v.getUTCFullYear(), m: v.getUTCMonth() + 1, d: v.getUTCDate() };
  const s = cellText(v);
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return { y: +m[1], m: +m[2], d: +m[3] };
  m = s.match(/^(\d{1,2})[-/ ](\d{1,2})[-/ ](\d{2,4})$/);
  if (m) return { d: +m[1], m: +m[2], y: m[3].length === 2 ? 2000 + +m[3] : +m[3] };
  m = s.match(/^(\d{1,2})[- ]([A-Za-z]{3,})[- ]?(\d{2,4})?$/);
  if (m) {
    const mi = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].indexOf(m[2].slice(0, 3).toLowerCase());
    if (mi >= 0) return { d: +m[1], m: mi + 1, y: m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : NaN };
  }
  return null;
}

export async function parseHolidayWorkbook(data: Buffer | ArrayBuffer): Promise<ParsedSheet[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(data as ArrayBuffer);
  const out: ParsedSheet[] = [];

  wb.eachSheet((ws) => {
    // Locate header row within the first 10 rows.
    let headerRow = -1;
    const cols: Record<string, number> = {};
    const branchCols: Record<string, number> = {};
    for (let r = 1; r <= Math.min(10, ws.rowCount); r++) {
      const row = ws.getRow(r);
      const found: Record<string, number> = {};
      const fb: Record<string, number> = {};
      row.eachCell((cell, c) => {
        const h = cellText(cell.value).toLowerCase().trim();
        if (h === "date") found.date = c;
        else if (h === "year") found.year = c;
        else if (h === "day") found.day = c;
        else if (["name", "holiday", "occasion", "festival"].includes(h)) found.name = c;
        else if (h === "type") found.type = c;
        else if (BRANCH_HEADER_ALIASES[h]) fb[BRANCH_HEADER_ALIASES[h]] = c;
      });
      if (found.date && found.name) {
        headerRow = r;
        Object.assign(cols, found);
        Object.assign(branchCols, fb);
        break;
      }
    }
    if (headerRow < 0) return; // Not a holiday sheet (e.g. empty "Gazette" tabs).

    const rows: ParsedHoliday[] = [];
    let yearOverrides = 0;
    for (let r = headerRow + 1; r <= ws.rowCount; r++) {
      const row = ws.getRow(r);
      const name = cellText(row.getCell(cols.name).value);
      const rawDate = row.getCell(cols.date).value;
      if (!name && (rawDate === null || rawDate === undefined || cellText(rawDate) === "")) continue;
      const warnings: string[] = [];
      const errors: string[] = [];
      const pd = parseDateCell(rawDate);
      const yearCol = cols.year ? Number(cellText(row.getCell(cols.year).value)) : NaN;
      let date: string | null = null;
      if (!pd) errors.push("The date couldn't be read.");
      else {
        const year = Number.isFinite(yearCol) && yearCol > 1900 ? Math.trunc(yearCol) : pd.y;
        if (Number.isFinite(yearCol) && yearCol > 1900 && pd.y !== yearCol) yearOverrides++;
        if (!Number.isFinite(year)) errors.push("The year is missing.");
        else {
          const iso = isoDate(year, pd.m, pd.d);
          if (!isValidISODate(iso)) errors.push(`${pd.d}/${pd.m}/${year} isn't a valid date.`);
          else date = iso;
        }
      }
      if (!name) errors.push("The holiday name is missing.");

      if (date && cols.day) {
        const dayText = cellText(row.getCell(cols.day).value);
        const declared = resolveWeekday(dayText);
        const actual = weekdayOf(date);
        if (dayText && declared === null) warnings.push(`The day "${dayText}" isn't a recognisable weekday.`);
        else if (declared !== null && declared !== actual) {
          warnings.push(
            `The file says ${WEEKDAYS[declared]}, but ${date} is a ${WEEKDAYS[actual]}. Check the date before relying on it.`,
          );
        }
      }

      const branches: Record<string, boolean | null> = {};
      for (const [code, c] of Object.entries(branchCols)) branches[code] = flag(cellText(row.getCell(c).value));
      if (Object.keys(branchCols).length && Object.values(branches).every((v) => v === null)) {
        warnings.push("The file doesn't say which branch this applies to.");
      }
      const type = cols.type ? cellText(row.getCell(cols.type).value) || null : null;
      rows.push({ sheet: ws.name, row: r, date, name, type, branches, warnings, errors });
    }

    // Duplicate detection within the sheet.
    const seen = new Map<string, number>();
    for (const h of rows) {
      if (!h.date) continue;
      const k = `${h.date}|${h.name.toLowerCase()}`;
      if (seen.has(k)) h.errors.push(`Duplicate of row ${seen.get(k)} in this sheet.`);
      else seen.set(k, h.row);
    }

    const notes: string[] = [];
    if (yearOverrides) {
      notes.push(
        `${yearOverrides} date cells carry a different year from the Year column. The Year column was used, with the day and month from the Date column.`,
      );
    }
    if (rows.length) out.push({ name: ws.name, rows, notes, branchColumns: Object.keys(branchCols) });
  });
  return out;
}
