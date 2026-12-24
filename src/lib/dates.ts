/** Date helpers that work on "YYYY-MM-DD" calendar dates without timezone drift. */

export const IST = "Asia/Kolkata";
export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const WEEKDAYS_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
export const MONTHS_SHORT = MONTHS.map((m) => m.slice(0, 3));

export function isoDate(y: number, m: number, d: number): string {
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export function parseISO(iso: string): { y: number; m: number; d: number } {
  const [y, m, d] = iso.split("-").map(Number);
  return { y, m, d };
}

export function isValidISODate(iso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const { y, m, d } = parseISO(iso);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** 0 = Sunday */
export function weekdayOf(iso: string): number {
  const { y, m, d } = parseISO(iso);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function addDays(iso: string, n: number): string {
  const { y, m, d } = parseISO(iso);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return isoDate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

export function daysBetween(a: string, b: string): number {
  const pa = parseISO(a);
  const pb = parseISO(b);
  return Math.round((Date.UTC(pb.y, pb.m - 1, pb.d) - Date.UTC(pa.y, pa.m - 1, pa.d)) / 86400000);
}

export function eachDay(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

export function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function monthRange(y: number, m: number): { from: string; to: string } {
  return { from: isoDate(y, m, 1), to: isoDate(y, m, daysInMonth(y, m)) };
}

/** Today's calendar date in a timezone (default IST). */
export function todayIn(tz = IST, now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** Minutes since midnight of an instant in a timezone. */
export function minutesOfDayIn(date: Date, tz = IST): number {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date);
  const h = Number(parts.find((p) => p.type === "hour")!.value);
  const mi = Number(parts.find((p) => p.type === "minute")!.value);
  return h * 60 + mi;
}

/** Instant for a wall-clock time on a calendar date in IST (UTC+05:30, no DST). */
export function istInstant(iso: string, hhmm: string): Date {
  const { y, m, d } = parseISO(iso);
  const [hh, mm] = hhmm.split(":").map(Number);
  return new Date(Date.UTC(y, m - 1, d, hh, mm) - 330 * 60_000);
}

export function hhmmToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

export function formatDate(iso: string | null | undefined, style: "short" | "long" | "day" = "short"): string {
  if (!iso) return "";
  const { y, m, d } = parseISO(iso.slice(0, 10));
  if (style === "long") return `${d} ${MONTHS[m - 1]} ${y}`;
  if (style === "day") return `${WEEKDAYS_SHORT[weekdayOf(iso.slice(0, 10))]}, ${d} ${MONTHS_SHORT[m - 1]}`;
  return `${d} ${MONTHS_SHORT[m - 1]} ${y}`;
}

export function formatTime(d: Date | string | null | undefined, tz = IST): string {
  if (!d) return "";
  return new Intl.DateTimeFormat("en-IN", { timeZone: tz, hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(d));
}

export function formatDateTime(d: Date | string | null | undefined, tz = IST): string {
  if (!d) return "";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: tz,
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(d));
}

/** "1st Mar 2026" as printed on the reference salary slip. */
export function ordinalDate(iso: string, longMonth = false): string {
  const { y, m, d } = parseISO(iso);
  const sfx = d % 10 === 1 && d !== 11 ? "st" : d % 10 === 2 && d !== 12 ? "nd" : d % 10 === 3 && d !== 13 ? "rd" : "th";
  return `${d}${sfx} ${longMonth ? MONTHS[m - 1] : MONTHS_SHORT[m - 1]} ${y}`;
}

/** "Feb-26" as printed on the reference salary slip. */
export function slipPeriod(y: number, m: number): string {
  return `${MONTHS_SHORT[m - 1]}-${String(y).slice(-2)}`;
}

export function monthsOfService(joining: string, onDate: string): number {
  const a = parseISO(joining);
  const b = parseISO(onDate);
  let months = (b.y - a.y) * 12 + (b.m - a.m);
  if (b.d < a.d) months -= 1;
  return Math.max(0, months);
}

export function relativeTime(d: Date | string, now = new Date()): string {
  const diff = (now.getTime() - new Date(d).getTime()) / 1000;
  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} h ago`;
  if (diff < 7 * 86400) return `${Math.floor(diff / 86400)} d ago`;
  return formatDateTime(d).split(",")[0];
}
