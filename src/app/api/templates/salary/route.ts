import { NextResponse, type NextRequest } from "next/server";
import { getContext } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { buildImportTemplate } from "@/server/services/salary";
import { contentDisposition } from "@/server/lib/http";

export async function GET(req: NextRequest) {
  const ctx = await getContext();
  if (!ctx) return new NextResponse("Sign in required", { status: 401 });
  const templateId = req.nextUrl.searchParams.get("template") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(templateId)) return new NextResponse("Choose a template", { status: 400 });
  try {
    const buf = await buildImportTemplate(ctx, await getDb(), templateId);
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": contentDisposition("Salary data template.xlsx", false),
        "Cache-Control": "private, no-store",
      },
    });
  } catch {
    return new NextResponse("Not allowed", { status: 403 });
  }
}
