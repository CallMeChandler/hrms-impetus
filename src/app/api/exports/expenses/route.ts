import { NextResponse, type NextRequest } from "next/server";
import { getContext } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { exportClaims } from "@/server/services/expenses";
import { contentDisposition } from "@/server/lib/http";
import { todayIn } from "@/lib/dates";

export async function GET(req: NextRequest) {
  const ctx = await getContext();
  if (!ctx) return new NextResponse("Sign in required", { status: 401 });
  const sp = req.nextUrl.searchParams;
  const date = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);
  try {
    const buf = await exportClaims(ctx, await getDb(), { from: date(sp.get("from")), to: date(sp.get("to")), status: sp.get("status") ?? undefined });
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": contentDisposition(`Expenses ${todayIn()}.xlsx`, false),
        "Cache-Control": "private, no-store",
      },
    });
  } catch {
    return new NextResponse("You don't have access to export expenses.", { status: 403 });
  }
}
