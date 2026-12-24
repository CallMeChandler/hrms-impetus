import "server-only";
import { PDFDocument, degrees, rgb, type PDFFont, type PDFPage, type RGB } from "pdf-lib";
import { embedFonts, logoBytes } from "./fonts";
import { formatAmountWestern, toPaise } from "@/lib/money";
import { ordinalDate, slipPeriod } from "@/lib/dates";
import type { SalaryLine } from "../db/schema";

/**
 * Salary slip renderer reproducing the supplied reference (Feb–Jul 2026 slips).
 *
 * All coordinates below are in the reference PDF's own point space (measured from the original:
 * top-left origin, the slip spanning x 74.58 → 450.54). They are scaled onto a full A4 page so a
 * single slip is legible while every proportion stays the same as the original.
 */

const NAVY: RGB = rgb(0, 0.1255, 0.3765); // #002060, the text colour of the reference
const BLACK: RGB = rgb(0, 0, 0);
const GREY_FILL: RGB = rgb(0.949, 0.949, 0.949); // #F2F2F2 header and total rows
const MUTED: RGB = rgb(0.55, 0.58, 0.64);

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const S = 1.4; // scale from reference space to page
const OX = (PAGE_W - (450.54 - 74.58) * S) / 2 - 74.58 * S;
const OY = 52 - 64 * S;

const COL = { c0: 74.58, c1: 161.94, c2: 225.12, c3: 309.75, c4: 450.15 };
const ROW_H = 7.41;
const BODY_TOP = 157.74;
const MIN_BODY_ROWS = 8;
const THIN = 0.39;
const THICK = 0.78;
const SIZE_BOLD = 5.2;
const SIZE_REG = 4.68;

export type SlipData = {
  company: { name: string; address: string; cin: string };
  employeeName: string;
  employeeCode: string;
  designation: string | null;
  periodYear: number;
  periodMonth: number;
  earnings: SalaryLine[];
  deductions: SalaryLine[];
  totalEarnings: string;
  totalDeductions: string;
  netPay: string;
  issueDate: string;
  refNo: string;
  revision: number;
  showLogo: boolean;
  draft: boolean;
  /** PNG bytes. When null but `placeholders` is set, a dashed box marks the position. */
  stampPng: Uint8Array | null;
  signaturePng: Uint8Array | null;
  placeholders: { stamp: boolean; signature: boolean };
};

class Painter {
  constructor(
    private page: PDFPage,
    private f: Awaited<ReturnType<typeof embedFonts>>,
  ) {}
  X = (x: number) => OX + x * S;
  Y = (y: number) => PAGE_H - (OY + y * S);

  text(t: string, x: number, baseline: number, font: PDFFont, size: number, color: RGB = NAVY) {
    if (!t) return;
    this.page.drawText(t, { x: this.X(x), y: this.Y(baseline), font, size: size * S, color });
  }
  width(t: string, font: PDFFont, size: number) {
    return font.widthOfTextAtSize(t, size * S) / S;
  }
  textRight(t: string, right: number, baseline: number, font: PDFFont, size: number, color: RGB = NAVY) {
    this.text(t, right - this.width(t, font, size), baseline, font, size, color);
  }
  textCenter(t: string, cx: number, baseline: number, font: PDFFont, size: number, color: RGB = NAVY) {
    this.text(t, cx - this.width(t, font, size) / 2, baseline, font, size, color);
  }
  /** Draws text and a navy underline the width of the text (as Excel's underlined cells). */
  underlined(t: string, x: number, baseline: number, font: PDFFont, size: number) {
    this.text(t, x, baseline, font, size);
    const w = this.width(t, font, size);
    this.line(x, baseline + 0.8, x + w, baseline + 0.8, THIN, NAVY);
  }
  line(x1: number, y1: number, x2: number, y2: number, w: number, color: RGB = BLACK) {
    this.page.drawLine({ start: { x: this.X(x1), y: this.Y(y1) }, end: { x: this.X(x2), y: this.Y(y2) }, thickness: w * S, color });
  }
  fill(x1: number, y1: number, x2: number, y2: number, color: RGB) {
    this.page.drawRectangle({ x: this.X(x1), y: this.Y(y2), width: (x2 - x1) * S, height: (y2 - y1) * S, color });
  }
  dashedBox(x1: number, y1: number, x2: number, y2: number, label: string) {
    this.page.drawRectangle({
      x: this.X(x1),
      y: this.Y(y2),
      width: (x2 - x1) * S,
      height: (y2 - y1) * S,
      borderColor: MUTED,
      borderWidth: 0.6,
      borderDashArray: [2.5, 2],
    });
    this.textCenter(label, (x1 + x2) / 2, (y1 + y2) / 2 + 1.2, this.f.regular, 3.6, MUTED);
  }
}

function amountCell(p: Painter, f: Awaited<ReturnType<typeof embedFonts>>, amount: string, rupeeX: number, right: number, baseline: number, bold = false) {
  if (amount === "" || amount === undefined || amount === null) return;
  const size = bold ? SIZE_BOLD : SIZE_REG;
  p.text("₹", rupeeX, baseline, bold ? f.rupeeBold : f.rupee, size);
  const font = bold ? f.boldItalic : f.regular;
  if (toPaise(amount) === 0n && !bold) {
    // Accounting format: zero prints as a dash set in from the right edge.
    p.textRight("-", right - 8, baseline, font, size);
  } else {
    p.textRight(formatAmountWestern(amount), right, baseline, font, size);
  }
}

export async function renderSalarySlip(d: SlipData): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Salary slip ${slipPeriod(d.periodYear, d.periodMonth)} - ${d.employeeName}`);
  doc.setAuthor(d.company.name);
  doc.setSubject(`Salary slip ${d.refNo} revision ${d.revision}`);
  doc.setKeywords(["salary slip", d.refNo, "graphical signature, not a cryptographic digital signature"]);
  doc.setProducer("Impetus Research HR portal");
  doc.setCreator("Impetus Research HR portal");
  const f = await embedFonts(doc);
  const page = doc.addPage([PAGE_W, PAGE_H]);
  const p = new Painter(page, f);
  const centre = (COL.c0 + 450.54) / 2;

  // Header
  if (d.showLogo) {
    const logo = await doc.embedPng(await logoBytes());
    const h = 20;
    const w = (logo.width / logo.height) * h;
    page.drawImage(logo, { x: p.X(COL.c0), y: p.Y(66 + h), width: w * S, height: h * S });
  }
  p.textCenter(d.company.name, centre, 75.1, f.bold, SIZE_BOLD);
  p.textCenter(d.company.address, centre, 82.5, f.bold, SIZE_BOLD);
  p.textCenter(`CIN : ${d.company.cin}`, centre, 89.9, f.bold, SIZE_BOLD);
  const title = "SALARY SLIP";
  p.underlined(title, centre - p.width(title, f.bold, SIZE_BOLD) / 2, 104.7, f.bold, SIZE_BOLD);

  // Employee block
  const rows: [string, string, number][] = [
    ["EMPLOYEE NAME:", d.employeeName, 119.1],
    ["DESIGNATION:", d.designation ?? "", 126.5],
    ["MONTH & YEAR:", slipPeriod(d.periodYear, d.periodMonth), 133.9],
  ];
  for (const [label, value, base] of rows) {
    p.text(label, 75.7, base, f.bold, SIZE_BOLD);
    p.text(value, 163.1, base, f.regular, SIZE_REG);
    p.line(COL.c1, base + 1.59, COL.c2 + 0.39, base + 1.59, THIN);
  }
  p.text("EMPLOYEE ID", 273.1, 119.1, f.bold, SIZE_BOLD);
  p.textCenter(d.employeeCode, (COL.c3 + 450.54) / 2, 119.1, f.regular, SIZE_REG);
  p.line(COL.c3, 120.69, 450.54, 120.69, THIN);

  // Table header
  const headTop = 150.33;
  p.fill(COL.c0, headTop, COL.c4, BODY_TOP, GREY_FILL);
  const headBase = 156.2;
  p.underlined("EARNINGS", 75.7, headBase, f.bold, SIZE_BOLD);
  const amt = "AMOUNT IN INR";
  p.underlined(amt, (COL.c1 + COL.c2) / 2 - p.width(amt, f.bold, SIZE_BOLD) / 2, headBase, f.bold, SIZE_BOLD);
  p.underlined("DEDUCTIONS", 226.3, headBase, f.bold, SIZE_BOLD);
  p.underlined(amt, (COL.c3 + COL.c4) / 2 - p.width(amt, f.bold, SIZE_BOLD) / 2, headBase, f.bold, SIZE_BOLD);

  // Body rows
  const n = Math.max(MIN_BODY_ROWS, d.earnings.length, d.deductions.length);
  for (let i = 0; i < n; i++) {
    const top = BODY_TOP + i * ROW_H;
    const base = top + 5.9;
    const e = d.earnings[i];
    const de = d.deductions[i];
    if (e) {
      p.text(e.label, 75.7, base, f.regular, SIZE_REG);
      amountCell(p, f, e.amount, 164.3, 223.0, base);
    }
    if (de) {
      p.text(de.label, 226.3, base, f.regular, SIZE_REG);
      amountCell(p, f, de.amount, 312.5, 448.1, base);
    }
  }
  const totalTop = BODY_TOP + n * ROW_H;
  const netTop = totalTop + ROW_H;
  const bottom = netTop + ROW_H;

  // Totals
  p.fill(COL.c0, totalTop, COL.c4, netTop, GREY_FILL);
  const tBase = totalTop + 5.9;
  p.text("TOTAL", 75.7, tBase, f.boldItalic, SIZE_BOLD);
  amountCell(p, f, d.totalEarnings, 164.6, 222.9, tBase, true);
  p.text("TOTAL DEDUCTIONS", 226.3, tBase, f.boldItalic, SIZE_BOLD);
  amountCell(p, f, d.totalDeductions, 312.8, 448.0, tBase, true);
  const nBase = netTop + 6.3;
  p.textRight("NET SALARY PAID FOR THE MONTH", 308.8, nBase, f.regular, SIZE_BOLD);
  p.text("₹", 312.1, netTop + 5.8, f.rupee, SIZE_REG);
  p.textRight(formatAmountWestern(d.netPay), 448.1, netTop + 5.8, f.regular, SIZE_REG);

  // Grid lines
  p.line(COL.c0, headTop, COL.c4, headTop, THICK);
  p.line(COL.c0, BODY_TOP, COL.c4, BODY_TOP, THICK);
  for (let i = 1; i < n; i++) p.line(COL.c0, BODY_TOP + i * ROW_H, COL.c4, BODY_TOP + i * ROW_H, THIN);
  p.line(COL.c0, totalTop, COL.c4, totalTop, THICK);
  p.line(COL.c0, netTop, COL.c4, netTop, THICK);
  p.line(COL.c0, bottom, COL.c4, bottom, THICK);
  for (const x of [COL.c1, COL.c2]) p.line(x, headTop, x, netTop, THIN);
  p.line(COL.c3, headTop, COL.c3, bottom, THIN);
  p.line(COL.c0, headTop, COL.c0, bottom, THICK);
  p.line(COL.c4, headTop, COL.c4, bottom, THICK);

  // Signature block (positions relative to the reference, shifted if the table grew)
  const dy = bottom - 231.84;
  const sigBase = 259.9 + dy;
  p.text("Authorised Signatory", 75.7, sigBase, f.regular, SIZE_BOLD);
  p.line(COL.c1, 261.48 + dy, COL.c2 + 0.39, 261.48 + dy, THIN);
  p.text("Dated :", 259.4, sigBase, f.regular, SIZE_BOLD);
  p.text(ordinalDate(d.issueDate), 310.9, sigBase, f.regular, SIZE_REG);
  p.line(COL.c3, 261.48 + dy, 450.54, 261.48 + dy, THIN);

  const sig = { x1: 165.0, y1: 241.47 + dy, x2: 200.59, y2: 260.87 + dy };
  const stamp = { x1: 200.12, y1: 234.16 + dy, x2: 242.5, y2: 275.0 + dy };
  if (d.signaturePng) {
    const img = await doc.embedPng(d.signaturePng);
    page.drawImage(img, { x: p.X(sig.x1), y: p.Y(sig.y2), width: (sig.x2 - sig.x1) * S, height: (sig.y2 - sig.y1) * S });
  } else if (d.placeholders.signature) p.dashedBox(sig.x1, sig.y1, sig.x2, sig.y2, "Signature");
  if (d.stampPng) {
    const img = await doc.embedPng(d.stampPng);
    page.drawImage(img, { x: p.X(stamp.x1), y: p.Y(stamp.y2), width: (stamp.x2 - stamp.x1) * S, height: (stamp.y2 - stamp.y1) * S });
  } else if (d.placeholders.stamp) p.dashedBox(stamp.x1, stamp.y1, stamp.x2, stamp.y2, "Company stamp");

  // Bottom rule and reference line
  p.line(COL.c0, 291.12 + dy, 450.54, 291.12 + dy, THIN);
  p.textRight(`Ref. ${d.refNo}${d.revision > 1 ? `, revision ${d.revision}` : ""}`, 450.54, 296.5 + dy, f.regular, 3.4, MUTED);

  if (d.draft) {
    page.drawText("DRAFT", {
      x: PAGE_W / 2 - 110,
      y: PAGE_H - (OY + 200 * S) - 30,
      size: 96,
      font: f.bold,
      color: rgb(0.85, 0.87, 0.9),
      opacity: 0.45,
      rotate: degrees(28),
    });
  }
  return doc.save();
}
