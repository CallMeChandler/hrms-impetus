import "server-only";
import { PDFDocument, degrees, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { embedFonts, logoBytes, type Fonts } from "./fonts";
import { ordinalDate } from "@/lib/dates";

const NAVY = rgb(0, 0.1255, 0.3765);
const RED = rgb(0.929, 0.11, 0.141);
const INK = rgb(0.11, 0.13, 0.18);
const MUTED = rgb(0.42, 0.46, 0.53);

const W = 595.28;
const H = 841.89;
const M = 60;
const BODY_SIZE = 10.5;
const LEADING = 15.5;

export type LetterData = {
  company: { name: string; displayName: string; address: string; cin: string; email?: string; phone?: string };
  refNo: string;
  revision: number;
  issueDate: string;
  recipient: { name: string; designation: string | null; employeeCode: string } | null;
  subject: string | null;
  body: string;
  signatoryName: string | null;
  signatoryTitle: string | null;
  useLetterhead: boolean;
  draft: boolean;
  stampPng: Uint8Array | null;
  signaturePng: Uint8Array | null;
  placeholders: { stamp: boolean; signature: boolean };
  title: string;
};

type Run = { text: string; bold: boolean };

function parseRuns(line: string): Run[] {
  const out: Run[] = [];
  const re = /\*\*(.+?)\*\*/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) {
    if (m.index > last) out.push({ text: line.slice(last, m.index), bold: false });
    out.push({ text: m[1], bold: true });
    last = m.index + m[0].length;
  }
  if (last < line.length) out.push({ text: line.slice(last), bold: false });
  return out;
}

class Writer {
  page!: PDFPage;
  y = 0;
  pageNo = 0;
  constructor(
    private doc: PDFDocument,
    private f: Fonts,
    private d: LetterData,
    private logo: Awaited<ReturnType<PDFDocument["embedPng"]>> | null,
  ) {}

  newPage() {
    this.page = this.doc.addPage([W, H]);
    this.pageNo++;
    this.y = H - M;
    if (this.d.useLetterhead && this.pageNo === 1) this.letterhead();
    else this.y = H - M + 4;
    if (this.d.draft) {
      this.page.drawText("DRAFT", { x: W / 2 - 120, y: H / 2 - 40, size: 110, font: this.f.bold, color: rgb(0.86, 0.88, 0.92), opacity: 0.4, rotate: degrees(30) });
    }
  }

  letterhead() {
    const top = H - 44;
    if (this.logo) {
      const h = 38;
      const w = (this.logo.width / this.logo.height) * h;
      this.page.drawImage(this.logo, { x: M, y: top - h, width: w, height: h });
    }
    const right = W - M;
    const tr = (t: string, y: number, font: PDFFont, size: number, color = NAVY) =>
      this.page.drawText(t, { x: right - font.widthOfTextAtSize(t, size), y, font, size, color });
    tr(this.d.company.name, top - 10, this.f.bold, 10.5);
    tr(this.d.company.address, top - 23, this.f.regular, 7.6, MUTED);
    tr(`CIN: ${this.d.company.cin}`, top - 34, this.f.regular, 7.6, MUTED);
    const ruleY = top - 52;
    this.page.drawLine({ start: { x: M, y: ruleY }, end: { x: right - 60, y: ruleY }, thickness: 1.2, color: NAVY });
    this.page.drawLine({ start: { x: right - 60, y: ruleY }, end: { x: right, y: ruleY }, thickness: 1.2, color: RED });
    this.y = ruleY - 30;
  }

  ensure(space: number) {
    if (this.y - space < M + 40) {
      this.footer();
      this.newPage();
    }
  }

  footer() {
    const t = `Ref. ${this.d.refNo}${this.d.revision > 1 ? `, revision ${this.d.revision}` : ""}`;
    this.page.drawText(t, { x: M, y: 32, size: 7.5, font: this.f.regular, color: MUTED });
    const p = `Page ${this.pageNo}`;
    this.page.drawText(p, { x: W - M - this.f.regular.widthOfTextAtSize(p, 7.5), y: 32, size: 7.5, font: this.f.regular, color: MUTED });
  }

  text(t: string, x: number, size: number, font: PDFFont, color = INK) {
    this.page.drawText(t, { x, y: this.y, size, font, color });
  }

  /** Word-wrapped paragraph with **bold** runs. */
  paragraph(line: string, opts: { indent?: number; bullet?: boolean; center?: boolean } = {}) {
    const runs = parseRuns(line);
    const maxW = W - 2 * M - (opts.indent ?? 0);
    type Word = { text: string; bold: boolean; w: number };
    const words: Word[] = [];
    for (const r of runs) {
      for (const [i, part] of r.text.split(/(\s+)/).entries()) {
        if (!part) continue;
        const font = r.bold ? this.f.bold : this.f.regular;
        words.push({ text: part, bold: r.bold, w: font.widthOfTextAtSize(part, BODY_SIZE) });
        void i;
      }
    }
    const lines: Word[][] = [];
    let cur: Word[] = [];
    let curW = 0;
    for (const w of words) {
      const isSpace = /^\s+$/.test(w.text);
      if (!isSpace && curW + w.w > maxW && cur.length) {
        lines.push(cur);
        cur = [];
        curW = 0;
      }
      if (isSpace && !cur.length) continue;
      cur.push(w);
      curW += w.w;
    }
    if (cur.length) lines.push(cur);
    lines.forEach((ln, idx) => {
      this.ensure(LEADING);
      while (ln.length && /^\s+$/.test(ln[ln.length - 1].text)) ln.pop();
      const lw = ln.reduce((a, w) => a + w.w, 0);
      let x = opts.center ? (W - lw) / 2 : M + (opts.indent ?? 0);
      if (opts.bullet && idx === 0) this.page.drawText("•", { x: x - 11, y: this.y, size: BODY_SIZE, font: this.f.regular, color: INK });
      for (const w of ln) {
        this.page.drawText(w.text, { x, y: this.y, size: BODY_SIZE, font: w.bold ? this.f.bold : this.f.regular, color: INK });
        x += w.w;
      }
      this.y -= LEADING;
    });
  }
}

export async function renderLetter(d: LetterData): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(d.title);
  doc.setAuthor(d.company.name);
  doc.setSubject(`${d.title} ${d.refNo} revision ${d.revision}`);
  doc.setKeywords([d.refNo, "graphical signature, not a cryptographic digital signature"]);
  doc.setProducer("Impetus Research HR portal");
  doc.setCreator("Impetus Research HR portal");
  const f = await embedFonts(doc);
  const logo = d.useLetterhead ? await doc.embedPng(await logoBytes()) : null;
  const w = new Writer(doc, f, d, logo);
  w.newPage();

  // Reference and date
  w.text(`Ref: ${d.refNo}`, M, 9.5, f.regular, MUTED);
  const date = `Date: ${ordinalDate(d.issueDate, true)}`;
  w.text(date, W - M - f.regular.widthOfTextAtSize(date, 9.5), 9.5, f.regular, MUTED);
  w.y -= 30;

  if (d.recipient && !/whomsoever/i.test(d.body.slice(0, 80))) {
    w.text(d.recipient.name, M, BODY_SIZE, f.bold);
    w.y -= LEADING;
    if (d.recipient.designation) {
      w.text(d.recipient.designation, M, BODY_SIZE, f.regular);
      w.y -= LEADING;
    }
    w.text(`Employee ID: ${d.recipient.employeeCode}`, M, BODY_SIZE, f.regular, MUTED);
    w.y -= LEADING * 1.6;
  }
  if (d.subject) {
    w.paragraph(`**Subject: ${d.subject}**`);
    w.y -= LEADING * 0.6;
  }

  for (const block of d.body.replace(/\r\n/g, "\n").split(/\n{2,}/)) {
    const lines = block.split("\n");
    for (const raw of lines) {
      const line = raw.trimEnd();
      if (!line.trim()) continue;
      const bullet = /^\s*[-•]\s+/.test(line);
      const centred = /^\*\*[^*]+\*\*$/.test(line.trim()) && line.trim() === line.trim().toUpperCase();
      w.paragraph(bullet ? line.replace(/^\s*[-•]\s+/, "") : line.trim(), { indent: bullet ? 14 : 0, bullet, center: centred });
    }
    w.y -= LEADING * 0.55;
  }

  // Signature block
  w.ensure(150);
  w.y -= 8;
  w.text(`For ${d.company.name}`, M, BODY_SIZE, f.bold);
  const blockTop = w.y - 8;
  const sig = { x: M, y: blockTop - 52, w: 110, h: 48 };
  const stamp = { x: M + 112, y: blockTop - 78, w: 78, h: 78 };
  if (d.signaturePng) {
    const img = await doc.embedPng(d.signaturePng);
    const ratio = img.width / img.height;
    const h = Math.min(sig.h, sig.w / ratio);
    w.page.drawImage(img, { x: sig.x, y: sig.y + (sig.h - h) / 2, width: h * ratio, height: h });
  } else if (d.placeholders.signature) {
    w.page.drawRectangle({ x: sig.x, y: sig.y, width: sig.w, height: sig.h, borderColor: MUTED, borderWidth: 0.6, borderDashArray: [3, 2.5] });
    w.page.drawText("Signature", { x: sig.x + 32, y: sig.y + 20, size: 8, font: f.regular, color: MUTED });
  }
  if (d.stampPng) {
    const img = await doc.embedPng(d.stampPng);
    w.page.drawImage(img, { x: stamp.x, y: stamp.y, width: stamp.w, height: stamp.w * (img.height / img.width) });
  } else if (d.placeholders.stamp) {
    w.page.drawEllipse({ x: stamp.x + stamp.w / 2, y: stamp.y + stamp.h / 2, xScale: stamp.w / 2, yScale: stamp.h / 2, borderColor: MUTED, borderWidth: 0.6, borderDashArray: [3, 2.5] });
    w.page.drawText("Stamp", { x: stamp.x + 25, y: stamp.y + 36, size: 8, font: f.regular, color: MUTED });
  }
  w.y = blockTop - 70;
  if (d.signatoryName) {
    w.text(d.signatoryName, M, BODY_SIZE, f.bold);
    w.y -= LEADING;
  }
  w.text(d.signatoryTitle || "Authorised Signatory", M, BODY_SIZE, f.regular);
  w.footer();
  return doc.save();
}
