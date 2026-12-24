import Link from "next/link";
import { Download, FileUp, UserPlus } from "lucide-react";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { can } from "@/server/auth/context";
import { listEmployees, lookups } from "@/server/services/employees";
import { Card, PageHeader } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { EmployeeTable } from "./employee-table";

export const metadata = { title: "Employees" };

export default async function EmployeesPage() {
  const ctx = await requireContext();
  const db = await getDb();
  const [{ rows, admin }, lk] = await Promise.all([listEmployees(ctx, db), lookups(db)]);
  const departments = [...new Set(rows.map((r) => r.departmentName).filter(Boolean))] as string[];
  const active = rows.filter((r) => r.status !== "exited").length;
  return (
    <>
      <PageHeader
        title={admin ? "Employees" : "Directory"}
        description={admin ? `${active} current ${active === 1 ? "employee" : "employees"} across ${lk.branches.length} offices.` : "Find colleagues across Delhi and Bengaluru."}
        actions={
          <>
            {can(ctx, "employees.export") && (
              <Button variant="secondary" asChild>
                <a href="/api/exports/employees">
                  <Download />
                  Export
                </a>
              </Button>
            )}
            {can(ctx, "employees.create") && (
              <>
                <Button variant="secondary" asChild>
                  <Link href="/employees/import">
                    <FileUp />
                    Import
                  </Link>
                </Button>
                <Button asChild>
                  <Link href="/employees/new">
                    <UserPlus />
                    Add employee
                  </Link>
                </Button>
              </>
            )}
          </>
        }
      />
      <Card className="overflow-hidden">
        <EmployeeTable rows={rows} admin={admin} branches={lk.branches.map((b) => ({ id: b.id, name: b.name }))} departments={departments} />
      </Card>
    </>
  );
}
