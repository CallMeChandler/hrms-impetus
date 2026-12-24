import { NextResponse, type NextRequest } from "next/server";
import { getContext } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { canReadFile } from "@/server/services/files";
import { readStoredFile } from "@/server/lib/storage";
import { contentDisposition } from "@/server/lib/http";
import { audit } from "@/server/lib/audit";

const INLINE = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);

/** Authorised file download. Every request re-checks access; responses are never cached publicly. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse("Not found", { status: 404 });
  const ctx = await getContext();
  if (!ctx) return new NextResponse("Sign in required", { status: 401 });
  const db = await getDb();
  if (!(await canReadFile(ctx, db, id))) return new NextResponse("Not found", { status: 404 });
  const stored = await readStoredFile(db, id);
  if (!stored) return new NextResponse("Not found", { status: 404 });
  const download = req.nextUrl.searchParams.get("download") === "1";
  if (stored.file.category !== "photo") {
    await audit(db, ctx, { action: "file.read", entityType: "file", entityId: id, summary: `Opened ${stored.file.originalName}` });
  }
  return new NextResponse(new Uint8Array(stored.data), {
    headers: {
      "Content-Type": stored.file.mimeType,
      "Content-Length": String(stored.data.length),
      "Content-Disposition": contentDisposition(stored.file.originalName, !download && INLINE.has(stored.file.mimeType)),
      "Cache-Control": stored.file.category === "photo" ? "private, max-age=300" : "private, no-store",
      "X-Content-Type-Options": "nosniff",
      // Browsers' built-in PDF viewers don't render inside a sandboxed CSP, so only non-PDFs get it.
      ...(stored.file.mimeType === "application/pdf" ? {} : { "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox" }),
    },
  });
}
