import { NextResponse } from "next/server";
import { getContext } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { readAssetImage } from "@/server/services/official-assets";

/** Preview of an official asset for people who manage them. Never cached, never public. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getContext();
  if (!ctx) return new NextResponse("Not found", { status: 404 });
  const { id } = await params;
  try {
    const data = await readAssetImage(ctx, await getDb(), id);
    if (!data) return new NextResponse("Not found", { status: 404 });
    return new NextResponse(new Uint8Array(data), {
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "no-store, private",
        "Content-Disposition": "inline",
        "X-Robots-Tag": "noindex",
      },
    });
  } catch {
    return new NextResponse("Not found", { status: 404 });
  }
}
