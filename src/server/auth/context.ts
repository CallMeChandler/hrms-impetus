import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import type { Tx } from "../db";
import { employees, rolePermissions, roles, userPermissions, userRoles, users } from "../db/schema";
import { isSuperadminEmail } from "@/lib/email-policy";
import { ALL_PERMISSIONS, BRANCH_SCOPED_MODULES, type Permission } from "@/lib/permissions";

/** "all" = every branch; a Set = only those branch ids. Absent = not granted. */
export type Scope = "all" | Set<string>;

export type Ctx = {
  user: typeof users.$inferSelect;
  employee: typeof employees.$inferSelect | null;
  isSuperadmin: boolean;
  sessionId: string | null;
  elevatedUntil: Date | null;
  perms: Map<string, Scope>;
  roleKeys: string[];
  ip: string | null;
};

function mergeScope(a: Scope | undefined, b: Scope): Scope {
  if (!a) return b;
  if (a === "all" || b === "all") return "all";
  return new Set([...a, ...b]);
}

/** Resolve the effective permissions of a user from roles + individual grants/denials. */
export async function buildContext(
  db: Tx,
  userId: string,
  meta: { sessionId?: string | null; elevatedUntil?: Date | null; ip?: string | null } = {},
): Promise<Ctx | null> {
  const user = await db.query.users.findFirst({ where: eq(users.id, userId) });
  if (!user || user.status !== "active") return null;
  const employee = user.employeeId
    ? ((await db.query.employees.findFirst({ where: eq(employees.id, user.employeeId) })) ?? null)
    : null;
  if (employee && employee.status === "exited") return null;

  const superadmin = isSuperadminEmail(user.email);
  const perms = new Map<string, Scope>();
  const assigned = await db
    .select({ roleId: userRoles.roleId, branchIds: userRoles.branchIds, key: roles.key })
    .from(userRoles)
    .innerJoin(roles, eq(roles.id, userRoles.roleId))
    .where(eq(userRoles.userId, userId));

  if (superadmin) {
    for (const p of ALL_PERMISSIONS) perms.set(p, "all");
  } else {
    if (assigned.length) {
      const rp = await db
        .select()
        .from(rolePermissions)
        .where(
          inArray(
            rolePermissions.roleId,
            assigned.map((a) => a.roleId),
          ),
        );
      for (const a of assigned) {
        const scope: Scope = a.branchIds && a.branchIds.length ? new Set(a.branchIds) : "all";
        for (const p of rp.filter((x) => x.roleId === a.roleId)) {
          const mod = p.permission.split(".")[0];
          perms.set(p.permission, mergeScope(perms.get(p.permission), BRANCH_SCOPED_MODULES.has(mod) ? scope : "all"));
        }
      }
    }
    const individual = await db.select().from(userPermissions).where(eq(userPermissions.userId, userId));
    for (const g of individual.filter((x) => x.allow)) {
      const mod = g.permission.split(".")[0];
      const scope: Scope =
        BRANCH_SCOPED_MODULES.has(mod) && g.branchIds && g.branchIds.length ? new Set(g.branchIds) : "all";
      perms.set(g.permission, mergeScope(perms.get(g.permission), scope));
    }
    // Explicit denials win over everything except Superadmin.
    for (const d of individual.filter((x) => !x.allow)) perms.delete(d.permission);
  }

  return {
    user,
    employee,
    isSuperadmin: superadmin,
    sessionId: meta.sessionId ?? null,
    elevatedUntil: meta.elevatedUntil ?? null,
    perms,
    roleKeys: superadmin ? ["superadmin", ...assigned.map((a) => a.key)] : assigned.map((a) => a.key),
    ip: meta.ip ?? null,
  };
}

export class AuthError extends Error {
  constructor(
    message = "You don't have permission to do that.",
    public status: 401 | 403 = 403,
  ) {
    super(message);
  }
}

export class StepUpRequired extends Error {
  constructor() {
    super("For your security, confirm it's you with a one-time code first.");
  }
}

export function can(ctx: Ctx, perm: Permission, branchId?: string | null): boolean {
  const s = ctx.perms.get(perm);
  if (!s) return false;
  if (s === "all" || branchId === undefined) return true;
  return branchId !== null && s.has(branchId);
}

/** Branch filter for list queries: null = no restriction, [] = nothing allowed. */
export function branchFilter(ctx: Ctx, perm: Permission): string[] | null {
  const s = ctx.perms.get(perm);
  if (!s) return [];
  return s === "all" ? null : [...s];
}

export function assertCan(ctx: Ctx, perm: Permission, branchId?: string | null) {
  if (!can(ctx, perm, branchId)) throw new AuthError();
}

export function assertSuperadmin(ctx: Ctx) {
  if (!ctx.isSuperadmin) throw new AuthError("Only a Superadmin can do that.");
}

/** Sensitive Superadmin actions require a recent OTP re-verification (step-up). */
export function assertElevated(ctx: Ctx) {
  assertSuperadmin(ctx);
  assertRecentAuth(ctx);
}

/** Requires the user to have re-verified with an OTP in the last few minutes. */
export function assertRecentAuth(ctx: Ctx) {
  if (!ctx.elevatedUntil || ctx.elevatedUntil.getTime() < Date.now()) throw new StepUpRequired();
}

export function isSelf(ctx: Ctx, employeeId: string | null | undefined) {
  return Boolean(employeeId && ctx.employee && ctx.employee.id === employeeId);
}

/** Lists the users (with display name) holding a permission. Used for routing notifications. */
export async function usersWithPermission(db: Tx, perm: Permission, branchId?: string | null) {
  const all = await db.select().from(users).where(eq(users.status, "active"));
  const out: (typeof users.$inferSelect)[] = [];
  for (const u of all) {
    const c = await buildContext(db, u.id);
    if (c && can(c, perm, branchId ?? undefined)) out.push(u);
  }
  return out;
}

export async function getUserByEmployee(db: Tx, employeeId: string) {
  return db.query.users.findFirst({ where: and(eq(users.employeeId, employeeId), eq(users.status, "active")) });
}
