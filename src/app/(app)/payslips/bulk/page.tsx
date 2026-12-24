import { notFound } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { can } from "@/server/auth/context";
import { listTemplates, slipEmployeeOptions } from "@/server/services/salary";
import { lookups } from "@/server/services/employees";
import { getSetting } from "@/server/services/settings";
import { PageHeader } from "@/components/ui/primitives";
import { LinkTabs } from "@/components/ui/menu";
import { todayIn } from "@/lib/dates";
import { BulkCreate, SalaryImport } from "./bulk-client";

export const metadata = { title: "Several salary slips" };

export default async function BulkPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const sp = await searchParams;
  const ctx = await requireContext();
  const db = await getDb();
  if (!(await getSetting(db, "modules")).salary || !can(ctx, "salary.create")) notFound();
  const [employees, templates, lk] = await Promise.all([slipEmployeeOptions(ctx, db), listTemplates(ctx, db), lookups(db)]);
  const today = todayIn();
  let y = Number(today.slice(0, 4));
  let m = Number(today.slice(5, 7)) - 1;
  if (m === 0) {
    m = 12;
    y -= 1;
  }
  const tpls = templates.map((t) => ({ id: t.id, name: t.name }));
  return (
    <>
      <PageHeader
        title="Several salary slips"
        description="Create drafts for many employees in one go. Every draft is checked and published individually, so nothing reaches employees by accident."
        back={{ href: "/payslips", label: "Salary slips" }}
      />
      <LinkTabs
        tabs={[
          { key: "copy", label: "From a template or last month" },
          { key: "import", label: "From an Excel sheet" },
        ]}
      />
      {sp.tab === "import" ? (
        <SalaryImport templates={tpls} defaults={{ year: y, month: m, issueDate: today }} />
      ) : (
        <BulkCreate
          employees={employees.map((e) => ({ id: e.id, fullName: e.fullName, employeeCode: e.employeeCode, branchId: e.branchId, designation: e.designation }))}
          branches={lk.branches.map((b) => ({ id: b.id, name: b.name }))}
          templates={tpls}
          defaults={{ year: y, month: m, issueDate: today }}
        />
      )}
    </>
  );
}
