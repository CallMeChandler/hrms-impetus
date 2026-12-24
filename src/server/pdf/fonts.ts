import "server-only";
import path from "node:path";
import { readFile } from "node:fs/promises";
import { PDFDocument, type PDFFont } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";

/**
 * Liberation Sans is metric-compatible with Arial (the font of the reference slip) and licensed
 * under the SIL Open Font License. Noto Sans supplies the Indian rupee sign (₹).
 */
const FONT_DIR = path.join(process.cwd(), "assets", "fonts");
const cache = new Map<string, Buffer>();

async function load(name: string) {
  if (!cache.has(name)) cache.set(name, await readFile(path.join(FONT_DIR, name)));
  return cache.get(name)!;
}

export type Fonts = { regular: PDFFont; bold: PDFFont; italic: PDFFont; boldItalic: PDFFont; rupee: PDFFont; rupeeBold: PDFFont };

export async function embedFonts(doc: PDFDocument): Promise<Fonts> {
  doc.registerFontkit(fontkit);
  const [regular, bold, italic, boldItalic, rupee, rupeeBold] = await Promise.all([
    load("LiberationSans-Regular.ttf"),
    load("LiberationSans-Bold.ttf"),
    load("LiberationSans-Italic.ttf"),
    load("LiberationSans-BoldItalic.ttf"),
    load("NotoSans-Regular.ttf"),
    load("NotoSans-Bold.ttf"),
  ]);
  return {
    regular: await doc.embedFont(regular, { subset: true }),
    bold: await doc.embedFont(bold, { subset: true }),
    italic: await doc.embedFont(italic, { subset: true }),
    boldItalic: await doc.embedFont(boldItalic, { subset: true }),
    rupee: await doc.embedFont(rupee, { subset: true }),
    rupeeBold: await doc.embedFont(rupeeBold, { subset: true }),
  };
}

export async function logoBytes() {
  return load("../logo.png");
}
