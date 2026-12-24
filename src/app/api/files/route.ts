import { NextResponse, type NextRequest } from "next/server";
import { getContext } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { uploadFile } from "@/server/services/files";
import { rateLimit } from "@/server/lib/audit";
import { toResult } from "@/server/lib/action";
import { sameOrigin } from "@/server/lib/http";

/** Authenticated multipart upload. Returns the private file id to attach to a record. */
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return NextResponse.json({ ok: false, error: "Cross-site request blocked." }, { status: 403 });
  const ctx = await getContext();
  if (!ctx) return NextResponse.json({ ok: false, error: "Sign in again." }, { status: 401 });
  const db = await getDb();
  if (!(await rateLimit(db, "upload", ctx.user.id, 120, 3600))) {
    return NextResponse.json({ ok: false, error: "Too many uploads. Try again later." }, { status: 429 });
  }
  try {
    const form = await req.formData();
    const file = form.get("file");
    const category = String(form.get("category") ?? "attachment");
    if (!(file instanceof File)) return NextResponse.json({ ok: false, error: "Choose a file to upload." }, { status: 400 });
    const data = Buffer.from(await file.arrayBuffer());
    const row = await uploadFile(ctx, db, { data, name: file.name, declaredType: file.type, category });
    return NextResponse.json({ ok: true, data: { id: row.id, name: row.originalName, size: row.size, mimeType: row.mimeType, sha256: row.sha256 } });
  } catch (err) {
    const r = toResult(err);
    return NextResponse.json(r, { status: 400 });
  }
}
