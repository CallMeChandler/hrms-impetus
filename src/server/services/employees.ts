import "server-only";
import { and, asc, eq, ilike, inArray, ne, or, sql, type SQL } from "drizzle-orm";
import type { Tx } from "../db";
import {
  branches,
  departments,
  designations,
  employees,
  employmentTypes,
  rolePermissions,
  roles,
  userRoles,
  users,
} from "../db/schema";
import { assertCan, assertRecentAuth, branchFilter, can, isSelf, type Ctx, AuthError } from "../auth/context";
import { revokeUserSessions } from "../auth/session-revoke";
import { audit, nextCounter } from "../lib/audit";
import { UserError } from "../lib/errors";
import { decryptField, encryptField, maskTail } from "../lib/crypto";
import { checkAllowedEmail, isSuperadminEmail } from "@/lib/email-policy";
import { PRIVILEGED_PERMISSIONS } from "@/lib/permissions";
import { normalizeMoney } from "@/lib/money";

export type EmployeeAccess = "directory" | "self" | "admin";

export const EMPLOYEE_STATUSES = { active: "Active", notice: "Serving notice", exited: "Exited" } as const;

export function employeeAccess(ctx: Ctx, emp: { id: string; branchId: string }): EmployeeAccess {
  if (can(ctx, "employees.view", emp.branchId)) return "admin";
  if (isSelf(ctx, emp.id)) return "self";
  return "directory";
}

export function canSeeSensitive(ctx: Ctx, emp: { id: string; branchId: string }) {
  return can(ctx, "employees.sensitive", emp.branchId);
}

const baseSelect = {
  id: employees.id,
  employeeCode: employees.employeeCode,
  fullName: employees.fullName,
  officialEmail: employees.officialEmail,
  phone: employees.phone,
  photoFileId: employees.photoFileId,
  status: employees.status,
  joiningDate: employees.joiningDate,
  dateOfBirth: employees.dateOfBirth,
  branchId: employees.branchId,
  branchName: branches.name,
  branchCode: branches.code,
  departmentId: employees.departmentId,
  departmentName: departments.name,
  designationId: employees.designationId,
  designationName: designations.name,
  employmentTypeId: employees.employmentTypeId,
  employmentTypeName: employmentTypes.name,
  reportingManagerId: employees.reportingManagerId,
  lastWorkingDate: employees.lastWorkingDate,
};

export type EmployeeListRow = {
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
  branchCode: string | null;
  departmentName: string | null;
  designationName: string | null;
  employmentTypeName: string | null;
  reportingManagerId: string | null;
  managerName: string | null;
  accountStatus: string | null;
  roles: string[];
};

/**
 * Directory for everyone (name, role, branch, contact); full list for holders of employees.view
 * within their branch scope. Employees who have left are only listed for admins.
 */
export async function listEmployees(
  ctx: Ctx,
  db: Tx,
  f: { q?: string; branchId?: string; departmentId?: string; status?: string } = {},
): Promise<{ rows: EmployeeListRow[]; admin: boolean }> {
  const scope = branchFilter(ctx, "employees.view");
  const admin = !(Array.isArray(scope) && scope.length === 0);
  const where: SQL[] = [];
  if (!admin) where.push(ne(employees.status, "exited"));
  else if (scope) where.push(inArray(employees.branchId, scope));
  if (f.branchId) where.push(eq(employees.branchId, f.branchId));
  if (f.departmentId) where.push(eq(employees.departmentId, f.departmentId));
  if (f.status && admin) where.push(eq(employees.status, f.status));
  if (f.q) {
    const q = `%${f.q.replace(/[%_]/g, "")}%`;
    where.push(or(ilike(employees.fullName, q), ilike(employees.employeeCode, q), ilike(employees.officialEmail, q))!);
  }
  const rows = await db
    .select({ ...baseSelect, accountStatus: users.status, userId: users.id })
    .from(employees)
    .leftJoin(branches, eq(branches.id, employees.branchId))
    .leftJoin(departments, eq(departments.id, employees.departmentId))
    .leftJoin(designations, eq(designations.id, employees.designationId))
    .leftJoin(employmentTypes, eq(employmentTypes.id, employees.employmentTypeId))
    .leftJoin(users, eq(users.employeeId, employees.id))
    .where(where.length ? and(...where) : undefined)
    .orderBy(asc(employees.fullName));

  const names = new Map(rows.map((r) => [r.id, r.fullName]));
  const roleRows = admin
    ? await db
        .select({ userId: userRoles.userId, name: roles.name })
        .from(userRoles)
        .innerJoin(roles, eq(roles.id, userRoles.roleId))
    : [];
  return {
    admin,
    rows: rows.map((r) => ({
      id: r.id,
      employeeCode: r.employeeCode,
      fullName: r.fullName,
      officialEmail: r.officialEmail,
      phone: admin ? r.phone : null,
      photoFileId: r.photoFileId,
      status: r.status,
      joiningDate: admin ? r.joiningDate : null,
      branchId: r.branchId,
      branchName: r.branchName,
      branchCode: r.branchCode,
      departmentName: r.departmentName,
      designationName: r.designationName,
      employmentTypeName: admin ? r.employmentTypeName : null,
      reportingManagerId: r.reportingManagerId,
      managerName: r.reportingManagerId ? (names.get(r.reportingManagerId) ?? null) : null,
      accountStatus: admin ? r.accountStatus : null,
      roles: roleRows.filter((x) => x.userId === r.userId).map((x) => x.name),
    })),
  };
}

export async function getEmployee(ctx: Ctx, db: Tx, id: string) {
  const [row] = await db
    .select({
      e: employees,
      branchName: branches.name,
      branchCode: branches.code,
      departmentName: departments.name,
      designationName: designations.name,
      employmentTypeName: employmentTypes.name,
    })
    .from(employees)
    .leftJoin(branches, eq(branches.id, employees.branchId))
    .leftJoin(departments, eq(departments.id, employees.departmentId))
    .leftJoin(designations, eq(designations.id, employees.designationId))
    .leftJoin(employmentTypes, eq(employmentTypes.id, employees.employmentTypeId))
    .where(eq(employees.id, id));
  if (!row) return null;
  const access = employeeAccess(ctx, row.e);
  if (access === "directory" && row.e.status === "exited") return null;
  const sensitive = canSeeSensitive(ctx, row.e);
  const manager = row.e.reportingManagerId
    ? await db.query.employees.findFirst({ where: eq(employees.id, row.e.reportingManagerId) })
    : null;
  const account = await db.query.users.findFirst({ where: eq(users.employeeId, id) });
  const e = row.e;
  const showPrivate = access !== "directory";
  const showOwnSensitive = sensitive || access === "self";
  return {
    access,
    sensitive,
    accountId: access === "admin" ? (account?.id ?? null) : null,
    accountStatus: access === "admin" ? (account?.status ?? null) : null,
    employee: {
      id: e.id,
      employeeCode: e.employeeCode,
      fullName: e.fullName,
      photoFileId: e.photoFileId,
      officialEmail: e.officialEmail,
      status: e.status,
      branchId: e.branchId,
      branchName: row.branchName,
      branchCode: row.branchCode,
      departmentId: e.departmentId,
      departmentName: row.departmentName,
      designationId: e.designationId,
      designationName: row.designationName,
      employmentTypeId: e.employmentTypeId,
      employmentTypeName: row.employmentTypeName,
      reportingManagerId: e.reportingManagerId,
      managerName: manager?.fullName ?? null,
      joiningDate: e.joiningDate,
      // Private (self / admin)
      personalEmail: showPrivate ? e.personalEmail : null,
      phone: showPrivate ? e.phone : null,
      dateOfBirth: showPrivate ? e.dateOfBirth : null,
      address: showPrivate ? e.address : null,
      emergencyContactName: showPrivate ? e.emergencyContactName : null,
      emergencyContactPhone: showPrivate ? e.emergencyContactPhone : null,
      emergencyContactRelation: showPrivate ? e.emergencyContactRelation : null,
      resignationDate: showPrivate ? e.resignationDate : null,
      lastWorkingDate: showPrivate ? e.lastWorkingDate : null,
      exitReason: access === "admin" ? e.exitReason : null,
      // Sensitive: full values only with employees.sensitive; the employee sees masked values.
      bankName: showOwnSensitive ? e.bankName : null,
      bankAccountName: showOwnSensitive ? e.bankAccountName : null,
      bankAccountNumber: sensitive ? decryptField(e.bankAccountNumberEnc) : access === "self" ? maskTail(decryptField(e.bankAccountNumberEnc)) : null,
      bankIfsc: showOwnSensitive ? e.bankIfsc : null,
      pan: sensitive ? decryptField(e.panEnc) : access === "self" ? maskTail(decryptField(e.panEnc)) : null,
      aadhaar: sensitive ? decryptField(e.aadhaarEnc) : access === "self" ? maskTail(decryptField(e.aadhaarEnc)) : null,
      uan: showOwnSensitive ? e.uan : null,
      esicNumber: showOwnSensitive ? e.esicNumber : null,
      annualCtc: sensitive ? e.annualCtc : null,
    },
  };
}

export type EmployeeInput = {
  employeeCode?: string | null;
  fullName: string;
  officialEmail: string;
  personalEmail: string | null;
  phone: string | null;
  dateOfBirth: string | null;
  joiningDate: string;
  departmentId: string | null;
  designationId: string | null;
  employmentTypeId: string | null;
  reportingManagerId: string | null;
  branchId: string;
  address: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  emergencyContactRelation: string | null;
  photoFileId?: string | null;
  sensitive?: {
    bankName: string | null;
    bankAccountName: string | null;
    bankAccountNumber: string | null;
    bankIfsc: string | null;
    pan: string | null;
    aadhaar: string | null;
    uan: string | null;
    esicNumber: string | null;
    annualCtc: string | null;
  };
};

/** Suggest the next code in the IR_<BRANCH>_<n> pattern used on the reference slip. */
export async function suggestEmployeeCode(db: Tx, branchId: string) {
  const b = await db.query.branches.findFirst({ where: eq(branches.id, branchId) });
  if (!b) return "";
  const prefix = `IR_${b.code}_`;
  const rows = await db
    .select({ code: employees.employeeCode })
    .from(employees)
    .where(ilike(employees.employeeCode, `${prefix}%`));
  const max = rows.reduce((m, r) => Math.max(m, Number(r.code.slice(prefix.length)) || 0), 0);
  return `${prefix}${max + 1}`;
}

async function validateRefs(db: Tx, input: EmployeeInput, selfId?: string) {
  const b = await db.query.branches.findFirst({ where: eq(branches.id, input.branchId) });
  if (!b) throw new UserError("Choose a branch.", { branchId: "Choose a branch" });
  if (input.reportingManagerId) {
    if (input.reportingManagerId === selfId) throw new UserError("An employee can't report to themselves.", { reportingManagerId: "Choose someone else" });
    const m = await db.query.employees.findFirst({ where: eq(employees.id, input.reportingManagerId) });
    if (!m) throw new UserError("Choose a valid reporting manager.");
  }
}

function sensitiveColumns(s: NonNullable<EmployeeInput["sensitive"]>) {
  return {
    bankName: s.bankName,
    bankAccountName: s.bankAccountName,
    bankAccountNumberEnc: encryptField(s.bankAccountNumber?.replace(/\s/g, "")),
    bankIfsc: s.bankIfsc?.toUpperCase() ?? null,
    panEnc: encryptField(s.pan?.toUpperCase()),
    aadhaarEnc: encryptField(s.aadhaar?.replace(/\s/g, "")),
    uan: s.uan,
    esicNumber: s.esicNumber,
    annualCtc: s.annualCtc ? normalizeMoney(s.annualCtc) : null,
  };
}

/** Roles a non-Superadmin may hand out: no privileged permissions, and only permissions they hold. */
export async function assertCanAssignRoles(ctx: Ctx, db: Tx, roleIds: string[]) {
  if (ctx.isSuperadmin || !roleIds.length) return;
  const perms = await db.select().from(rolePermissions).where(inArray(rolePermissions.roleId, roleIds));
  for (const p of perms) {
    if (PRIVILEGED_PERMISSIONS.has(p.permission) || !ctx.perms.has(p.permission)) {
      throw new AuthError("You can only assign roles whose permissions you already hold. Ask a Superadmin to assign this role.");
    }
  }
}

export async function createEmployee(ctx: Ctx, db: Tx, input: EmployeeInput & { roleIds: string[]; createAccount: boolean }) {
  assertCan(ctx, "employees.create", input.branchId);
  const email = checkAllowedEmail(input.officialEmail);
  if (!email.ok) throw new UserError(email.reason, { officialEmail: email.reason });
  if (isSuperadminEmail(email.email)) {
    throw new UserError("Superadmin accounts are managed by the system and can't be added as employees here.", { officialEmail: "Reserved address" });
  }
  if (!email.email.endsWith("@impetus-research.com")) throw new UserError("Use an @impetus-research.com address.");
  await validateRefs(db, input);
  if (input.sensitive && !can(ctx, "employees.sensitive", input.branchId)) input.sensitive = undefined;
  await assertCanAssignRoles(ctx, db, input.roleIds);

  return db.transaction(async (tx) => {
    const code = input.employeeCode?.trim() || (await suggestEmployeeCode(tx, input.branchId));
    const dupe = await tx.query.employees.findFirst({
      where: or(eq(employees.employeeCode, code), eq(employees.officialEmail, email.email)),
    });
    if (dupe) {
      throw new UserError(
        dupe.employeeCode === code ? `Employee ID ${code} is already in use.` : "An employee with this email already exists.",
        dupe.employeeCode === code ? { employeeCode: "Already in use" } : { officialEmail: "Already in use" },
      );
    }
    const [emp] = await tx
      .insert(employees)
      .values({
        employeeCode: code,
        fullName: input.fullName,
        officialEmail: email.email,
        personalEmail: input.personalEmail,
        phone: input.phone,
        dateOfBirth: input.dateOfBirth,
        joiningDate: input.joiningDate,
        departmentId: input.departmentId,
        designationId: input.designationId,
        employmentTypeId: input.employmentTypeId,
        reportingManagerId: input.reportingManagerId,
        branchId: input.branchId,
        address: input.address,
        emergencyContactName: input.emergencyContactName,
        emergencyContactPhone: input.emergencyContactPhone,
        emergencyContactRelation: input.emergencyContactRelation,
        photoFileId: input.photoFileId ?? null,
        ...(input.sensitive ? sensitiveColumns(input.sensitive) : {}),
      })
      .returning();

    const existingUser = await tx.query.users.findFirst({ where: eq(users.email, email.email) });
    if (existingUser) throw new UserError("A portal account already exists for this email.");
    const [user] = await tx
      .insert(users)
      .values({ email: email.email, displayName: input.fullName, employeeId: emp.id, status: input.createAccount ? "active" : "inactive" })
      .returning();
    const employeeRole = await tx.query.roles.findFirst({ where: eq(roles.key, "employee") });
    const roleIds = [...new Set([...(employeeRole ? [employeeRole.id] : []), ...input.roleIds])];
    if (roleIds.length) await tx.insert(userRoles).values(roleIds.map((roleId) => ({ userId: user.id, roleId, assignedBy: ctx.user.id })));
    await nextCounter(tx, "employees.created");
    await audit(tx, ctx, {
      action: "employee.create",
      entityType: "employee",
      entityId: emp.id,
      summary: `Added employee ${emp.fullName} (${emp.employeeCode})`,
      metadata: { roles: input.roleIds, accountActive: input.createAccount },
    });
    return emp;
  });
}

/** Fields an employee may change on their own profile. */
export const SELF_EDITABLE = [
  "personalEmail",
  "phone",
  "address",
  "emergencyContactName",
  "emergencyContactPhone",
  "emergencyContactRelation",
  "photoFileId",
] as const;

export async function updateEmployee(ctx: Ctx, db: Tx, id: string, input: Partial<EmployeeInput>) {
  const emp = await db.query.employees.findFirst({ where: eq(employees.id, id) });
  if (!emp) throw new UserError("This employee no longer exists.");
  const adminEdit = can(ctx, "employees.edit", emp.branchId);
  if (!adminEdit && !isSelf(ctx, id)) throw new AuthError();
  if (input.branchId && input.branchId !== emp.branchId && !can(ctx, "employees.edit", input.branchId)) throw new AuthError();

  let patch: Partial<typeof employees.$inferInsert> = {};
  if (adminEdit) {
    const merged = { ...emp, ...input } as EmployeeInput;
    await validateRefs(db, merged, id);
    if (input.officialEmail !== undefined) {
      const em = checkAllowedEmail(input.officialEmail);
      if (!em.ok || isSuperadminEmail(em.email) || !em.email.endsWith("@impetus-research.com")) {
        throw new UserError("Use an @impetus-research.com address.", { officialEmail: "Use an @impetus-research.com address" });
      }
      input.officialEmail = em.email;
    }
    const { sensitive, ...rest } = input;
    patch = { ...rest } as Partial<typeof employees.$inferInsert>;
    if (sensitive && can(ctx, "employees.sensitive", emp.branchId)) Object.assign(patch, sensitiveColumns(sensitive));
  } else {
    for (const k of SELF_EDITABLE) if (k in input) (patch as Record<string, unknown>)[k] = input[k];
  }
  delete (patch as Record<string, unknown>).id;
  if (patch.employeeCode !== undefined && !patch.employeeCode) delete patch.employeeCode;

  return db.transaction(async (tx) => {
    if (patch.officialEmail && patch.officialEmail !== emp.officialEmail) {
      const clash = await tx.query.users.findFirst({ where: eq(users.email, patch.officialEmail) });
      if (clash && clash.employeeId !== id) throw new UserError("Another account already uses this email.");
    }
    if (patch.employeeCode && patch.employeeCode !== emp.employeeCode) {
      const clash = await tx.query.employees.findFirst({ where: eq(employees.employeeCode, patch.employeeCode) });
      if (clash) throw new UserError(`Employee ID ${patch.employeeCode} is already in use.`, { employeeCode: "Already in use" });
    }
    const [updated] = await tx.update(employees).set({ ...patch, updatedAt: new Date() }).where(eq(employees.id, id)).returning();
    const account = await tx.query.users.findFirst({ where: eq(users.employeeId, id) });
    if (account) {
      const sync: Partial<typeof users.$inferInsert> = {};
      if (patch.fullName) sync.displayName = patch.fullName;
      if (patch.officialEmail && patch.officialEmail !== account.email) sync.email = patch.officialEmail;
      if (Object.keys(sync).length) await tx.update(users).set(sync).where(eq(users.id, account.id));
      if (sync.email) await revokeUserSessions(tx, account.id);
    }
    const changed = Object.keys(patch).filter((k) => k !== "updatedAt");
    await audit(tx, ctx, {
      action: adminEdit ? "employee.update" : "employee.self_update",
      entityType: "employee",
      entityId: id,
      summary: `Updated ${emp.fullName}: ${changed.map((c) => c.replace(/Enc$/, "")).join(", ")}`,
      metadata: { fields: changed.map((c) => c.replace(/Enc$/, "")) },
    });
    return updated;
  });
}

/** Activate or deactivate the employee's portal account. Deactivation revokes sessions immediately. */
export async function setAccountStatus(ctx: Ctx, db: Tx, employeeId: string, active: boolean) {
  const emp = await db.query.employees.findFirst({ where: eq(employees.id, employeeId) });
  if (!emp) throw new UserError("This employee no longer exists.");
  assertCan(ctx, "employees.archive", emp.branchId);
  const account = await db.query.users.findFirst({ where: eq(users.employeeId, employeeId) });
  if (!account) throw new UserError("This employee has no portal account.");
  if (isSuperadminEmail(account.email)) throw new AuthError("Superadmin accounts can't be changed here.");
  if (active && emp.status === "exited") throw new UserError("Reactivate the employee record before enabling their account.");
  await db.transaction(async (tx) => {
    await tx.update(users).set({ status: active ? "active" : "inactive" }).where(eq(users.id, account.id));
    if (!active) await revokeUserSessions(tx, account.id);
    await audit(tx, ctx, {
      action: active ? "account.activate" : "account.deactivate",
      entityType: "employee",
      entityId: employeeId,
      summary: `${active ? "Activated" : "Deactivated"} portal access for ${emp.fullName}`,
    });
  });
}

export async function setEmploymentStatus(
  ctx: Ctx,
  db: Tx,
  employeeId: string,
  input: { status: "active" | "notice" | "exited"; resignationDate?: string | null; lastWorkingDate?: string | null; exitReason?: string | null },
) {
  const emp = await db.query.employees.findFirst({ where: eq(employees.id, employeeId) });
  if (!emp) throw new UserError("This employee no longer exists.");
  assertCan(ctx, "employees.archive", emp.branchId);
  if (input.status === "exited" && !(input.lastWorkingDate ?? emp.lastWorkingDate)) {
    throw new UserError("Add the last working date before marking the employee as exited.", { lastWorkingDate: "Required" });
  }
  await db.transaction(async (tx) => {
    await tx
      .update(employees)
      .set({
        status: input.status,
        resignationDate: input.resignationDate ?? emp.resignationDate,
        lastWorkingDate: input.lastWorkingDate ?? emp.lastWorkingDate,
        exitReason: input.exitReason ?? emp.exitReason,
        updatedAt: new Date(),
      })
      .where(eq(employees.id, employeeId));
    const account = await tx.query.users.findFirst({ where: eq(users.employeeId, employeeId) });
    if (input.status === "exited" && account) {
      await tx.update(users).set({ status: "inactive" }).where(eq(users.id, account.id));
      await revokeUserSessions(tx, account.id);
    }
    await audit(tx, ctx, {
      action: "employee.status",
      entityType: "employee",
      entityId: employeeId,
      summary: `Changed ${emp.fullName}'s status to ${EMPLOYEE_STATUSES[input.status]}`,
    });
  });
}

export async function employeeOptions(db: Tx, opts: { includeExited?: boolean } = {}) {
  return db
    .select({ id: employees.id, fullName: employees.fullName, employeeCode: employees.employeeCode, branchId: employees.branchId, status: employees.status })
    .from(employees)
    .where(opts.includeExited ? undefined : ne(employees.status, "exited"))
    .orderBy(asc(employees.fullName));
}

export async function lookups(db: Tx) {
  const [b, d, g, t] = await Promise.all([
    db.select().from(branches).where(eq(branches.archived, false)).orderBy(asc(branches.name)),
    db.select().from(departments).where(eq(departments.archived, false)).orderBy(asc(departments.name)),
    db.select().from(designations).where(eq(designations.archived, false)).orderBy(asc(designations.name)),
    db.select().from(employmentTypes).where(eq(employmentTypes.archived, false)).orderBy(asc(employmentTypes.name)),
  ]);
  return { branches: b, departments: d, designations: g, employmentTypes: t };
}

export async function headcountByStatus(db: Tx) {
  return db.select({ status: employees.status, n: sql<number>`count(*)::int` }).from(employees).groupBy(employees.status);
}

/**
 * Role assignment from the employee page. Superadmins can assign any role (with a fresh OTP
 * check for roles that carry privileged permissions). Others need employees.manage and may only
 * add or remove roles whose permissions they hold and that contain nothing privileged.
 */
export async function setEmployeeRoles(ctx: Ctx, db: Tx, employeeId: string, roleIds: string[]) {
  const emp = await db.query.employees.findFirst({ where: eq(employees.id, employeeId) });
  if (!emp) throw new UserError("This employee no longer exists.");
  assertCan(ctx, "employees.manage", emp.branchId);
  const account = await db.query.users.findFirst({ where: eq(users.employeeId, employeeId) });
  if (!account) throw new UserError("This employee has no portal account.");
  if (isSuperadminEmail(account.email)) throw new AuthError("Superadmin access can't be changed here.");
  if (isSelf(ctx, employeeId) && !ctx.isSuperadmin) throw new AuthError("You can't change your own roles.");
  const allRoles = await db.select().from(roles);
  const wanted = [...new Set(roleIds)].filter((id) => allRoles.some((r) => r.id === id));
  const employeeRole = allRoles.find((r) => r.key === "employee");
  if (employeeRole && !wanted.includes(employeeRole.id)) wanted.push(employeeRole.id);
  const current = (await db.select().from(userRoles).where(eq(userRoles.userId, account.id))).map((r) => r.roleId);
  const added = wanted.filter((id) => !current.includes(id));
  const removed = current.filter((id) => !wanted.includes(id));
  const changed = [...added, ...removed];
  if (!changed.length) return;
  const perms = await db.select().from(rolePermissions).where(inArray(rolePermissions.roleId, changed));
  if (ctx.isSuperadmin) {
    if (perms.some((p) => PRIVILEGED_PERMISSIONS.has(p.permission))) assertRecentAuth(ctx);
  } else {
    await assertCanAssignRoles(ctx, db, changed);
  }
  await db.transaction(async (tx) => {
    if (removed.length) await tx.delete(userRoles).where(and(eq(userRoles.userId, account.id), inArray(userRoles.roleId, removed)));
    if (added.length) await tx.insert(userRoles).values(added.map((roleId) => ({ userId: account.id, roleId, assignedBy: ctx.user.id })));
    const name = (id: string) => allRoles.find((r) => r.id === id)?.name ?? id;
    await audit(tx, ctx, {
      action: "access.roles",
      entityType: "employee",
      entityId: employeeId,
      summary: `Changed roles for ${emp.fullName}${added.length ? `: added ${added.map(name).join(", ")}` : ""}${removed.length ? `${added.length ? ";" : ":"} removed ${removed.map(name).join(", ")}` : ""}`,
    });
  });
}

/** Roles the current user may hand out from the employee page. */
export async function assignableRoles(ctx: Ctx, db: Tx) {
  const all = await db.select().from(roles).orderBy(asc(roles.name));
  if (ctx.isSuperadmin) return all;
  const perms = await db.select().from(rolePermissions);
  return all.filter((r) => perms.filter((p) => p.roleId === r.id).every((p) => !PRIVILEGED_PERMISSIONS.has(p.permission) && ctx.perms.has(p.permission)));
}

export async function rolesOfEmployee(db: Tx, employeeId: string) {
  const account = await db.query.users.findFirst({ where: eq(users.employeeId, employeeId) });
  if (!account) return [];
  return (await db.select({ roleId: userRoles.roleId }).from(userRoles).where(eq(userRoles.userId, account.id))).map((r) => r.roleId);
}
