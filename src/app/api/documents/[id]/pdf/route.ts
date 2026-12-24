import { NextResponse, type NextRequest } from "next/server";
import { getContext } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { readDocumentPdf } from "@/server/services/documents";
import { contentDisposition } from "@/server/lib/http";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse("Not found", { status: 404 });
  const ctx = await getContext();
  if (!ctx) return new NextResponse("Sign in required", { status: 401 });
  try {
    const pdf = await readDocumentPdf(ctx, await getDb(), id);
    return new NextResponse(new Uint8Array(pdf.data), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": contentDisposition(pdf.name, req.nextUrl.searchParams.get("download") !== "1"),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new NextResponse("Not found", { status: 404 });
  }
}
