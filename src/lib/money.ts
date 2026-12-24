/**
 * Decimal-safe money helpers. Amounts are handled as integer paise (BigInt) and serialised as
 * fixed two-decimal strings ("12345.00"). Floating point is never used for arithmetic.
 */

const MONEY_RE = /^-?\d{1,12}(\.\d{1,2})?$/;

export function isValidMoney(input: string): boolean {
  return MONEY_RE.test(input.replace(/,/g, "").trim());
}

/** Parse "1,23,456.7" → 12345670n paise. Throws on invalid input. */
export function toPaise(input: string | number | null | undefined): bigint {
  if (input === null || input === undefined || input === "") return 0n;
  let s = typeof input === "number" ? numberToString(input) : input.replace(/,/g, "").trim();
  if (s === "" || s === "-") return 0n;
  if (!MONEY_RE.test(s)) throw new Error(`Invalid amount: ${input}`);
  const negative = s.startsWith("-");
  if (negative) s = s.slice(1);
  const [whole, frac = ""] = s.split(".");
  const paise = BigInt(whole) * 100n + BigInt((frac + "00").slice(0, 2));
  return negative ? -paise : paise;
}

function numberToString(n: number): string {
  if (!Number.isFinite(n)) throw new Error("Invalid amount");
  // Round half away from zero to 2dp using string formatting (toFixed is exact enough for inputs
  // that already have ≤ 2 decimals, which is the only case we accept from numbers).
  return n.toFixed(2);
}

export function fromPaise(p: bigint): string {
  const negative = p < 0n;
  const abs = negative ? -p : p;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, "0");
  return `${negative ? "-" : ""}${whole.toString()}.${frac}`;
}

export function normalizeMoney(input: string | number | null | undefined): string {
  return fromPaise(toPaise(input));
}

export function sumMoney(values: (string | number | null | undefined)[]): string {
  return fromPaise(values.reduce<bigint>((acc, v) => acc + toPaise(v), 0n));
}

export function subMoney(a: string, b: string): string {
  return fromPaise(toPaise(a) - toPaise(b));
}

export function compareMoney(a: string, b: string): number {
  const d = toPaise(a) - toPaise(b);
  return d === 0n ? 0 : d > 0n ? 1 : -1;
}

/** Indian digit grouping: 1234567.5 → "12,34,567.50" */
export function formatINR(value: string | number | null | undefined, opts: { symbol?: boolean } = {}): string {
  const s = fromPaise(toPaise(value ?? 0));
  const negative = s.startsWith("-");
  const [whole, frac] = (negative ? s.slice(1) : s).split(".");
  let grouped = whole;
  if (whole.length > 3) {
    const last3 = whole.slice(-3);
    const rest = whole.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",");
    grouped = `${rest},${last3}`;
  }
  const out = `${negative ? "-" : ""}${opts.symbol ? "₹" : ""}${grouped}.${frac}`;
  return out;
}

/** Western grouping as used on the reference salary slip (33,602.00). */
export function formatAmountWestern(value: string | number | null | undefined): string {
  const s = fromPaise(toPaise(value ?? 0));
  const negative = s.startsWith("-");
  const [whole, frac] = (negative ? s.slice(1) : s).split(".");
  return `${negative ? "-" : ""}${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${frac}`;
}

export type MoneyLine = { label: string; amount: string; informational?: boolean };

/** Totals for a salary slip. Informational lines are printed but excluded from totals. */
export function computeSalaryTotals(earnings: MoneyLine[], deductions: MoneyLine[]) {
  const totalEarnings = sumMoney(earnings.filter((l) => !l.informational).map((l) => l.amount));
  const totalDeductions = sumMoney(deductions.filter((l) => !l.informational).map((l) => l.amount));
  return { totalEarnings, totalDeductions, netPay: subMoney(totalEarnings, totalDeductions) };
}
