import "server-only";
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { env } from "../env";

const key = () => Buffer.from(env().FILE_ENCRYPTION_KEY, "base64");

/** AES-256-GCM. Output layout: [12-byte IV][16-byte auth tag][ciphertext]. */
export function encryptBuffer(plain: Buffer): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), enc]);
}

export function decryptBuffer(blob: Buffer): Buffer {
  const iv = blob.subarray(0, 12);
  const tag = blob.subarray(12, 28);
  const data = blob.subarray(28);
  const decipher = createDecipheriv("aes-256-gcm", key(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]);
}

/** Field-level encryption for sensitive identifiers (bank account, PAN, Aadhaar). */
export function encryptField(value: string | null | undefined): string | null {
  if (value === null || value === undefined || value === "") return null;
  return "v1:" + encryptBuffer(Buffer.from(value, "utf8")).toString("base64");
}

export function decryptField(value: string | null | undefined): string | null {
  if (!value) return null;
  if (!value.startsWith("v1:")) return null;
  try {
    return decryptBuffer(Buffer.from(value.slice(3), "base64")).toString("utf8");
  } catch {
    return null;
  }
}

export function maskTail(value: string | null, visible = 4): string | null {
  if (!value) return null;
  if (value.length <= visible) return "•".repeat(value.length);
  return "•".repeat(Math.min(8, value.length - visible)) + value.slice(-visible);
}

export function sha256Hex(data: Buffer | string): string {
  return createHash("sha256").update(data).digest("hex");
}

export function hmac(data: string): string {
  return createHmac("sha256", env().AUTH_SECRET).update(data).digest("hex");
}

export function safeEqualHex(a: string, b: string): boolean {
  const ab = Buffer.from(a, "hex");
  const bb = Buffer.from(b, "hex");
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

/** Short-lived signed tokens for download URLs: payload.expiry.signature */
export function signToken(payload: string, ttlSeconds: number): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const body = `${Buffer.from(payload).toString("base64url")}.${exp}`;
  return `${body}.${hmac(body)}`;
}

export function verifyToken(token: string): string | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [p, exp, sig] = parts;
  const body = `${p}.${exp}`;
  if (!/^[0-9a-f]+$/.test(sig) || !safeEqualHex(hmac(body), sig)) return null;
  if (Number(exp) < Math.floor(Date.now() / 1000)) return null;
  return Buffer.from(p, "base64url").toString("utf8");
}
