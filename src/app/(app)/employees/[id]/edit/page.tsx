import { notFound } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { can } from "@/server/auth/context";
import { employeeOptions, getEmployee, lookups } from "@/server/services/employees";
import { PageHeader } from "@/components/ui/primitives";
import { EMPTY_SENSITIVE, EmployeeForm } from "../../employee-form";
import { files } from "@/server/db/schema";
import { eq } from "drizzle-orm";

export const metadata = { title: "Edit employee" };

export default async function EditEmployeePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requireContext();
  const db = await getDb();
  const data = await getEmployee(ctx, db, id).catch(() => null);
  if (!data || !can(ctx, "employees.edit", data.employee.branchId)) notFound();
  const e = data.employee;
  const [lk, managers] = await Promise.all([lookups(db), employeeOptions(db)]);
  const photo = e.photoFileId ? await db.query.files.findFirst({ where: eq(files.id, e.photoFileId) }) : null;
  const s = (v: string | null | undefined) => v ?? "";
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title={`Edit ${e.fullName}`} back={{ href: `/employees/${id}`, label: e.fullName }} />
      <EmployeeForm
        mode="edit"
        employeeId={id}
        initial={{
          employeeCode: e.employeeCode,
          fullName: e.fullName,
          officialEmail: e.officialEmail,
          personalEmail: s(e.personalEmail),
          phone: s(e.phone),
          dateOfBirth: s(e.dateOfBirth),
          joiningDate: s(e.joiningDate),
          departmentId: s(e.departmentId),
          designationId: s(e.designationId),
          employmentTypeId: s(e.employmentTypeId),
          reportingManagerId: s(e.reportingManagerId),
          branchId: e.branchId,
          address: s(e.address),
          emergencyContactName: s(e.emergencyContactName),
          emergencyContactPhone: s(e.emergencyContactPhone),
          emergencyContactRelation: s(e.emergencyContactRelation),
          photo: photo ? { id: photo.id, name: photo.originalName, size: photo.size, mimeType: photo.mimeType } : null,
          sensitive: data.sensitive
            ? {
                bankName: s(e.bankName),
                bankAccountName: s(e.bankAccountName),
                bankAccountNumber: s(e.bankAccountNumber),
                bankIfsc: s(e.bankIfsc),
                pan: s(e.pan),
                aadhaar: s(e.aadhaar),
                uan: s(e.uan),
                esicNumber: s(e.esicNumber),
                annualCtc: s(e.annualCtc),
              }
            : EMPTY_SENSITIVE,
        }}
        lookups={{ ...lk, branches: lk.branches.filter((b) => b.id === e.branchId || can(ctx, "employees.edit", b.id)) }}
        managers={managers}
        roles={[]}
        customFields={[]}
        canSensitive={data.sensitive}
        canAssignRoles={false}
      />
    </div>
  );
}
