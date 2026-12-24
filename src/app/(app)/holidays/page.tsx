import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { can } from "@/server/auth/context";
import { listHolidays } from "@/server/services/holidays";
import { lookups } from "@/server/services/employees";
import { PageHeader } from "@/components/ui/primitives";
import { todayIn } from "@/lib/dates";
import { HolidayCalendar } from "./holiday-calendar";
import { HolidayManageBar } from "./holiday-manage";

export const metadata = { title: "Holidays" };

export default async function HolidaysPage({ searchParams }: { searchParams: Promise<{ year?: string; branch?: string; view?: string; month?: string }> }) {
  const sp = await searchParams;
  const ctx = await requireContext();
  const db = await getDb();
  const today = todayIn();
  const year = Number(sp.year) >= 2000 && Number(sp.year) <= 2100 ? Number(sp.year) : Number(today.slice(0, 4));
  const { branches } = await lookups(db);
  const branchId = sp.branch === "all" ? null : (branches.find((b) => b.id === sp.branch)?.id ?? ctx.employee?.branchId ?? null);
  const all = await listHolidays(db, { from: `${year}-01-01`, to: `${year}-12-31` });
  const years = await db.query.holidays.findMany({ columns: { date: true } });
  const yearSet = [...new Set([...years.map((h) => Number(h.date.slice(0, 4))), Number(today.slice(0, 4)), year])].sort();
  const manage = can(ctx, "holidays.manage");
  const branchOpts = branches.map((b) => ({ id: b.id, name: b.name, code: b.code }));
  return (
    <>
      <PageHeader
        title="Holidays"
        description={manage ? "Delhi and Bengaluru keep separate holiday lists. Everyone can see both." : "Holidays for both offices. Your own office is selected first."}
        actions={manage ? <HolidayManageBar branches={branchOpts} /> : undefined}
      />
      <HolidayCalendar
        holidays={all}
        branches={branchOpts}
        branchId={branchId}
        ownBranchId={ctx.employee?.branchId ?? null}
        year={year}
        years={yearSet}
        view={sp.view === "year" || sp.view === "list" ? sp.view : "month"}
        month={Number(sp.month) >= 1 && Number(sp.month) <= 12 ? Number(sp.month) : year === Number(today.slice(0, 4)) ? Number(today.slice(5, 7)) : 1}
        today={today}
        canManage={manage}
      />
    </>
  );
}
