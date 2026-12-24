import "server-only";
import path from "node:path";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Tx } from "../db";
import { files } from "../db/schema";
import { decryptBuffer, encryptBuffer, sha256Hex } from "./crypto";
import { env } from "../env";

/**
 * Private file storage. Files are encrypted at rest (AES-256-GCM) before they leave this process
 * and are only ever served through authorised route handlers.
 *
 * Two places can hold them:
 * - "local": a folder on a persistent disk (STORAGE_DIR). For a VPS or a host with a volume.
 * - "blob": a private Vercel Blob store. Needed on Vercel, where the disk is wiped between requests.
 *   The store only ever sees ciphertext, and private blobs can't be opened without the store token.
 */
function root() {
  return path.resolve(env().STORAGE_DIR);
}

export function storageDriver(): "local" | "blob" {
  const e = env();
  if (e.STORAGE_DRIVER) return e.STORAGE_DRIVER;
  return process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID ? "blob" : "local";
}

/** Fails loudly instead of writing files to a disk that will be wiped. */
function assertDurable() {
  if (process.env.VERCEL && storageDriver() === "local") {
    throw new Error(
      "File storage isn't set up: on Vercel, connect a private Blob store to the project so BLOB_READ_WRITE_TOKEN is set.",
    );
  }
}

async function putObject(key: string, body: Buffer) {
  assertDurable();
  if (storageDriver() === "blob") {
    const { put } = await import("@vercel/blob");
    await put(key, body, {
      access: "private",
      addRandomSuffix: false,
      contentType: "application/octet-stream",
      cacheControlMaxAge: 60,
    });
    return;
  }
  const full = path.join(root(), key);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, body, { mode: 0o600 });
}

async function getObject(key: string): Promise<Buffer | null> {
  if (storageDriver() === "blob") {
    const { get } = await import("@vercel/blob");
    const res = await get(key, { access: "private", useCache: false });
    if (!res || res.statusCode !== 200) return null;
    return Buffer.from(await new Response(res.stream).arrayBuffer());
  }
  const full = path.join(root(), key);
  if (!full.startsWith(root() + path.sep)) return null;
  return readFile(full);
}

export const ALLOWED_UPLOADS: Record<string, string[]> = {
  receipt: ["image/jpeg", "image/png", "application/pdf", "image/webp", "image/heic"],
  attachment: [
    "image/jpeg",
    "image/png",
    "image/webp",
    "application/pdf",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "text/plain",
  ],
  employee_document: [
    "image/jpeg",
    "image/png",
    "application/pdf",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ],
  photo: ["image/jpeg", "image/png", "image/webp"],
  official_asset: ["image/png"],
  import: [
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "text/csv",
    "application/vnd.ms-excel",
  ],
};

/** Vercel rejects request bodies over 4.5 MB, so uploads are capped lower there. */
export const MAX_UPLOAD_MB = process.env.VERCEL ? 4 : 15;
export const MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024;

/** Check magic bytes so a renamed executable can't pose as a PDF or image. */
export function sniffMime(buf: Buffer, declared: string): string | null {
  const b = buf.subarray(0, 12);
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b.subarray(0, 5).toString("latin1") === "%PDF-") return "application/pdf";
  if (b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP")
    return "image/webp";
  if (b.subarray(4, 12).toString("latin1").startsWith("ftyphei")) return "image/heic";
  if (b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04) {
    // ZIP container: docx / xlsx. Trust the declared OOXML type only.
    return declared.includes("openxmlformats") ? declared : null;
  }
  if (b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0) {
    return declared === "application/msword" || declared === "application/vnd.ms-excel" ? declared : null;
  }
  if (declared === "application/vnd.ms-excel" && !buf.subarray(0, 4096).includes(0)) return "text/csv";
  if (declared === "text/plain" || declared === "text/csv") {
    // Reject binary content masquerading as text.
    return buf.subarray(0, 4096).includes(0) ? null : declared;
  }
  return null;
}

export function sanitizeFilename(name: string): string {
  const base = path.basename(name).replace(/[^\w.\- ()]/g, "_").slice(0, 120);
  return base || "file";
}

export async function storeFile(
  tx: Tx,
  input: { data: Buffer; originalName: string; mimeType: string; category: string; uploadedBy: string | null },
) {
  const key = `${input.category}/${new Date().getFullYear()}/${randomUUID()}.bin`;
  await putObject(key, encryptBuffer(input.data));
  const [row] = await tx
    .insert(files)
    .values({
      category: input.category,
      originalName: sanitizeFilename(input.originalName),
      mimeType: input.mimeType,
      size: input.data.length,
      sha256: sha256Hex(input.data),
      storageKey: key,
      uploadedBy: input.uploadedBy,
    })
    .returning();
  return row;
}

export async function readStoredFile(tx: Tx, fileId: string) {
  const row = await tx.query.files.findFirst({ where: eq(files.id, fileId) });
  if (!row) return null;
  const blob = await getObject(row.storageKey);
  if (!blob) return null;
  return { file: row, data: decryptBuffer(blob) };
}
