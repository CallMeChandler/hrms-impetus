import { NextResponse } from "next/server";
import { getContext } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { exportEmployees } from "@/server/services/employee-import";
import { contentDisposition } from "@/server/lib/http";
import { todayIn } from "@/lib/dates";

export async function GET() {
  const ctx = await getContext();
  if (!ctx) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  try {
    const buf = await exportEmployees(ctx, await getDb());
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": contentDisposition(`Employees ${todayIn()}.xlsx`, false),
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return NextResponse.json({ error: "You don't have access to export employee records." }, { status: 403 });
  }
}
