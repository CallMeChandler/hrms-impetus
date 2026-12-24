"use client";
import { DataTable, type Column, type Filter } from "@/components/ui/data-table";
import { Avatar, Badge, StatusBadge } from "@/components/ui/primitives";
import { formatDate } from "@/lib/dates";

export type Row = {
  id: string;
  employeeCode: string;
  fullName: string;
  officialEmail: string;
  phone: string | null;
  photoFileId: string | null;
  status: string;
  joiningDate: string | null;
  branchId: string;
  branchName: string | null;
  departmentName: string | null;
  designationName: string | null;
  managerName: string | null;
  accountStatus: string | null;
  roles: string[];
};

export function EmployeeTable({
  rows,
  admin,
  branches,
  departments,
  toolbar,
}: {
  rows: Row[];
  admin: boolean;
  branches: { id: string; name: string }[];
  departments: string[];
  toolbar?: React.ReactNode;
}) {
  const columns: Column<Row>[] = [
    {
      key: "name",
      header: "Name",
      sortable: true,
      value: (r) => `${r.fullName} ${r.employeeCode} ${r.officialEmail}`,
      cell: (r) => (
        <div className="flex min-w-0 items-center gap-3">
          <Avatar name={r.fullName} photoUrl={r.photoFileId ? `/api/files/${r.photoFileId}` : null} size={34} />
          <div className="min-w-0">
            <p className="truncate font-medium text-ink-900">{r.fullName}</p>
            <p className="truncate text-[12px] text-ink-500">
              <span className="tnum">{r.employeeCode}</span>
              <span className="hidden sm:inline">, {r.officialEmail}</span>
            </p>
          </div>
        </div>
      ),
    },
    {
      key: "role",
      header: "Designation",
      sortable: true,
      value: (r) => `${r.designationName ?? ""} ${r.departmentName ?? ""}`.trim(),
      cell: (r) => (
        <div className="min-w-0">
          <p className="truncate text-ink-800">{r.designationName ?? <span className="text-ink-400">Not set</span>}</p>
          {r.departmentName && <p className="truncate text-[12px] text-ink-500">{r.departmentName}</p>}
        </div>
      ),
      hideBelow: "md",
    },
    { key: "branch", header: "Branch", sortable: true, value: (r) => r.branchName, cell: (r) => r.branchName, hideBelow: "sm" },
  ];
  if (admin) {
    columns.push(
      { key: "joined", header: "Joined", sortable: true, value: (r) => r.joiningDate, cell: (r) => <span className="tnum text-ink-700">{formatDate(r.joiningDate)}</span>, hideBelow: "lg" },
      {
        key: "status",
        header: "Status",
        sortable: true,
        value: (r) => r.status,
        cell: (r) => (
          <div className="flex flex-wrap items-center gap-1.5">
            <StatusBadge status={r.status} />
            {r.accountStatus === "inactive" && r.status !== "exited" && <Badge tone="outline">No sign-in</Badge>}
          </div>
        ),
      },
    );
  } else {
    columns.push({ key: "manager", header: "Reports to", value: (r) => r.managerName, cell: (r) => r.managerName ?? <span className="text-ink-400">None</span>, hideBelow: "lg" });
  }
  const filters: Filter<Row>[] = [
    { key: "branch", label: "All branches", options: branches.map((b) => ({ value: b.id, label: b.name })), match: (r, v) => r.branchId === v },
    { key: "department", label: "All departments", options: departments.map((d) => ({ value: d, label: d })), match: (r, v) => r.departmentName === v },
  ];
  if (admin)
    filters.push({
      key: "status",
      label: "Active and notice",
      options: [
        { value: "active", label: "Active" },
        { value: "notice", label: "Serving notice" },
        { value: "exited", label: "Exited" },
        { value: "all", label: "Everyone" },
      ],
      match: (r, v) => v === "all" || r.status === v,
      whenEmpty: (r) => r.status !== "exited",
    });
  return (
    <DataTable
      rows={rows}
      columns={columns}
      rowKey={(r) => r.id}
      rowHref={(r) => `/employees/${r.id}`}
      searchPlaceholder="Search by name, ID or email"
      filters={filters}
      toolbar={toolbar}
      initialSort={{ key: "name", dir: "asc" }}
      empty="No employees yet."
    />
  );
}
