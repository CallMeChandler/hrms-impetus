import "server-only";
import { can, type Ctx } from "./auth/context";
import type { Settings } from "./services/settings";

export type NavIcon =
  | "home"
  | "inbox"
  | "users"
  | "clipboard"
  | "clock"
  | "plane"
  | "calendar"
  | "wallet"
  | "receipt"
  | "file"
  | "lifebuoy"
  | "megaphone"
  | "chart"
  | "shield"
  | "settings"
  | "history";

export type NavItem = { href: string; label: string; icon: NavIcon; badge?: number };
export type NavGroup = { label: string | null; items: NavItem[] };

export function anyApprovalPermission(ctx: Ctx) {
  return (
    can(ctx, "leave.approve") ||
    can(ctx, "leave.reject") ||
    can(ctx, "attendance.approve") ||
    can(ctx, "expenses.approve") ||
    can(ctx, "expenses.reimburse") ||
    can(ctx, "documents.generate") ||
    can(ctx, "grievances.manage")
  );
}

export function canOpenSettings(ctx: Ctx) {
  return (
    can(ctx, "settings.manage") ||
    can(ctx, "employees.manage") ||
    can(ctx, "leave.manage") ||
    can(ctx, "expenses.manage") ||
    can(ctx, "documents.manage") ||
    can(ctx, "official_assets.manage")
  );
}

export function buildNav(ctx: Ctx, modules: Settings["modules"], counts: { approvals: number }): NavGroup[] {
  const groups: NavGroup[] = [];
  const top: NavItem[] = [{ href: "/", label: "Home", icon: "home" }];
  if (anyApprovalPermission(ctx)) top.push({ href: "/approvals", label: "Approvals", icon: "inbox", badge: counts.approvals });
  groups.push({ label: null, items: top });

  const people: NavItem[] = [{ href: "/employees", label: can(ctx, "employees.view") ? "Employees" : "Directory", icon: "users" }];
  if (modules.onboarding && can(ctx, "onboarding.manage")) people.push({ href: "/onboarding", label: "Onboarding", icon: "clipboard" });
  groups.push({ label: "People", items: people });

  const time: NavItem[] = [];
  if (modules.attendance) time.push({ href: "/attendance", label: "Attendance", icon: "clock" });
  if (modules.leave) time.push({ href: "/leave", label: "Leave", icon: "plane" });
  time.push({ href: "/holidays", label: "Holidays", icon: "calendar" });
  groups.push({ label: "Time", items: time });

  const money: NavItem[] = [];
  if (modules.salary) money.push({ href: "/payslips", label: "Salary slips", icon: "wallet" });
  if (modules.expenses) money.push({ href: "/expenses", label: "Expenses", icon: "receipt" });
  if (money.length) groups.push({ label: "Pay", items: money });

  const work: NavItem[] = [];
  if (modules.documents) work.push({ href: "/documents", label: "Documents", icon: "file" });
  if (modules.helpdesk) work.push({ href: "/helpdesk", label: "Helpdesk", icon: "lifebuoy" });
  if (modules.announcements) work.push({ href: "/announcements", label: "Announcements", icon: "megaphone" });
  groups.push({ label: "Company", items: work });

  const admin: NavItem[] = [];
  if (can(ctx, "analytics.view")) admin.push({ href: "/analytics", label: "Analytics", icon: "chart" });
  if (ctx.isSuperadmin) admin.push({ href: "/admin/access", label: "Roles and access", icon: "shield" });
  if (canOpenSettings(ctx)) admin.push({ href: "/settings", label: "Settings", icon: "settings" });
  if (can(ctx, "audit.view")) admin.push({ href: "/admin/audit", label: "Audit log", icon: "history" });
  if (admin.length) groups.push({ label: "Admin", items: admin });
  return groups;
}
