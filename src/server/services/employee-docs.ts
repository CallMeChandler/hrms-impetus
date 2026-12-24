import "server-only";
import { and, desc, eq } from "drizzle-orm";
import type { Tx } from "../db";
import { employeeDocuments, employees, files, users } from "../db/schema";
import { AuthError, assertCan, can, isSelf, type Ctx } from "../auth/context";
import { audit } from "../lib/audit";
import { UserError } from "../lib/errors";
import { assertOwnUploads } from "./files";

export const EMPLOYEE_DOC_TYPES: Record<string, string> = {
  identity: "Identity proof",
  address: "Address proof",
  education: "Education",
  previous_employment: "Previous employment",
  contract: "Contract or agreement",
  bank: "Bank details",
  other: "Other",
};

async function loadEmp(db: Tx, id: string) {
  const emp = await db.query.employees.findFirst({ where: eq(employees.id, id) });
  if (!emp) throw new UserError("This employee no longer exists.");
  return emp;
}

export async function listEmployeeDocs(ctx: Ctx, db: Tx, employeeId: string) {
  const emp = await loadEmp(db, employeeId);
  const admin = can(ctx, "employees.view", emp.branchId);
  if (!admin && !isSelf(ctx, emp.id)) throw new AuthError();
  const rows = await db
    .select({ d: employeeDocuments, name: files.originalName, size: files.size, mimeType: files.mimeType, uploader: users.displayName })
    .from(employeeDocuments)
    .innerJoin(files, eq(files.id, employeeDocuments.fileId))
    .leftJoin(users, eq(users.id, employeeDocuments.uploadedBy))
    .where(and(eq(employeeDocuments.employeeId, employeeId), eq(employeeDocuments.archived, false)))
    .orderBy(desc(employeeDocuments.createdAt));
  return rows.filter((r) => admin || r.d.visibleToEmployee || r.d.uploadedBy === ctx.user.id);
}

/** HR can upload any document; an employee can add their own (always visible to them and HR). */
export async function addEmployeeDoc(ctx: Ctx, db: Tx, input: { employeeId: string; fileId: string; title: string; docType: string; visibleToEmployee: boolean }) {
  const emp = await loadEmp(db, input.employeeId);
  const admin = can(ctx, "employees.edit", emp.branchId);
  if (!admin && !isSelf(ctx, emp.id)) throw new AuthError();
  if (!EMPLOYEE_DOC_TYPES[input.docType]) throw new UserError("Choose a document type.");
  if (!input.title.trim()) throw new UserError("Give the document a title.", { title: "Required" });
  await assertOwnUploads(ctx, db, [input.fileId]);
  const [row] = await db
    .insert(employeeDocuments)
    .values({ employeeId: emp.id, fileId: input.fileId, title: input.title.trim(), docType: input.docType, visibleToEmployee: admin ? input.visibleToEmployee : true, uploadedBy: ctx.user.id })
    .returning();
  await audit(db, ctx, { action: "employee.document_add", entityType: "employee", entityId: emp.id, summary: `Added document "${row.title}" to ${emp.fullName}` });
  return row;
}

export async function archiveEmployeeDoc(ctx: Ctx, db: Tx, id: string) {
  const doc = await db.query.employeeDocuments.findFirst({ where: eq(employeeDocuments.id, id) });
  if (!doc) throw new UserError("This document no longer exists.");
  const emp = await loadEmp(db, doc.employeeId);
  assertCan(ctx, "employees.edit", emp.branchId);
  await db.update(employeeDocuments).set({ archived: true }).where(eq(employeeDocuments.id, id));
  await audit(db, ctx, { action: "employee.document_remove", entityType: "employee", entityId: emp.id, summary: `Removed document "${doc.title}" from ${emp.fullName}` });
}
