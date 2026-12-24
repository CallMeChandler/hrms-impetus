import { NextResponse } from "next/server";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/auth/context";
import { employeeImportTemplate } from "@/server/services/employee-import";
import { contentDisposition } from "@/server/lib/http";

export async function GET() {
  const ctx = await getContext();
  if (!ctx || !can(ctx, "employees.create")) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const buf = await employeeImportTemplate();
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": contentDisposition("Employee import template.xlsx", false),
    },
  });
}
