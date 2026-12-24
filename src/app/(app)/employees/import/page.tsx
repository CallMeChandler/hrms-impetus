import { notFound } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { can } from "@/server/auth/context";
import { PageHeader } from "@/components/ui/primitives";
import { ImportFlow } from "./import-flow";

export const metadata = { title: "Import employees" };

export default async function ImportEmployeesPage() {
  const ctx = await requireContext();
  if (!can(ctx, "employees.create")) notFound();
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title="Import employees"
        description="Add several people at once from an Excel or CSV file. You'll see every row checked before anything is saved."
        back={{ href: "/employees", label: "Employees" }}
      />
      <ImportFlow />
    </div>
  );
}
