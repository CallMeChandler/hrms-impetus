export type Audience = { branchIds: string[] | null; departmentIds: string[] | null };

/** Whether an employee falls inside an office/department audience. Empty lists mean everyone. */
export function inAudience(a: Audience, emp: { branchId: string; departmentId: string | null } | null) {
  if (!emp) return true; // accounts without an employee record (e.g. external Superadmin) see everything
  if (a.branchIds?.length && !a.branchIds.includes(emp.branchId)) return false;
  if (a.departmentIds?.length && (!emp.departmentId || !a.departmentIds.includes(emp.departmentId))) return false;
  return true;
}
