import { NextResponse, type NextRequest } from "next/server";
import ExcelJS from "exceljs";
import { getContext } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { attendanceRows } from "@/server/services/attendance";
import { addTableSheet, workbookBuffer } from "@/server/lib/sheets";
import { audit } from "@/server/lib/audit";
import { contentDisposition } from "@/server/lib/http";
import { formatTime, monthRange, todayIn } from "@/lib/dates";

export async function GET(req: NextRequest) {
  const ctx = await getContext();
  if (!ctx) return new NextResponse("Sign in required", { status: 401 });
  const sp = req.nextUrl.searchParams;
  const today = todayIn();
  const month = /^\d{4}-\d{2}$/.test(sp.get("month") ?? "") ? sp.get("month")! : today.slice(0, 7);
  const { from, to } = monthRange(Number(month.slice(0, 4)), Number(month.slice(5, 7)));
  const branch = sp.get("branch");
  try {
    const db = await getDb();
    const rows = await attendanceRows(ctx, db, from, to, branch && /^[0-9a-f-]{36}$/i.test(branch) ? branch : null);
    const wb = new ExcelJS.Workbook();
    addTableSheet(
      wb,
      `Attendance ${month}`,
      [
        { header: "Date", key: "date", width: 12 },
        { header: "Employee", key: "name", width: 24 },
        { header: "Employee ID", key: "code", width: 14 },
        { header: "Office", key: "branch", width: 12 },
        { header: "Status", key: "status", width: 12 },
        { header: "Mode", key: "mode", width: 10 },
        { header: "Check in", key: "in", width: 10 },
        { header: "Check out", key: "out", width: 10 },
        { header: "Hours worked", key: "hours", width: 13 },
        { header: "Late", key: "late", width: 8 },
        { header: "Left early", key: "early", width: 10 },
        { header: "Source", key: "source", width: 12 },
        { header: "Note", key: "note", width: 30 },
      ],
      rows.map(({ r, employeeName, employeeCode, branchName }) => ({
        date: r.date,
        name: employeeName,
        code: employeeCode,
        branch: branchName,
        status: r.status,
        mode: r.workMode === "wfh" ? "WFH" : "Office",
        in: r.checkInAt ? formatTime(r.checkInAt) : "",
        out: r.checkOutAt ? formatTime(r.checkOutAt) : "",
        hours: r.workedMinutes ? Math.round((r.workedMinutes / 60) * 100) / 100 : null,
        late: r.isLate ? "Yes" : "",
        early: r.isEarlyExit ? "Yes" : "",
        source: r.source,
        note: r.note,
      })),
    );
    await audit(db, ctx, { action: "attendance.export", entityType: "attendance", summary: `Exported attendance for ${month} (${rows.length} rows)` });
    return new NextResponse(new Uint8Array(await workbookBuffer(wb)), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": contentDisposition(`Attendance ${month}.xlsx`, false),
        "Cache-Control": "private, no-store",
      },
    });
  } catch {
    return new NextResponse("You don't have access to export attendance.", { status: 403 });
  }
}
