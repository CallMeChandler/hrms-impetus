import Link from "next/link";
import { notFound } from "next/navigation";
import { FilePlus2, Layers } from "lucide-react";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { can } from "@/server/auth/context";
import { listSlips, listTemplates, mySlips } from "@/server/services/salary";
import { lookups } from "@/server/services/employees";
import { getSetting } from "@/server/services/settings";
import { smtpConfigured } from "@/server/env";
import { Card, PageHeader } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { LinkTabs } from "@/components/ui/menu";
import { MySlips, ScheduleEmailsButton, SlipTable, TemplatesPanel } from "./payslips-client";

export const metadata = { title: "Salary slips" };

export default async function PayslipsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const sp = await searchParams;
  const ctx = await requireContext();
  const db = await getDb();
  const modules = await getSetting(db, "modules");
  if (!modules.salary) notFound();

  const admin = can(ctx, "salary.view");
  const canCreate = can(ctx, "salary.create");
  const canPublish = can(ctx, "salary.publish");

  if (!admin) {
    const mine = await mySlips(ctx, db);
    return (
      <>
        <PageHeader title="Salary slips" description="Your published salary slips. Each one is a PDF you can open or download." />
        <MySlips slips={mine.map(slipRow)} />
      </>
    );
  }

  const tabs = [{ key: "all", label: "All slips" }];
  if (ctx.employee) tabs.push({ key: "mine", label: "My slips" });
  if (canCreate) tabs.push({ key: "templates", label: "Templates" });
  const tab = tabs.some((t) => t.key === sp.tab) ? sp.tab! : "all";

  return (
    <>
      <PageHeader
        title="Salary slips"
        description="Create, check and publish monthly salary slips. Employees only see a slip once it's published."
        actions={
          <>
            {canPublish && <ScheduleEmailsButton smtpReady={smtpConfigured()} />}
            {canCreate && (
              <>
                <Button variant="secondary" asChild>
                  <Link href="/payslips/bulk">
                    <Layers />
                    Several at once
                  </Link>
                </Button>
                <Button asChild>
                  <Link href="/payslips/new">
                    <FilePlus2 />
                    New salary slip
                  </Link>
                </Button>
              </>
            )}
          </>
        }
      />
      {tabs.length > 1 && <LinkTabs tabs={tabs} className="mb-5" />}
      {tab === "all" && <AllSlips ctx={ctx} />}
      {tab === "mine" && <MySlips slips={(await mySlips(ctx, db)).map(slipRow)} />}
      {tab === "templates" && <TemplatesPanel templates={(await listTemplates(ctx, db)).map((t) => ({ id: t.id, name: t.name, earnings: t.earnings, deductions: t.deductions }))} />}
    </>
  );
}

function slipRow(s: { id: string; periodYear: number; periodMonth: number; netPay: string; revision: number; publishedAt: Date | null; refNo: string }) {
  return { id: s.id, periodYear: s.periodYear, periodMonth: s.periodMonth, netPay: s.netPay, revision: s.revision, publishedAt: s.publishedAt?.toISOString() ?? null, refNo: s.refNo };
}

async function AllSlips({ ctx }: { ctx: Awaited<ReturnType<typeof requireContext>> }) {
  const db = await getDb();
  const [rows, lk] = await Promise.all([listSlips(ctx, db, {}), lookups(db)]);
  return (
    <Card className="overflow-hidden">
      <SlipTable
        rows={rows.map((r) => ({
          id: r.s.id,
          employeeName: r.s.employeeName,
          employeeCode: r.s.employeeCode,
          periodYear: r.s.periodYear,
          periodMonth: r.s.periodMonth,
          netPay: r.s.netPay,
          status: r.s.status,
          revision: r.s.revision,
          branchId: r.branchId,
          stamped: r.s.applyStamp,
          signed: r.s.applySignature,
          publisher: r.publisher,
        }))}
        branches={lk.branches.map((b) => ({ id: b.id, name: b.name }))}
        canCreate={can(ctx, "salary.create")}
      />
    </Card>
  );
}
