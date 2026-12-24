import "server-only";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { mkdir } from "node:fs/promises";
import { parseReceiptText, type ReceiptFields } from "./receipt-parser";
import { env } from "../env";

export type OcrResult =
  | { ok: true; source: "ocr" | "pdf-text"; fields: ReceiptFields; confidence: number | null; text: string }
  | { ok: false; reason: string };

const require_ = createRequire(import.meta.url);

/**
 * Local OCR with Tesseract (WASM). The English model ships with the app
 * (@tesseract.js-data/eng), so receipts are never sent to an external service.
 */
async function recognizeImage(data: Buffer): Promise<{ text: string; confidence: number }> {
  const { createWorker } = await import("tesseract.js");
  const lang = require_("@tesseract.js-data/eng") as { langPath: string; gzip: boolean };
  // Only the read-only disk and /tmp exist on Vercel.
  const cachePath = process.env.VERCEL ? path.join(os.tmpdir(), "ocr-cache") : path.resolve(env().STORAGE_DIR, ".ocr-cache");
  await mkdir(cachePath, { recursive: true });
  const worker = await createWorker("eng", 1, { langPath: lang.langPath, gzip: lang.gzip, cachePath, logger: () => {} });
  try {
    const timeout = new Promise<never>((_, rej) => setTimeout(() => rej(new Error("OCR timed out")), 45_000));
    const res = await Promise.race([worker.recognize(data), timeout]);
    return { text: res.data.text, confidence: res.data.confidence };
  } finally {
    await worker.terminate().catch(() => {});
  }
}

async function pdfText(data: Buffer): Promise<string> {
  const { extractText, getDocumentProxy } = await import("unpdf");
  const doc = await getDocumentProxy(new Uint8Array(data));
  const { text } = await extractText(doc, { mergePages: true });
  return Array.isArray(text) ? text.join("\n") : text;
}

export async function ocrReceipt(data: Buffer, mimeType: string): Promise<OcrResult> {
  try {
    if (mimeType === "application/pdf") {
      const text = await pdfText(data);
      if (text.replace(/\s/g, "").length < 20) {
        return { ok: false, reason: "This PDF looks like a scanned image, so its text couldn't be read. Enter the details yourself, or upload a photo of the receipt." };
      }
      return { ok: true, source: "pdf-text", fields: parseReceiptText(text), confidence: null, text };
    }
    if (!["image/jpeg", "image/png", "image/webp"].includes(mimeType)) {
      return { ok: false, reason: "Automatic reading works with JPG, PNG and PDF receipts. Enter the details yourself." };
    }
    const { text, confidence } = await recognizeImage(data);
    if (text.replace(/\s/g, "").length < 10) return { ok: false, reason: "No readable text was found on the receipt. Enter the details yourself." };
    return { ok: true, source: "ocr", fields: parseReceiptText(text), confidence, text };
  } catch (err) {
    console.error("[ocr] failed:", (err as Error).message);
    return { ok: false, reason: "The receipt couldn't be read automatically. Enter the details yourself." };
  }
}
