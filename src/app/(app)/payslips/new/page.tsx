import { notFound } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { can } from "@/server/auth/context";
import { listTemplates, slipEmployeeOptions } from "@/server/services/salary";
import { getSetting } from "@/server/services/settings";
import { PageHeader } from "@/components/ui/primitives";
import { todayIn } from "@/lib/dates";
import { SlipEditor } from "../slip-editor";

export const metadata = { title: "New salary slip" };

export default async function NewSlipPage({ searchParams }: { searchParams: Promise<{ employee?: string }> }) {
  const sp = await searchParams;
  const ctx = await requireContext();
  const db = await getDb();
  if (!(await getSetting(db, "modules")).salary || !can(ctx, "salary.create")) notFound();
  const [employees, templates] = await Promise.all([slipEmployeeOptions(ctx, db), listTemplates(ctx, db)]);
  const emp = employees.find((e) => e.id === sp.employee);
  const today = todayIn();
  // Salary is usually paid for the month just finished.
  let y = Number(today.slice(0, 4));
  let m = Number(today.slice(5, 7)) - 1;
  if (m === 0) {
    m = 12;
    y -= 1;
  }
  const base = templates[0];
  return (
    <>
      <PageHeader title="New salary slip" back={{ href: "/payslips", label: "Salary slips" }} />
      <SlipEditor
        employees={employees.map((e) => ({ id: e.id, fullName: e.fullName, employeeCode: e.employeeCode, designation: e.designation }))}
        templates={templates.map((t) => ({ id: t.id, name: t.name, earnings: t.earnings, deductions: t.deductions }))}
        publish={null}
        initial={{
          id: null,
          employeeId: emp?.id ?? "",
          periodYear: y,
          periodMonth: m,
          issueDate: today,
          designation: emp?.designation ?? "",
          earnings: base ? base.earnings.map((l) => ({ ...l, amount: l.amount === "0" ? "" : l.amount })) : [{ label: "BASIC SALARY", amount: "" }],
          deductions: base ? base.deductions.map((l) => ({ ...l, amount: l.amount === "0" ? "" : l.amount })) : [],
          notes: "",
          revision: 1,
          revisionReason: null,
        }}
      />
    </>
  );
}
