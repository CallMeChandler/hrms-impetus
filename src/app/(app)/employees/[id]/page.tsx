import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, Mail, MapPin, Pencil, Phone } from "lucide-react";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { can, isSelf } from "@/server/auth/context";
import { assignableRoles, getEmployee, rolesOfEmployee } from "@/server/services/employees";
import { fieldsForEmployee } from "@/server/services/custom-fields";
import { EMPLOYEE_DOC_TYPES, listEmployeeDocs } from "@/server/services/employee-docs";
import { getSetting } from "@/server/services/settings";
import { roles as rolesTable } from "@/server/db/schema";
import { Avatar, Badge, Card, CardHeader, DefinitionList, StatusBadge } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { LinkTabs } from "@/components/ui/menu";
import { formatDate, monthsOfService, todayIn } from "@/lib/dates";
import { formatINR } from "@/lib/money";
import { AdminMenu, CustomFieldsPanel, DocumentsPanel, RolesPanel, SelfEditButton } from "./profile-client";

export const metadata = { title: "Employee" };

function tenure(joining: string | null) {
  if (!joining) return null;
  const m = monthsOfService(joining, todayIn());
  if (m < 0) return `Joins ${formatDate(joining)}`;
  const y = Math.floor(m / 12);
  const r = m % 12;
  if (!y && !r) return "Joined this month";
  return [y ? `${y} ${y === 1 ? "year" : "years"}` : null, r ? `${r} ${r === 1 ? "month" : "months"}` : null].filter(Boolean).join(" ") + " at Impetus";
}

export default async function EmployeePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const ctx = await requireContext();
  const db = await getDb();
  const data = await getEmployee(ctx, db, id).catch(() => null);
  if (!data) notFound();
  const e = data.employee;
  const admin = data.access === "admin";
  const self = isSelf(ctx, id);
  const canEdit = can(ctx, "employees.edit", e.branchId);
  const canManage = can(ctx, "employees.manage", e.branchId);
  const modules = await getSetting(db, "modules");
  const tab = sp.tab ?? "profile";

  const tabs = [{ key: "profile", label: "Profile" }];
  if (admin || self) tabs.push({ key: "documents", label: "Documents" });
  if (canManage && data.accountId) tabs.push({ key: "access", label: "Roles" });

  const links: { href: string; label: string }[] = [];
  if (modules.documents && can(ctx, "documents.generate", e.branchId) && !self) links.push({ href: `/documents/new?employee=${id}`, label: "Issue a letter" });
  if (modules.salary && can(ctx, "salary.create", e.branchId) && !self) links.push({ href: `/payslips/new?employee=${id}`, label: "Create a salary slip" });
  if (modules.onboarding && can(ctx, "onboarding.manage", e.branchId)) links.push({ href: `/onboarding?employee=${id}`, label: "Onboarding and exit checklists" });
  if (can(ctx, "attendance.view", e.branchId)) links.push({ href: `/attendance?employee=${id}`, label: "Attendance" });

  return (
    <>
      <Link href="/employees" className="mb-3 inline-flex items-center gap-1 text-[12.5px] text-ink-500 hover:text-navy-700">
        <ChevronLeft className="size-3.5" aria-hidden />
        {admin ? "Employees" : "Directory"}
      </Link>
      <div className="mb-6 flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-4">
          <Avatar name={e.fullName} photoUrl={e.photoFileId ? `/api/files/${e.photoFileId}` : null} size={64} />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-[22px] font-semibold leading-tight text-ink-900">{e.fullName}</h1>
              {admin && e.status !== "active" && <StatusBadge status={e.status} />}
              {admin && data.accountStatus === "inactive" && e.status !== "exited" && <Badge tone="outline">Sign-in off</Badge>}
            </div>
            <p className="mt-1 text-[13.5px] text-ink-600">
              {[e.designationName, e.departmentName, e.branchName].filter(Boolean).join(", ")}
            </p>
            <p className="tnum mt-0.5 text-[12.5px] text-ink-500">
              {e.employeeCode}
              {admin && e.joiningDate ? `, ${tenure(e.joiningDate)}` : ""}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canEdit ? (
            <Button variant="secondary" asChild>
              <Link href={`/employees/${id}/edit`}>
                <Pencil />
                Edit
              </Link>
            </Button>
          ) : self ? (
            <SelfEditButton
              employeeId={id}
              initial={{
                personalEmail: e.personalEmail ?? "",
                phone: e.phone ?? "",
                address: e.address ?? "",
                emergencyContactName: e.emergencyContactName ?? "",
                emergencyContactPhone: e.emergencyContactPhone ?? "",
                emergencyContactRelation: e.emergencyContactRelation ?? "",
              }}
            />
          ) : null}
          {admin && (
            <AdminMenu
              employeeId={id}
              name={e.fullName}
              status={e.status}
              accountStatus={data.accountStatus}
              canArchive={can(ctx, "employees.archive", e.branchId) && !self}
              resignationDate={e.resignationDate}
              lastWorkingDate={e.lastWorkingDate}
              links={links}
            />
          )}
        </div>
      </div>

      {tabs.length > 1 && <LinkTabs tabs={tabs} />}

      {tab === "profile" && <ProfileTab ctx={{ admin, self }} data={data} customGroups={await fieldsForEmployee(ctx, db, id)} employeeId={id} />}
      {tab === "documents" && (admin || self) && (
        <Card className="overflow-hidden">
          <DocumentsPanel
            employeeId={id}
            isAdmin={admin}
            canEdit={canEdit}
            types={EMPLOYEE_DOC_TYPES}
            docs={(await listEmployeeDocs(ctx, db, id)).map((d) => ({
              id: d.d.id,
              title: d.d.title,
              docType: d.d.docType,
              fileId: d.d.fileId,
              name: d.name,
              size: d.size,
              createdAt: d.d.createdAt.toISOString(),
              uploader: d.uploader,
              visibleToEmployee: d.d.visibleToEmployee,
            }))}
          />
        </Card>
      )}
      {tab === "access" && canManage && data.accountId && (
        <Card className="max-w-2xl">
          <CardHeader title="Roles" description="Roles decide what someone can see and do in the portal." />
          <div className="px-5 pb-5">
            <RolesPanel
              employeeId={id}
              hasAccount={Boolean(data.accountId)}
              current={await rolesOfEmployee(db, id)}
              roles={await (async () => {
                const all = await db.select().from(rolesTable);
                const ok = new Set((await assignableRoles(ctx, db)).map((r) => r.id));
                return all
                  .sort((a, b) => (a.key === "employee" ? -1 : b.key === "employee" ? 1 : a.name.localeCompare(b.name)))
                  .map((r) => ({ id: r.id, key: r.key, name: r.name, description: r.description, assignable: ok.has(r.id) }));
              })()}
            />
          </div>
        </Card>
      )}
    </>
  );
}

type Data = NonNullable<Awaited<ReturnType<typeof getEmployee>>>;

function ProfileTab({
  ctx,
  data,
  customGroups,
  employeeId,
}: {
  ctx: { admin: boolean; self: boolean };
  data: Data;
  customGroups: Awaited<ReturnType<typeof fieldsForEmployee>>;
  employeeId: string;
}) {
  const e = data.employee;
  const priv = ctx.admin || ctx.self;
  const showSensitive = data.sensitive || ctx.self;
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="flex flex-col gap-4 lg:col-span-2">
        <Card>
          <CardHeader title="Work" />
          <div className="px-5 pb-5">
            <DefinitionList
              items={[
                { label: "Designation", value: e.designationName },
                { label: "Department", value: e.departmentName },
                { label: "Branch", value: e.branchName },
                { label: "Reports to", value: e.managerName },
                ...(priv
                  ? [
                      { label: "Employment type", value: e.employmentTypeName },
                      { label: "Joining date", value: formatDate(e.joiningDate, "long") },
                    ]
                  : []),
                ...(priv && e.resignationDate ? [{ label: "Resignation date", value: formatDate(e.resignationDate, "long") }] : []),
                ...(priv && e.lastWorkingDate ? [{ label: "Last working date", value: formatDate(e.lastWorkingDate, "long") }] : []),
                ...(ctx.admin && e.exitReason ? [{ label: "Exit reason", value: e.exitReason }] : []),
              ]}
            />
          </div>
        </Card>
        {priv && (
          <Card>
            <CardHeader title="Personal" description="Visible to the employee and HR." />
            <div className="px-5 pb-5">
              <DefinitionList
                items={[
                  { label: "Personal email", value: e.personalEmail },
                  { label: "Phone", value: e.phone },
                  { label: "Date of birth", value: formatDate(e.dateOfBirth, "long") },
                  { label: "Address", value: e.address },
                  {
                    label: "Emergency contact",
                    value: e.emergencyContactName ? `${e.emergencyContactName}${e.emergencyContactRelation ? ` (${e.emergencyContactRelation})` : ""}${e.emergencyContactPhone ? `, ${e.emergencyContactPhone}` : ""}` : null,
                  },
                ]}
              />
            </div>
          </Card>
        )}
        {showSensitive && (
          <Card>
            <CardHeader title="Bank and statutory" description={data.sensitive ? "Stored encrypted. Only people with access to sensitive details see the full numbers." : "Shown partly hidden. Ask HR to change these."} />
            <div className="px-5 pb-5">
              <DefinitionList
                items={[
                  { label: "Bank", value: e.bankName },
                  { label: "Account holder", value: e.bankAccountName },
                  { label: "Account number", value: e.bankAccountNumber ? <span className="tnum">{e.bankAccountNumber}</span> : null },
                  { label: "IFSC", value: e.bankIfsc },
                  { label: "PAN", value: e.pan },
                  { label: "Aadhaar", value: e.aadhaar },
                  { label: "UAN", value: e.uan },
                  { label: "ESIC number", value: e.esicNumber },
                  ...(data.sensitive ? [{ label: "Annual CTC", value: e.annualCtc ? <span className="tnum">{formatINR(e.annualCtc, { symbol: true })}</span> : null }] : []),
                ]}
              />
            </div>
          </Card>
        )}
        {customGroups.length > 0 && (
          <Card className="p-5">
            <CustomFieldsPanel
              employeeId={employeeId}
              groups={customGroups.map((g) => ({
                section: g.section?.name ?? null,
                items: g.items.map((i) => ({
                  field: { id: i.field.id, label: i.field.label, type: i.field.type, required: i.field.required, options: i.field.options, helpText: i.field.helpText },
                  value: i.value,
                  display: i.display,
                  editable: i.editable,
                })),
              }))}
            />
          </Card>
        )}
      </div>
      <div className="flex flex-col gap-4">
        <Card>
          <CardHeader title="Contact" />
          <ul className="flex flex-col gap-3 px-5 pb-5 text-[13.5px]">
            <li className="flex items-center gap-2.5">
              <Mail className="size-4 shrink-0 text-ink-400" aria-hidden />
              <a href={`mailto:${e.officialEmail}`} className="truncate text-navy-700 hover:underline">
                {e.officialEmail}
              </a>
            </li>
            {priv && e.phone && (
              <li className="flex items-center gap-2.5">
                <Phone className="size-4 shrink-0 text-ink-400" aria-hidden />
                <a href={`tel:${e.phone}`} className="text-ink-800 hover:underline">
                  {e.phone}
                </a>
              </li>
            )}
            <li className="flex items-center gap-2.5">
              <MapPin className="size-4 shrink-0 text-ink-400" aria-hidden />
              <span className="text-ink-800">{e.branchName} office</span>
            </li>
          </ul>
        </Card>
      </div>
    </div>
  );
}
