import { notFound } from "next/navigation";
import { inArray } from "drizzle-orm";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { getBalances } from "@/server/services/leave";
import { getSetting } from "@/server/services/settings";
import { leaveTypes } from "@/server/db/schema";
import { PageHeader } from "@/components/ui/primitives";
import { todayIn } from "@/lib/dates";
import { ApplyForm } from "./apply-form";

export const metadata = { title: "Apply for leave" };

export default async function ApplyLeavePage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const sp = await searchParams;
  const ctx = await requireContext();
  const db = await getDb();
  if (!(await getSetting(db, "modules")).leave || !ctx.employee) notFound();
  const balances = (await getBalances(db, ctx.employee.id)).filter((b) => b.eligible);
  const extra = balances.length ? await db.select({ id: leaveTypes.id, attachmentAfterDays: leaveTypes.attachmentAfterDays }).from(leaveTypes).where(inArray(leaveTypes.id, balances.map((b) => b.leaveTypeId))) : [];
  const after = new Map(extra.map((e) => [e.id, e.attachmentAfterDays === null ? null : Number(e.attachmentAfterDays)]));
  const today = todayIn();
  const start = /^\d{4}-\d{2}-\d{2}$/.test(sp.date ?? "") ? sp.date! : today;
  return (
    <>
      <PageHeader title="Apply for leave" back={{ href: "/leave", label: "Leave" }} />
      <ApplyForm
        initialDate={start}
        types={balances.map((b) => ({
          id: b.leaveTypeId,
          name: b.name,
          color: b.color,
          unlimited: b.unlimited,
          available: b.available,
          allowHalfDay: b.allowHalfDay,
          paid: b.paid,
          attachmentAfterDays: after.get(b.leaveTypeId) ?? null,
        }))}
      />
    </>
  );
}
