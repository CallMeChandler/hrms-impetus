import { NextResponse, type NextRequest } from "next/server";
import { getContext } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { readSlipPdf } from "@/server/services/salary";
import { contentDisposition } from "@/server/lib/http";

/** The issued PDF of a published (or superseded) slip. Access is re-checked on every request. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse("Not found", { status: 404 });
  const ctx = await getContext();
  if (!ctx) return new NextResponse("Sign in required", { status: 401 });
  const pdf = await readSlipPdf(ctx, await getDb(), id);
  if (!pdf) return new NextResponse("Not found", { status: 404 });
  return new NextResponse(new Uint8Array(pdf.data), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": contentDisposition(pdf.name, req.nextUrl.searchParams.get("download") !== "1"),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
