import { NextResponse, type NextRequest } from "next/server";
import { getContext } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { previewPdf } from "@/server/services/salary";

/**
 * Watermarked draft preview. Never contains the real stamp or signature: only outlined boxes
 * showing where they would go.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse("Not found", { status: 404 });
  const ctx = await getContext();
  if (!ctx) return new NextResponse("Sign in required", { status: 401 });
  try {
    const sp = req.nextUrl.searchParams;
    const pdf = await previewPdf(ctx, await getDb(), id, { stamp: sp.get("stamp") === "1", signature: sp.get("signature") === "1" });
    return new NextResponse(new Uint8Array(pdf), {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": 'inline; filename="Preview.pdf"', "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
    });
  } catch {
    return new NextResponse("Not found", { status: 404 });
  }
}
