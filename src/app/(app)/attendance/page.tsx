import { notFound } from "next/navigation";
import { Download } from "lucide-react";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { can, isSelf } from "@/server/auth/context";
import { assertCanViewAttendance, dayBoard, monthView, myCorrections, summarize, todayRecord } from "@/server/services/attendance";
import { approvalInbox } from "@/server/services/approvals";
import { getSetting } from "@/server/services/settings";
import { lookups } from "@/server/services/employees";
import { employees } from "@/server/db/schema";
import { eq } from "drizzle-orm";
import { Card, CardHeader, PageHeader, Stat } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { LinkTabs } from "@/components/ui/menu";
import { MONTHS, todayIn } from "@/lib/dates";
import { CheckInControls, WorkedSince } from "../dashboard/dashboard-client";
import { CorrectionQueue, CorrectionRequests, DayBoard, MonthCalendar } from "./attendance-client";

export const metadata = { title: "Attendance" };

function hm(mins: number) {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h}h ${String(m).padStart(2, "0")}m`;
}

export default async function AttendancePage({ searchParams }: { searchParams: Promise<{ tab?: string; month?: string; employee?: string; date?: string; branch?: string }> }) {
  const sp = await searchParams;
  const ctx = await requireContext();
  const db = await getDb();
  if (!(await getSetting(db, "modules")).attendance) notFound();
  const settings = await getSetting(db, "attendance");
  const today = todayIn();
  const canTeam = can(ctx, "attendance.view");
  const canReview = can(ctx, "attendance.approve") || can(ctx, "attendance.reject");
  const inbox = canReview ? (await approvalInbox(ctx, db)).attendance : [];

  const tabs: { key: string; label: string; count?: number }[] = [];
  if (ctx.employee) tabs.push({ key: "mine", label: "My attendance" });
  if (canTeam) tabs.push({ key: "team", label: "Team" });
  if (canReview) tabs.push({ key: "corrections", label: "Corrections", count: inbox.length });
  const viewing = sp.employee && /^[0-9a-f-]{36}$/i.test(sp.employee) && !isSelf(ctx, sp.employee) ? sp.employee : null;
  const tab = viewing ? "person" : (tabs.find((t) => t.key === sp.tab)?.key ?? tabs[0]?.key);
  if (!tab) notFound();

  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month ?? "") ? sp.month! : today.slice(0, 7);
  const [y, m] = [Number(month.slice(0, 4)), Number(month.slice(5, 7))];

  let body: React.ReactNode = null;
  let title = "Attendance";
  let back: { href: string; label: string } | undefined;

  if (tab === "mine" || tab === "person") {
    const employeeId = tab === "person" ? viewing! : ctx.employee!.id;
    if (tab === "person") {
      await assertCanViewAttendance(ctx, db, employeeId).catch(() => notFound());
      const e = await db.query.employees.findFirst({ where: eq(employees.id, employeeId) });
      if (!e) notFound();
      title = `${e.fullName}'s attendance`;
      back = { href: `/employees/${e.id}`, label: e.fullName };
    }
    const [cells, rec, corrections] = await Promise.all([monthView(db, employeeId, y, m), tab === "mine" ? todayRecord(db, employeeId) : null, tab === "mine" ? myCorrections(ctx, db) : []]);
    const s = summarize(cells);
    const branch = (await lookups(db)).branches.find((b) => b.id === (tab === "mine" ? ctx.employee!.branchId : undefined));
    body = (
      <div className="flex flex-col gap-5">
        {tab === "mine" && settings.selfCheckIn && (
          <Card className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-[12.5px] font-medium text-ink-500">Today{branch ? `, office hours ${branch.officeStart} to ${branch.officeEnd}` : ""}</p>
              <p className="mt-1 text-[18px] font-semibold text-ink-900">
                {rec?.checkOutAt ? `Done for the day, ${hm(rec.workedMinutes ?? 0)} worked` : rec?.checkInAt ? <WorkedSince since={rec.checkInAt.toISOString()} /> : "Not checked in yet"}
              </p>
              {rec?.isLate && <p className="mt-0.5 text-[12.5px] text-warn-700">Checked in after the grace period.</p>}
            </div>
            <CheckInControls checkedIn={Boolean(rec?.checkInAt)} checkedOut={Boolean(rec?.checkOutAt)} allowWfh={settings.allowWorkFromHome} />
          </Card>
        )}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Days present" value={s.present + s.wfh + s.half_day / 2} sub={s.wfh ? `${s.wfh} from home` : `of ${s.workingDays} working days so far`} />
          <Stat label="On leave" value={s.leave + s.half_day / 2} />
          <Stat label="Late arrivals" value={s.late} tone={s.late > 2 ? "attention" : "default"} />
          <Stat label="Hours worked" value={hm(s.workedMinutes)} />
        </div>
        <MonthCalendar cells={cells} year={y} month={m} today={today} canRequest={tab === "mine"} allowWfh={settings.allowWorkFromHome} canEdit={tab === "person" && can(ctx, "attendance.edit")} employeeId={employeeId} />
        {tab === "mine" && corrections.length > 0 && <CorrectionRequests rows={corrections.map((c) => ({ id: c.id, date: c.date, status: c.status, reason: c.reason, reviewNote: c.reviewNote }))} />}
      </div>
    );
  } else if (tab === "team") {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(sp.date ?? "") ? sp.date! : today;
    const lk = await lookups(db);
    const branchId = lk.branches.find((b) => b.id === sp.branch)?.id ?? null;
    const board = await dayBoard(ctx, db, date, branchId);
    body = (
      <DayBoard
        date={date}
        today={today}
        branchId={branchId}
        branches={lk.branches.map((b) => ({ id: b.id, name: b.name }))}
        canEdit={can(ctx, "attendance.edit")}
        rows={board.map((r) => ({
          id: r.id,
          fullName: r.fullName,
          employeeCode: r.employeeCode,
          photoFileId: r.photoFileId,
          branchName: r.branchName,
          status: r.status,
          label: r.label ?? null,
          checkInAt: r.checkInAt?.toISOString() ?? null,
          checkOutAt: r.checkOutAt?.toISOString() ?? null,
          isLate: r.isLate,
          workedMinutes: r.workedMinutes,
        }))}
      />
    );
  } else if (tab === "corrections") {
    body = (
      <Card className="overflow-hidden">
        <CardHeader title="Correction requests" description="Employees asking to fix a missed or wrong check-in." />
        <CorrectionQueue rows={inbox.map((c) => ({ ...c, createdAt: c.createdAt.toISOString() }))} />
      </Card>
    );
  }

  return (
    <>
      <PageHeader
        title={title}
        back={back}
        description={tab === "team" ? "Who's in, who's away and who hasn't checked in yet." : tab === "corrections" ? undefined : `${MONTHS[m - 1]} ${y}`}
        actions={
          can(ctx, "attendance.export") && tab === "team" ? (
            <Button variant="secondary" asChild>
              <a href={`/api/exports/attendance?month=${month}`}>
                <Download />
                Export {MONTHS[m - 1]}
              </a>
            </Button>
          ) : undefined
        }
      />
      {!viewing && tabs.length > 1 && <LinkTabs tabs={tabs} />}
      {body}
    </>
  );
}
