import "server-only";
import { and, eq, sql } from "drizzle-orm";
import type { Tx } from "../db";
import {
  announcements,
  customFieldValues,
  employeeDocuments,
  employees,
  expenseAttachments,
  expenseClaims,
  files,
  issuedDocuments,
  leaveRequests,
  libraryDocuments,
  salarySlips,
  ticketMessages,
  tickets,
} from "../db/schema";
import { AuthError, can, isSelf, type Ctx } from "../auth/context";
import { ALLOWED_UPLOADS, MAX_UPLOAD_BYTES, MAX_UPLOAD_MB, readStoredFile, sniffMime, storeFile } from "../lib/storage";
import { UserError } from "../lib/errors";
import { canAccessTicket } from "./helpdesk-access";
import { inAudience } from "@/lib/audience";

/**
 * Central authorisation for private files. A file is readable only through the record it is
 * attached to. Official assets are never served through this path.
 */
export async function canReadFile(ctx: Ctx, db: Tx, fileId: string): Promise<boolean> {
  const f = await db.query.files.findFirst({ where: eq(files.id, fileId) });
  if (!f || f.category === "official_asset") return false;

  // Profile photos are visible to every signed-in user (directory).
  if (f.category === "photo") {
    const e = await db.query.employees.findFirst({ where: eq(employees.photoFileId, fileId) });
    if (e) return true;
  }

  // Uploaders can read their own uploads (drafts, unsubmitted receipts).
  if (f.uploadedBy === ctx.user.id && f.category !== "generated_pdf") return true;

  const empDoc = await db.query.employeeDocuments.findFirst({ where: eq(employeeDocuments.fileId, fileId) });
  if (empDoc) {
    const e = await db.query.employees.findFirst({ where: eq(employees.id, empDoc.employeeId) });
    if (e && can(ctx, "employees.view", e.branchId)) return true;
    if (isSelf(ctx, empDoc.employeeId) && empDoc.visibleToEmployee && !empDoc.archived) return true;
  }

  const att = await db
    .select({ employeeId: expenseClaims.employeeId, branchId: employees.branchId })
    .from(expenseAttachments)
    .innerJoin(expenseClaims, eq(expenseClaims.id, expenseAttachments.claimId))
    .innerJoin(employees, eq(employees.id, expenseClaims.employeeId))
    .where(eq(expenseAttachments.fileId, fileId));
  for (const a of att) {
    if (isSelf(ctx, a.employeeId) || can(ctx, "expenses.view", a.branchId) || can(ctx, "expenses.approve", a.branchId) || can(ctx, "expenses.reimburse", a.branchId)) return true;
  }

  const leave = await db
    .select({ employeeId: leaveRequests.employeeId, branchId: employees.branchId })
    .from(leaveRequests)
    .innerJoin(employees, eq(employees.id, leaveRequests.employeeId))
    .where(eq(leaveRequests.attachmentFileId, fileId));
  for (const l of leave) if (isSelf(ctx, l.employeeId) || can(ctx, "leave.view", l.branchId) || can(ctx, "leave.approve", l.branchId)) return true;

  const slip = await db
    .select({ employeeId: salarySlips.employeeId, status: salarySlips.status, branchId: employees.branchId })
    .from(salarySlips)
    .innerJoin(employees, eq(employees.id, salarySlips.employeeId))
    .where(eq(salarySlips.pdfFileId, fileId));
  for (const s of slip) {
    if (can(ctx, "salary.view", s.branchId)) return true;
    if (isSelf(ctx, s.employeeId) && s.status === "published") return true;
  }

  const doc = await db
    .select({ employeeId: issuedDocuments.employeeId, status: issuedDocuments.status, branchId: employees.branchId })
    .from(issuedDocuments)
    .innerJoin(employees, eq(employees.id, issuedDocuments.employeeId))
    .where(eq(issuedDocuments.pdfFileId, fileId));
  for (const d of doc) {
    if (can(ctx, "documents.view", d.branchId)) return true;
    if (isSelf(ctx, d.employeeId) && d.status === "published") return true;
  }

  const msg = await db
    .select({ ticketId: ticketMessages.ticketId, internal: ticketMessages.internal })
    .from(ticketMessages)
    .where(sql`${ticketMessages.attachmentFileIds} @> ${JSON.stringify([fileId])}::jsonb`);
  for (const m of msg) {
    const t = await db.query.tickets.findFirst({ where: eq(tickets.id, m.ticketId) });
    if (t) {
      const access = await canAccessTicket(ctx, db, t);
      if (access === "handler" || (access === "raiser" && !m.internal)) return true;
    }
  }

  // Announcement attachments: managers always; others only while the announcement is live and meant for them.
  const ann = await db.select().from(announcements).where(sql`${announcements.attachmentFileIds} @> ${JSON.stringify([fileId])}::jsonb`);
  const now = new Date();
  for (const a of ann) {
    if (can(ctx, "announcements.create") || can(ctx, "announcements.edit")) return true;
    const live = a.status === "published" && a.publishAt <= now && (!a.expiresAt || a.expiresAt > now);
    if (live && inAudience(a, ctx.employee)) return true;
  }

  const lib = await db.query.libraryDocuments.findFirst({ where: and(eq(libraryDocuments.fileId, fileId), eq(libraryDocuments.archived, false)) });
  if (lib && (can(ctx, "announcements.create") || inAudience(lib, ctx.employee))) return true;

  const cf = await db
    .select({ employeeId: customFieldValues.employeeId, branchId: employees.branchId })
    .from(customFieldValues)
    .innerJoin(employees, eq(employees.id, customFieldValues.employeeId))
    .where(sql`${customFieldValues.value} = ${JSON.stringify(fileId)}::jsonb`);
  for (const c of cf) if (isSelf(ctx, c.employeeId) || can(ctx, "employees.view", c.branchId)) return true;

  return false;
}

export async function uploadFile(ctx: Ctx, db: Tx, input: { data: Buffer; name: string; declaredType: string; category: string }) {
  const allowed = ALLOWED_UPLOADS[input.category];
  if (!allowed || input.category === "official_asset") throw new UserError("This kind of upload isn't allowed.");
  if (input.data.length === 0) throw new UserError("The file is empty.");
  if (input.data.length > MAX_UPLOAD_BYTES) throw new UserError(`Files must be smaller than ${MAX_UPLOAD_MB} MB.`);
  const mime = sniffMime(input.data, input.declaredType);
  if (!mime || !allowed.includes(mime)) {
    throw new UserError("This file type isn't supported here. Use a PDF or an image (JPG or PNG).");
  }
  return storeFile(db, { data: input.data, originalName: input.name, mimeType: mime, category: input.category, uploadedBy: ctx.user.id });
}

/** Files attached to records must have been uploaded by the person attaching them (prevents IDOR). */
export async function assertOwnUploads(ctx: Ctx, db: Tx, fileIds: string[]) {
  for (const id of fileIds) {
    const f = await db.query.files.findFirst({ where: eq(files.id, id) });
    if (!f || f.uploadedBy !== ctx.user.id || f.category === "official_asset" || f.category === "generated_pdf") {
      throw new UserError("One of the attachments couldn't be found. Upload it again.");
    }
  }
}

/** Reads a spreadsheet the current user uploaded for an import. */
export async function readOwnImport(ctx: Ctx, db: Tx, fileId: string) {
  const f = await db.query.files.findFirst({ where: eq(files.id, fileId) });
  if (!f || f.uploadedBy !== ctx.user.id || f.category !== "import") throw new AuthError("Upload the file again.");
  const stored = await readStoredFile(db, fileId);
  if (!stored) throw new UserError("The uploaded file could not be found. Upload it again.");
  return { data: stored.data, name: f.originalName };
}

/** Reads a receipt the current user uploaded, for OCR. */
export async function readOwnReceipt(ctx: Ctx, db: Tx, fileId: string) {
  const f = await db.query.files.findFirst({ where: eq(files.id, fileId) });
  if (!f || f.uploadedBy !== ctx.user.id || f.category !== "receipt") throw new AuthError("Upload the receipt again.");
  const stored = await readStoredFile(db, fileId);
  if (!stored) throw new UserError("The receipt could not be found. Upload it again.");
  return stored;
}
