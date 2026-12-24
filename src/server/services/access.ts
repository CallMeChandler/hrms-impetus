import "server-only";
import { and, asc, eq } from "drizzle-orm";
import type { Tx } from "../db";
import { branches, employees, rolePermissions, roles, userPermissions, userRoles, users } from "../db/schema";
import { AuthError, assertElevated, assertSuperadmin, buildContext, type Ctx } from "../auth/context";
import { revokeUserSessions } from "../auth/session-revoke";
import { audit } from "../lib/audit";
import { UserError } from "../lib/errors";
import { ALL_PERMISSIONS, BRANCH_SCOPED_MODULES, isKnownPermission, permissionLabel } from "@/lib/permissions";
import { isSuperadminEmail } from "@/lib/email-policy";

/**
 * Roles and permissions. Only the two fixed Superadmins can change them, and every change
 * needs a fresh OTP re-verification (step-up). Superadmin status itself is not a role and
 * can't be granted here: it comes from a fixed allow-list in code.
 */

export async function listRoles(ctx: Ctx, db: Tx) {
  assertSuperadmin(ctx);
  const all = await db.select().from(roles).orderBy(asc(roles.isSystem), asc(roles.name));
  const perms = await db.select().from(rolePermissions);
  const members = await db.select({ roleId: userRoles.roleId, userId: userRoles.userId }).from(userRoles);
  return all.map((r) => ({
    ...r,
    permissions: perms.filter((p) => p.roleId === r.id).map((p) => p.permission),
    memberCount: members.filter((m) => m.roleId === r.id).length,
  }));
}

function cleanPermissions(list: string[]) {
  const out = [...new Set(list)].filter((p) => isKnownPermission(p) && ALL_PERMISSIONS.includes(p));
  if (out.length !== new Set(list).size) throw new UserError("Some permissions aren't recognised.");
  return out;
}

export async function saveRole(ctx: Ctx, db: Tx, input: { id?: string | null; name: string; description: string | null; permissions: string[] }) {
  assertElevated(ctx);
  const name = input.name.trim();
  if (!name) throw new UserError("Give the role a name.", { name: "Required" });
  if (/super\s*-?\s*admin/i.test(name)) throw new UserError("Superadmin isn't a role that can be created or assigned.", { name: "Reserved name" });
  const permissions = cleanPermissions(input.permissions);
  return db.transaction(async (tx) => {
    let role: typeof roles.$inferSelect;
    let before: string[] = [];
    if (input.id) {
      const cur = await tx.query.roles.findFirst({ where: eq(roles.id, input.id) });
      if (!cur) throw new UserError("This role no longer exists.");
      before = (await tx.select().from(rolePermissions).where(eq(rolePermissions.roleId, cur.id))).map((p) => p.permission);
      [role] = await tx.update(roles).set({ name: cur.isSystem ? cur.name : name, description: input.description }).where(eq(roles.id, cur.id)).returning();
      await tx.delete(rolePermissions).where(eq(rolePermissions.roleId, cur.id));
    } else {
      let key = name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "role";
      const taken = new Set((await tx.select({ k: roles.key }).from(roles)).map((r) => r.k));
      for (let i = 2; taken.has(key); i++) key = `${key.replace(/_\d+$/, "")}_${i}`;
      const dupeName = await tx.query.roles.findFirst({ where: eq(roles.name, name) });
      if (dupeName) throw new UserError("A role with this name already exists.", { name: "Already in use" });
      [role] = await tx.insert(roles).values({ key, name, description: input.description, isSystem: false }).returning();
    }
    if (permissions.length) await tx.insert(rolePermissions).values(permissions.map((permission) => ({ roleId: role.id, permission })));
    const added = permissions.filter((p) => !before.includes(p));
    const removed = before.filter((p) => !permissions.includes(p));
    await audit(tx, ctx, {
      action: input.id ? "role.update" : "role.create",
      entityType: "role",
      entityId: role.id,
      summary: input.id ? `Changed role "${role.name}": ${added.length} added, ${removed.length} removed` : `Created role "${role.name}" with ${permissions.length} permissions`,
      metadata: { added, removed },
    });
    return role;
  });
}

export async function deleteRole(ctx: Ctx, db: Tx, id: string) {
  assertElevated(ctx);
  const role = await db.query.roles.findFirst({ where: eq(roles.id, id) });
  if (!role) throw new UserError("This role no longer exists.");
  if (role.isSystem) throw new UserError("Built-in roles can't be deleted. You can change their permissions instead.");
  const members = await db.select().from(userRoles).where(eq(userRoles.roleId, id));
  if (members.length) throw new UserError(`${members.length} ${members.length === 1 ? "person has" : "people have"} this role. Remove it from them first.`);
  await db.delete(roles).where(eq(roles.id, id));
  await audit(db, ctx, { action: "role.delete", entityType: "role", entityId: id, summary: `Deleted role "${role.name}"` });
}

/** Everyone with an account, with their roles and individual grants. */
export async function listPeopleAccess(ctx: Ctx, db: Tx) {
  assertSuperadmin(ctx);
  const people = await db
    .select({ u: users, employeeName: employees.fullName, employeeCode: employees.employeeCode, branchId: employees.branchId, employeeStatus: employees.status })
    .from(users)
    .leftJoin(employees, eq(employees.id, users.employeeId))
    .orderBy(asc(users.displayName));
  const ur = await db.select({ userId: userRoles.userId, roleId: userRoles.roleId, branchIds: userRoles.branchIds, name: roles.name, key: roles.key }).from(userRoles).innerJoin(roles, eq(roles.id, userRoles.roleId));
  const up = await db.select().from(userPermissions);
  return people.map((p) => ({
    id: p.u.id,
    email: p.u.email,
    displayName: p.u.displayName,
    status: p.u.status,
    lastLoginAt: p.u.lastLoginAt,
    employeeId: p.u.employeeId,
    employeeName: p.employeeName,
    employeeCode: p.employeeCode,
    branchId: p.branchId,
    employeeStatus: p.employeeStatus,
    isSuperadmin: isSuperadminEmail(p.u.email),
    roles: ur.filter((r) => r.userId === p.u.id),
    grants: up.filter((g) => g.userId === p.u.id),
  }));
}

export async function getPersonAccess(ctx: Ctx, db: Tx, userId: string) {
  assertSuperadmin(ctx);
  const list = await listPeopleAccess(ctx, db);
  const person = list.find((p) => p.id === userId);
  if (!person) throw new UserError("This account no longer exists.");
  const effective = await buildContext(db, userId);
  const branchRows = await db.select({ id: branches.id, name: branches.name }).from(branches);
  const branchName = new Map(branchRows.map((b) => [b.id, b.name]));
  return {
    person,
    effective: effective
      ? [...effective.perms.entries()].map(([perm, scope]) => ({
          perm,
          label: permissionLabel(perm),
          scope: scope === "all" ? "All branches" : [...scope].map((id) => branchName.get(id) ?? "Unknown").join(", "),
        }))
      : [],
  };
}

function cleanBranchIds(ids: string[] | null | undefined, validIds: Set<string>) {
  if (!ids || !ids.length) return null;
  const out = [...new Set(ids)];
  if (out.some((id) => !validIds.has(id))) throw new UserError("Choose valid branches.");
  return out;
}

export async function setUserRoles(ctx: Ctx, db: Tx, userId: string, assignments: { roleId: string; branchIds: string[] | null }[]) {
  assertElevated(ctx);
  const target = await db.query.users.findFirst({ where: eq(users.id, userId) });
  if (!target) throw new UserError("This account no longer exists.");
  if (isSuperadminEmail(target.email)) throw new UserError("Superadmins already have every permission.");
  const validRoles = new Map((await db.select().from(roles)).map((r) => [r.id, r]));
  const validBranches = new Set((await db.select({ id: branches.id }).from(branches)).map((b) => b.id));
  const clean = assignments.map((a) => {
    if (!validRoles.has(a.roleId)) throw new UserError("One of the roles no longer exists.");
    return { roleId: a.roleId, branchIds: cleanBranchIds(a.branchIds, validBranches) };
  });
  const employeeRole = [...validRoles.values()].find((r) => r.key === "employee");
  if (target.employeeId && employeeRole && !clean.some((c) => c.roleId === employeeRole.id)) clean.push({ roleId: employeeRole.id, branchIds: null });
  await db.transaction(async (tx) => {
    const before = await tx.select().from(userRoles).where(eq(userRoles.userId, userId));
    await tx.delete(userRoles).where(eq(userRoles.userId, userId));
    if (clean.length) await tx.insert(userRoles).values(clean.map((c) => ({ userId, roleId: c.roleId, branchIds: c.branchIds, assignedBy: ctx.user.id })));
    const names = (ids: string[]) => ids.map((id) => validRoles.get(id)?.name ?? id);
    await audit(tx, ctx, {
      action: "access.roles",
      entityType: "user",
      entityId: userId,
      summary: `Set roles for ${target.displayName}: ${names(clean.map((c) => c.roleId)).join(", ") || "none"}`,
      metadata: { before: before.map((b) => ({ role: validRoles.get(b.roleId)?.name, branchIds: b.branchIds })), after: clean },
    });
  });
}

export async function setUserGrants(ctx: Ctx, db: Tx, userId: string, grants: { permission: string; allow: boolean; branchIds: string[] | null }[]) {
  assertElevated(ctx);
  const target = await db.query.users.findFirst({ where: eq(users.id, userId) });
  if (!target) throw new UserError("This account no longer exists.");
  if (isSuperadminEmail(target.email)) throw new UserError("Superadmins already have every permission.");
  const validBranches = new Set((await db.select({ id: branches.id }).from(branches)).map((b) => b.id));
  const seen = new Set<string>();
  const clean = grants.map((g) => {
    if (!isKnownPermission(g.permission) || !ALL_PERMISSIONS.includes(g.permission)) throw new UserError("Some permissions aren't recognised.");
    if (seen.has(g.permission)) throw new UserError(`${permissionLabel(g.permission)} is listed twice.`);
    seen.add(g.permission);
    const scoped = BRANCH_SCOPED_MODULES.has(g.permission.split(".")[0]);
    return { permission: g.permission, allow: g.allow, branchIds: scoped && g.allow ? cleanBranchIds(g.branchIds, validBranches) : null };
  });
  await db.transaction(async (tx) => {
    await tx.delete(userPermissions).where(eq(userPermissions.userId, userId));
    if (clean.length) await tx.insert(userPermissions).values(clean.map((c) => ({ userId, ...c, assignedBy: ctx.user.id })));
    await audit(tx, ctx, {
      action: "access.grants",
      entityType: "user",
      entityId: userId,
      summary: `Set ${clean.filter((c) => c.allow).length} individual grants and ${clean.filter((c) => !c.allow).length} denials for ${target.displayName}`,
      metadata: { grants: clean },
    });
  });
}

/** Sign someone out everywhere (e.g. a lost laptop). */
export async function signOutEverywhere(ctx: Ctx, db: Tx, userId: string) {
  assertElevated(ctx);
  const target = await db.query.users.findFirst({ where: eq(users.id, userId) });
  if (!target) throw new UserError("This account no longer exists.");
  await revokeUserSessions(db, userId);
  await audit(db, ctx, { action: "access.revoke_sessions", entityType: "user", entityId: userId, summary: `Signed ${target.displayName} out of every device` });
}

/** Account for a Superadmin that isn't linked to an employee. Not used for anyone else. */
export async function linkSuperadminEmployee(ctx: Ctx, db: Tx, userId: string, employeeId: string | null) {
  assertElevated(ctx);
  const target = await db.query.users.findFirst({ where: eq(users.id, userId) });
  if (!target || !isSuperadminEmail(target.email)) throw new AuthError();
  if (employeeId) {
    const taken = await db.query.users.findFirst({ where: and(eq(users.employeeId, employeeId)) });
    if (taken && taken.id !== userId) throw new UserError("That employee already has an account.");
  }
  await db.update(users).set({ employeeId }).where(eq(users.id, userId));
  await audit(db, ctx, { action: "access.link_employee", entityType: "user", entityId: userId, summary: `${employeeId ? "Linked" : "Unlinked"} employee profile for ${target.displayName}` });
}

export async function roleOptions(db: Tx) {
  return db.select({ id: roles.id, key: roles.key, name: roles.name }).from(roles).orderBy(asc(roles.name));
}

