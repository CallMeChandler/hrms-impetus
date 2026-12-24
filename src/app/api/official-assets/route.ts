import { NextResponse, type NextRequest } from "next/server";
import { getContext } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { uploadAsset } from "@/server/services/official-assets";
import { toResult } from "@/server/lib/action";
import { sameOrigin } from "@/server/lib/http";

/** Upload a new version of the company stamp or signature. Needs official_assets.manage and a fresh OTP. */
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return NextResponse.json({ ok: false, error: "Cross-site request blocked." }, { status: 403 });
  const ctx = await getContext();
  if (!ctx) return NextResponse.json({ ok: false, error: "Sign in again." }, { status: 401 });
  try {
    const form = await req.formData();
    const file = form.get("file");
    const kind = String(form.get("kind"));
    const label = String(form.get("label") ?? "").slice(0, 120) || (kind === "stamp" ? "Company stamp" : "Authorised signature");
    if (kind !== "stamp" && kind !== "signature") return NextResponse.json({ ok: false, error: "Choose stamp or signature." }, { status: 400 });
    if (!(file instanceof File)) return NextResponse.json({ ok: false, error: "Choose a PNG file." }, { status: 400 });
    const row = await uploadAsset(ctx, await getDb(), kind, Buffer.from(await file.arrayBuffer()), label);
    return NextResponse.json({ ok: true, data: { id: row.id, version: row.version } });
  } catch (err) {
    return NextResponse.json(toResult(err), { status: 400 });
  }
}
