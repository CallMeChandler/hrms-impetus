import { notFound } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { can } from "@/server/auth/context";
import { assignableRoles, employeeOptions, lookups } from "@/server/services/employees";
import { listDefinitions } from "@/server/services/custom-fields";
import { PageHeader } from "@/components/ui/primitives";
import { EMPTY_SENSITIVE, EmployeeForm } from "../employee-form";

export const metadata = { title: "Add employee" };

export default async function NewEmployeePage() {
  const ctx = await requireContext();
  if (!can(ctx, "employees.create")) notFound();
  const db = await getDb();
  const [lk, managers, roles, defs] = await Promise.all([lookups(db), employeeOptions(db), assignableRoles(ctx, db), listDefinitions(db)]);
  const branches = lk.branches.filter((b) => can(ctx, "employees.create", b.id));
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="Add an employee" description="Only the starred fields are needed now. You can fill in the rest later." back={{ href: "/employees", label: "Employees" }} />
      <EmployeeForm
        mode="create"
        initial={{
          employeeCode: "",
          fullName: "",
          officialEmail: "",
          personalEmail: "",
          phone: "",
          dateOfBirth: "",
          joiningDate: "",
          departmentId: "",
          designationId: "",
          employmentTypeId: "",
          reportingManagerId: "",
          branchId: branches.length === 1 ? branches[0].id : "",
          address: "",
          emergencyContactName: "",
          emergencyContactPhone: "",
          emergencyContactRelation: "",
          photo: null,
          sensitive: EMPTY_SENSITIVE,
        }}
        lookups={{ ...lk, branches }}
        managers={managers}
        roles={roles}
        customFields={defs.fields.map((f) => ({ id: f.id, label: f.label, type: f.type, required: f.required, options: f.options, helpText: f.helpText, defaultValue: f.defaultValue }))}
        canSensitive={can(ctx, "employees.sensitive")}
        canAssignRoles={can(ctx, "employees.manage")}
      />
    </div>
  );
}
