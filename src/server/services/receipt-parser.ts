/**
 * Conventional (rule-based) parsing of OCR text from Indian receipts and invoices.
 * Values are only returned when found in the text; nothing is guessed.
 */

export type ReceiptFields = {
  merchant: string | null;
  transactionDate: string | null;
  invoiceNumber: string | null;
  totalAmount: string | null;
  taxAmount: string | null;
  gstin: string | null;
};

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };

const GSTIN_RE = /\b(\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z])\b/g;
const GSTIN_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** GSTIN check digit (mod-36 Luhn variant); rejects OCR misreads. */
export function isValidGstin(g: string): boolean {
  if (!/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(g)) return false;
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const v = GSTIN_CHARS.indexOf(g[i]);
    const p = v * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(p / 36) + (p % 36);
  }
  const check = (36 - (sum % 36)) % 36;
  return GSTIN_CHARS[check] === g[14];
}

function pad(n: number) {
  return String(n).padStart(2, "0");
}

function validDate(y: number, m: number, d: number): string | null {
  if (y < 100) y += 2000;
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 2000 || y > 2100) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

export function findDate(text: string): string | null {
  const candidates: string[] = [];
  // Prefer dates on a line labelled "date".
  const lines = text.split(/\r?\n/);
  const ordered = [...lines.filter((l) => /date|dt\b|dated/i.test(l)), ...lines];
  for (const line of ordered) {
    let m: RegExpMatchArray | null;
    const re1 = /\b(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})\b/g; // dd/mm/yyyy (Indian order)
    while ((m = re1.exec(line))) {
      const v = validDate(+m[3], +m[2], +m[1]);
      if (v) candidates.push(v);
    }
    const re2 = /\b(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})\b/g;
    while ((m = re2.exec(line))) {
      const v = validDate(+m[1], +m[2], +m[3]);
      if (v) candidates.push(v);
    }
    const re3 = /\b(\d{1,2})[\s\-]*(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*[\s\-,']*(\d{2,4})\b/gi;
    while ((m = re3.exec(line))) {
      const v = validDate(+m[3], MONTHS[m[2].toLowerCase()], +m[1]);
      if (v) candidates.push(v);
    }
    const re4 = /\b(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\s+(\d{1,2}),?\s+(\d{4})\b/gi;
    while ((m = re4.exec(line))) {
      const v = validDate(+m[3], MONTHS[m[1].toLowerCase()], +m[2]);
      if (v) candidates.push(v);
    }
    if (candidates.length) return candidates[0];
  }
  return null;
}

function amountsIn(line: string): number[] {
  const out: number[] = [];
  const re = /(?:₹|rs\.?|inr)?\s*(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+\.\d{1,2}|\d+)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) {
    const n = Number(m[1].replace(/,/g, ""));
    if (Number.isFinite(n)) out.push(n);
  }
  return out;
}

export function findTotal(text: string): string | null {
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  const priorities = [
    /grand\s*total|total\s*payable|amount\s*payable|net\s*payable|total\s*amount\s*due|amount\s*due/i,
    /net\s*amount|total\s*amount|invoice\s*total|bill\s*amount|total\s*\(?inr|total\s*rs/i,
    /\btotal\b/i,
  ];
  for (const re of priorities) {
    for (let i = lines.length - 1; i >= 0; i--) {
      const l = lines[i];
      if (!re.test(l) || /sub\s*total|total\s*(tax|gst|qty|items?|quantity|savings|discount)/i.test(l)) continue;
      const nums = amountsIn(l).filter((n) => n > 0 && n < 10_000_000);
      const candidate = nums.length ? nums[nums.length - 1] : (() => {
        const next = lines[i + 1] ? amountsIn(lines[i + 1]) : [];
        return next.length ? next[next.length - 1] : null;
      })();
      if (candidate) return candidate.toFixed(2);
    }
  }
  return null;
}

export function findTax(text: string): string | null {
  const lines = text.split(/\r?\n/);
  let cgst = 0;
  let sgst = 0;
  let igst = 0;
  let total: number | null = null;
  const lastAmount = (l: string) => {
    const nums = amountsIn(l.replace(/\d+(\.\d+)?\s*%/g, "")).filter((n) => n > 0);
    return nums.length ? nums[nums.length - 1] : 0;
  };
  for (const l of lines) {
    if (/total\s*(tax|gst)|gst\s*total|tax\s*amount/i.test(l)) total = lastAmount(l) || total;
    else if (/\bcgst\b/i.test(l)) cgst = Math.max(cgst, lastAmount(l));
    else if (/\bsgst\b|\butgst\b/i.test(l)) sgst = Math.max(sgst, lastAmount(l));
    else if (/\bigst\b/i.test(l)) igst = Math.max(igst, lastAmount(l));
  }
  if (total) return total.toFixed(2);
  const sum = cgst + sgst + igst;
  return sum > 0 ? sum.toFixed(2) : null;
}

export function findInvoiceNumber(text: string): string | null {
  const re = /(?:invoice|inv|bill|receipt|order)\s*(?:no\.?|number|num|#|id)\s*[:\-#]?\s*([A-Z0-9][A-Z0-9\-\/]{2,30})/i;
  const m = text.match(re);
  if (!m) return null;
  const v = m[1].replace(/[\-\/]+$/, "");
  return /\d/.test(v) ? v : null;
}

export function findGstin(text: string): string | null {
  const upper = text.toUpperCase().replace(/[^\S\r\n]+/g, " ");
  for (const m of upper.matchAll(GSTIN_RE)) if (isValidGstin(m[1])) return m[1];
  return null;
}

export function findMerchant(text: string): string | null {
  const skip = /invoice|receipt|bill\b|tax|gst|date|time|phone|ph\.|tel|mobile|www\.|http|@|address|cash\s*memo|original|duplicate|customer|thank|welcome|order|table|^\W*$/i;
  for (const raw of text.split(/\r?\n/).slice(0, 8)) {
    const l = raw.trim().replace(/\s{2,}/g, " ");
    if (l.length < 3 || l.length > 60) continue;
    if (skip.test(l)) continue;
    const letters = l.replace(/[^A-Za-z]/g, "").length;
    if (letters < 3 || letters / l.length < 0.5) continue;
    return l.replace(/[|_*~]+/g, "").trim();
  }
  return null;
}

export function parseReceiptText(text: string): ReceiptFields {
  return {
    merchant: findMerchant(text),
    transactionDate: findDate(text),
    invoiceNumber: findInvoiceNumber(text),
    totalAmount: findTotal(text),
    taxAmount: findTax(text),
    gstin: findGstin(text),
  };
}

