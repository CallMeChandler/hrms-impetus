import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { buildNav } from "@/server/nav";
import { getSetting } from "@/server/services/settings";
import { unreadCount } from "@/server/services/notifications";
import { approvalCounts } from "@/server/services/approvals";
import { Shell } from "@/components/shell/shell";

export const dynamic = "force-dynamic";

function roleLabel(roleKeys: string[], superadmin: boolean) {
  if (superadmin) return "Superadmin";
  if (roleKeys.includes("admin")) return "Admin";
  if (roleKeys.includes("hr")) return "HR";
  const custom = roleKeys.find((k) => k !== "employee");
  return custom ? custom.replace(/[-_]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) : "Employee";
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireContext();
  const db = await getDb();
  const [modules, unread, approvals] = await Promise.all([getSetting(db, "modules"), unreadCount(ctx, db), approvalCounts(ctx, db)]);
  const groups = buildNav(ctx, modules, { approvals: approvals.total });
  return (
    <Shell
      groups={groups}
      unread={unread}
      user={{
        name: ctx.employee?.fullName ?? ctx.user.displayName,
        email: ctx.user.email,
        photoUrl: ctx.employee?.photoFileId ? `/api/files/${ctx.employee.photoFileId}` : null,
        roleLabel: roleLabel(ctx.roleKeys, ctx.isSuperadmin),
        employeeId: ctx.employee?.id ?? null,
      }}
    >
      {children}
    </Shell>
  );
}
