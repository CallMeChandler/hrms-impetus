import "server-only";
import { and, desc, eq, inArray, or } from "drizzle-orm";
import type { Tx } from "../db";
import {
  branches,
  departments,
  designations,
  documentRequests,
  documentTemplates,
  documentTemplateVersions,
  employees,
  issuedDocuments,
  users,
} from "../db/schema";
import { AuthError, assertCan, branchFilter, can, getUserByEmployee, isSelf, usersWithPermission, type Ctx } from "../auth/context";
import { audit, nextRef } from "../lib/audit";
import { UserError } from "../lib/errors";
import { readStoredFile, storeFile } from "../lib/storage";
import { DOCUMENT_TYPES } from "../db/defaults";
import { extractInputs, fillTemplate } from "@/lib/template-vars";
import { formatDate, isValidISODate, todayIn } from "@/lib/dates";
import { renderLetter } from "../pdf/letter";
import { getActiveAsset, logAssetUse } from "./official-assets";
import { getSetting } from "./settings";
import { notify } from "./notifications";
import { customFieldVars } from "./custom-fields";

export type IssuedDoc = typeof issuedDocuments.$inferSelect;

/* ───────────── Templates ───────────── */

export async function listTemplates(ctx: Ctx, db: Tx, opts: { includeArchived?: boolean } = {}) {
  if (!can(ctx, "documents.generate") && !can(ctx, "documents.manage")) throw new AuthError();
  const rows = await db.select().from(documentTemplates).orderBy(documentTemplates.type, documentTemplates.name);
  return opts.includeArchived ? rows : rows.filter((r) => !r.archived);
}

export async function getTemplate(ctx: Ctx, db: Tx, id: string) {
  if (!can(ctx, "documents.generate") && !can(ctx, "documents.manage")) throw new AuthError();
  const t = await db.query.documentTemplates.findFirst({ where: eq(documentTemplates.id, id) });
  if (!t) throw new UserError("This template no longer exists.");
  const versions = await db
    .select({ v: documentTemplateVersions, editor: users.displayName })
    .from(documentTemplateVersions)
    .leftJoin(users, eq(users.id, documentTemplateVersions.editedBy))
    .where(eq(documentTemplateVersions.templateId, id))
    .orderBy(desc(documentTemplateVersions.version));
  return { template: t, versions, inputs: extractInputs(t.subject, t.body) };
}

export type TemplateInput = {
  id?: string | null;
  type: string;
  name: string;
  subject: string | null;
  body: string;
  useLetterhead: boolean;
  allowStamp: boolean;
  allowSignature: boolean;
  signatoryName: string | null;
  signatoryTitle: string | null;
};

export async function saveTemplate(ctx: Ctx, db: Tx, input: TemplateInput) {
  assertCan(ctx, "documents.manage");
  if (!DOCUMENT_TYPES[input.type]) throw new UserError("Choose a document type.");
  if (input.body.length > 20000) throw new UserError("The template body is too long (20,000 characters at most).");
  return db.transaction(async (tx) => {
    if (input.id) {
      const cur = await tx.query.documentTemplates.findFirst({ where: eq(documentTemplates.id, input.id) });
      if (!cur) throw new UserError("This template no longer exists.");
      const textChanged = cur.body !== input.body || cur.subject !== input.subject || cur.name !== input.name;
      const version = textChanged ? cur.version + 1 : cur.version;
      const [row] = await tx
        .update(documentTemplates)
        .set({ ...input, id: undefined, version, updatedBy: ctx.user.id, updatedAt: new Date() })
        .where(eq(documentTemplates.id, cur.id))
        .returning();
      if (textChanged) {
        await tx.insert(documentTemplateVersions).values({ templateId: cur.id, version, name: input.name, subject: input.subject, body: input.body, editedBy: ctx.user.id });
      }
      await audit(tx, ctx, { action: "document_template.update", entityType: "document_template", entityId: cur.id, summary: `Edited template "${input.name}"${textChanged ? ` (version ${version})` : ""}` });
      return row;
    }
    const [row] = await tx
      .insert(documentTemplates)
      .values({ ...input, id: undefined, version: 1, updatedBy: ctx.user.id })
      .returning();
    await tx.insert(documentTemplateVersions).values({ templateId: row.id, version: 1, name: input.name, subject: input.subject, body: input.body, editedBy: ctx.user.id });
    await audit(tx, ctx, { action: "document_template.create", entityType: "document_template", entityId: row.id, summary: `Created template "${input.name}"` });
    return row;
  });
}

export async function setTemplateArchived(ctx: Ctx, db: Tx, id: string, archived: boolean) {
  assertCan(ctx, "documents.manage");
  const [row] = await db.update(documentTemplates).set({ archived, updatedAt: new Date() }).where(eq(documentTemplates.id, id)).returning();
  if (!row) throw new UserError("This template no longer exists.");
  await audit(db, ctx, { action: archived ? "document_template.archive" : "document_template.restore", entityType: "document_template", entityId: id, summary: `${archived ? "Archived" : "Restored"} template "${row.name}"` });
}

export async function restoreTemplateVersion(ctx: Ctx, db: Tx, templateId: string, version: number) {
  assertCan(ctx, "documents.manage");
  const v = await db.query.documentTemplateVersions.findFirst({ where: and(eq(documentTemplateVersions.templateId, templateId), eq(documentTemplateVersions.version, version)) });
  const t = await db.query.documentTemplates.findFirst({ where: eq(documentTemplates.id, templateId) });
  if (!v || !t) throw new UserError("That version no longer exists.");
  return saveTemplate(ctx, db, { ...t, name: v.name, subject: v.subject, body: v.body });
}

/* ───────────── Variables ───────────── */

async function employeeVars(db: Tx, employeeId: string) {
  const [row] = await db
    .select({ e: employees, branch: branches.name, department: departments.name, designation: designations.name })
    .from(employees)
    .leftJoin(branches, eq(branches.id, employees.branchId))
    .leftJoin(departments, eq(departments.id, employees.departmentId))
    .leftJoin(designations, eq(designations.id, employees.designationId))
    .where(eq(employees.id, employeeId));
  if (!row) throw new UserError("This employee no longer exists.");
  const manager = row.e.reportingManagerId ? await db.query.employees.findFirst({ where: eq(employees.id, row.e.reportingManagerId) }) : null;
  const company = await getSetting(db, "company");
  const d = (v: string | null) => (v ? formatDate(v, "long") : null);
  const vars: Record<string, string | null> = {
    "employee.fullName": row.e.fullName,
    "employee.employeeCode": row.e.employeeCode,
    "employee.designation": row.designation,
    "employee.department": row.department,
    "employee.branch": row.branch,
    "employee.joiningDate": d(row.e.joiningDate),
    "employee.lastWorkingDate": d(row.e.lastWorkingDate),
    "employee.resignationDate": d(row.e.resignationDate),
    "employee.reportingManager": manager?.fullName ?? null,
    "employee.officialEmail": row.e.officialEmail,
    "employee.address": row.e.address,
    "company.name": company.name,
    "company.displayName": company.displayName,
    "company.address": company.address,
    "company.cin": company.cin,
    ...(await customFieldVars(db, employeeId)),
  };
  return { vars, employee: row.e, designation: row.designation, company };
}

/* ───────────── Issued documents ───────────── */

export type DraftDocInput = {
  templateId: string;
  employeeId: string;
  issueDate: string;
  inputs: Record<string, string>;
  requestId?: string | null;
};

function assertCanGenerateFor(ctx: Ctx, emp: { id: string; branchId: string }) {
  assertCan(ctx, "documents.generate", emp.branchId);
  if (isSelf(ctx, emp.id) && !ctx.isSuperadmin) throw new AuthError("You can't issue official documents to yourself.");
}

/** Fill a template for an employee. The result is an editable draft; HR can adjust the text before publishing. */
export async function createDocumentDraft(ctx: Ctx, db: Tx, input: DraftDocInput) {
  const t = await db.query.documentTemplates.findFirst({ where: eq(documentTemplates.id, input.templateId) });
  if (!t || t.archived) throw new UserError("This template isn't available.");
  if (!isValidISODate(input.issueDate)) throw new UserError("Choose a valid issue date.", { issueDate: "Invalid date" });
  const { vars, employee } = await employeeVars(db, input.employeeId);
  assertCanGenerateFor(ctx, employee);
  const all: Record<string, string | null> = { ...vars, today: formatDate(input.issueDate, "long") };
  for (const [k, v] of Object.entries(input.inputs)) all[`input.${k}`] = v.trim() || null;
  const body = fillTemplate(t.body, all);
  const subject = t.subject ? fillTemplate(t.subject, all) : null;
  return db.transaction(async (tx) => {
    const refNo = await nextRef(tx, docPrefix(t.type));
    const [row] = await tx
      .insert(issuedDocuments)
      .values({
        refNo,
        templateId: t.id,
        templateVersion: t.version,
        type: t.type,
        employeeId: employee.id,
        title: t.name,
        subject: subject?.text ?? null,
        body: body.text,
        issueDate: input.issueDate,
        signatoryName: t.signatoryName,
        signatoryTitle: t.signatoryTitle,
        status: "draft",
        requestId: input.requestId ?? null,
        createdBy: ctx.user.id,
      })
      .returning();
    await audit(tx, ctx, { action: "document.draft", entityType: "issued_document", entityId: row.id, summary: `Drafted ${t.name} ${refNo} for ${employee.fullName}` });
    return { doc: row, missing: [...new Set([...body.missing, ...(subject?.missing ?? [])])] };
  });
}

function docPrefix(type: string) {
  const map: Record<string, string> = {
    offer_letter: "OFR",
    appointment_letter: "APT",
    experience_letter: "EXL",
    relieving_letter: "REL",
    internship_certificate: "INT",
    employment_verification: "EVL",
    salary_revision: "SRL",
    promotion_letter: "PRM",
    general_letter: "LTR",
  };
  return map[type] ?? "DOC";
}

async function loadDoc(db: Tx, id: string) {
  const doc = await db.query.issuedDocuments.findFirst({ where: eq(issuedDocuments.id, id) });
  if (!doc) throw new UserError("This document no longer exists.");
  const emp = await db.query.employees.findFirst({ where: eq(employees.id, doc.employeeId) });
  return { doc, emp: emp! };
}

export async function updateDocumentDraft(
  ctx: Ctx,
  db: Tx,
  id: string,
  input: { subject: string | null; body: string; issueDate: string; signatoryName: string | null; signatoryTitle: string | null; title: string },
) {
  const { doc, emp } = await loadDoc(db, id);
  assertCanGenerateFor(ctx, emp);
  if (doc.status !== "draft") throw new UserError("Only drafts can be edited. Create a revision to correct a published document.");
  if (!isValidISODate(input.issueDate)) throw new UserError("Choose a valid issue date.");
  if (input.body.length > 20000) throw new UserError("The letter is too long.");
  const [row] = await db
    .update(issuedDocuments)
    .set({ ...input, updatedAt: new Date() })
    .where(and(eq(issuedDocuments.id, id), eq(issuedDocuments.status, "draft")))
    .returning();
  return row;
}

export async function deleteDocumentDraft(ctx: Ctx, db: Tx, id: string) {
  const { doc, emp } = await loadDoc(db, id);
  assertCanGenerateFor(ctx, emp);
  if (doc.status !== "draft") throw new UserError("Only drafts can be discarded.");
  await db.delete(issuedDocuments).where(and(eq(issuedDocuments.id, id), eq(issuedDocuments.status, "draft")));
  await audit(db, ctx, { action: "document.discard", entityType: "issued_document", entityId: id, summary: `Discarded draft ${doc.refNo}` });
}

async function letterData(db: Tx, doc: IssuedDoc) {
  const company = await getSetting(db, "company");
  const emp = await db
    .select({ name: employees.fullName, code: employees.employeeCode, designation: designations.name })
    .from(employees)
    .leftJoin(designations, eq(designations.id, employees.designationId))
    .where(eq(employees.id, doc.employeeId));
  const t = doc.templateId ? await db.query.documentTemplates.findFirst({ where: eq(documentTemplates.id, doc.templateId) }) : null;
  return {
    company,
    refNo: doc.refNo,
    revision: doc.revision,
    issueDate: doc.issueDate,
    recipient: emp[0] ? { name: emp[0].name, designation: emp[0].designation, employeeCode: emp[0].code } : null,
    subject: doc.subject,
    body: doc.body,
    signatoryName: doc.signatoryName,
    signatoryTitle: doc.signatoryTitle,
    useLetterhead: t?.useLetterhead ?? true,
    title: doc.title,
  };
}

export async function previewDocument(ctx: Ctx, db: Tx, id: string, opts: { stamp: boolean; signature: boolean }) {
  const { doc, emp } = await loadDoc(db, id);
  if (doc.status === "draft") assertCanGenerateFor(ctx, emp);
  else assertCan(ctx, "documents.view", emp.branchId);
  return renderLetter({
    ...(await letterData(db, doc)),
    draft: doc.status === "draft",
    stampPng: null,
    signaturePng: null,
    placeholders: { stamp: opts.stamp, signature: opts.signature },
  });
}

export async function publishDocument(
  ctx: Ctx,
  db: Tx,
  id: string,
  input: { applyStamp: boolean; applySignature: boolean; confirmOfficial: boolean; email: boolean },
) {
  const { doc, emp } = await loadDoc(db, id);
  assertCan(ctx, "documents.publish", emp.branchId);
  if (isSelf(ctx, emp.id) && !ctx.isSuperadmin) throw new AuthError("You can't issue official documents to yourself.");
  if (doc.status !== "draft") throw new UserError(`This document is already ${doc.status}.`);
  if (/\[(employee|company|input|custom)\.[a-zA-Z0-9_]+\]/.test(doc.body + (doc.subject ?? ""))) {
    throw new UserError("Some placeholders are still unfilled (shown in square brackets). Edit the letter before publishing.");
  }
  const t = doc.templateId ? await db.query.documentTemplates.findFirst({ where: eq(documentTemplates.id, doc.templateId) }) : null;
  // Stamping is limited to approved templates that allow it.
  if (input.applyStamp && !(t?.allowStamp ?? false)) throw new UserError("This template doesn't allow the company stamp.");
  if (input.applySignature && !(t?.allowSignature ?? false)) throw new UserError("This template doesn't allow the authorised signature.");
  if (input.applyStamp && !can(ctx, "stamp.apply")) throw new AuthError("You don't have permission to apply the company stamp.");
  if (input.applySignature && !can(ctx, "signature.apply")) throw new AuthError("You don't have permission to apply the authorised signature.");
  if ((input.applyStamp || input.applySignature) && !input.confirmOfficial) {
    throw new UserError("Confirm that you're issuing an official stamped or signed document.");
  }
  const stamp = input.applyStamp ? await getActiveAsset(db, "stamp") : null;
  const signature = input.applySignature ? await getActiveAsset(db, "signature") : null;
  if (input.applyStamp && !stamp) throw new UserError("No active company stamp is available.");
  if (input.applySignature && !signature) throw new UserError("No active signature is available.");

  const pdf = await renderLetter({
    ...(await letterData(db, doc)),
    draft: false,
    stampPng: stamp ? new Uint8Array(stamp.png) : null,
    signaturePng: signature ? new Uint8Array(signature.png) : null,
    placeholders: { stamp: false, signature: false },
  });

  return db.transaction(async (tx) => {
    const file = await storeFile(tx, {
      data: Buffer.from(pdf),
      originalName: `${doc.title} ${emp.employeeCode}${doc.revision > 1 ? ` rev${doc.revision}` : ""}.pdf`,
      mimeType: "application/pdf",
      category: "generated_pdf",
      uploadedBy: ctx.user.id,
    });
    if (doc.supersedesId) {
      await tx.update(issuedDocuments).set({ status: "superseded", updatedAt: new Date() }).where(and(eq(issuedDocuments.id, doc.supersedesId), eq(issuedDocuments.status, "published")));
    }
    const [row] = await tx
      .update(issuedDocuments)
      .set({
        status: "published",
        applyStamp: Boolean(stamp),
        applySignature: Boolean(signature),
        stampAssetId: stamp?.asset.id ?? null,
        signatureAssetId: signature?.asset.id ?? null,
        pdfFileId: file.id,
        publishedBy: ctx.user.id,
        publishedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(and(eq(issuedDocuments.id, id), eq(issuedDocuments.status, "draft")))
      .returning();
    if (!row) throw new UserError("Someone else just published this document.");
    const ref = { type: doc.type, id: doc.id, ref: doc.refNo, revision: doc.revision, employeeId: emp.id };
    if (stamp) await logAssetUse(tx, ctx, stamp.asset, ref);
    if (signature) await logAssetUse(tx, ctx, signature.asset, ref);
    if (doc.requestId) {
      await tx
        .update(documentRequests)
        .set({ status: "fulfilled", issuedDocumentId: doc.id, handledBy: ctx.user.id, handledAt: new Date() })
        .where(and(eq(documentRequests.id, doc.requestId), eq(documentRequests.status, "pending")));
    }
    await audit(tx, ctx, {
      action: "document.publish",
      entityType: "issued_document",
      entityId: doc.id,
      summary: `Issued ${doc.title} ${doc.refNo}${doc.revision > 1 ? ` (revision ${doc.revision})` : ""} to ${emp.fullName}${stamp ? ", stamped" : ""}${signature ? ", signed" : ""}`,
      metadata: { stampAsset: stamp?.asset.version ?? null, signatureAsset: signature?.asset.version ?? null },
    });
    const owner = await getUserByEmployee(tx, emp.id);
    if (owner) {
      await notify(tx, {
        userIds: [owner.id],
        type: "document",
        title: `${doc.title} issued to you`,
        body: `Reference ${doc.refNo}`,
        link: `/documents/${doc.id}`,
        createdBy: ctx.user.id,
        ...(input.email
          ? { email: { subject: `${doc.title} from ${(await getSetting(tx, "company")).displayName}`, paragraphs: [`Your ${doc.title.toLowerCase()} (reference ${doc.refNo}) has been issued. You can view and download it from the HR portal.`], actionLabel: "Open document" } }
          : {}),
      });
    }
    return row;
  });
}

export async function createDocumentRevision(ctx: Ctx, db: Tx, id: string, reason: string) {
  const { doc, emp } = await loadDoc(db, id);
  assertCanGenerateFor(ctx, emp);
  if (doc.status !== "published") throw new UserError("Only published documents can be revised.");
  if (!reason.trim()) throw new UserError("Say why the document needs a revision.", { reason: "Required" });
  const pending = await db.query.issuedDocuments.findFirst({ where: and(eq(issuedDocuments.supersedesId, doc.id), eq(issuedDocuments.status, "draft")) });
  if (pending) throw new UserError("A revision of this document is already in draft.");
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(issuedDocuments)
      .values({
        refNo: doc.refNo,
        templateId: doc.templateId,
        templateVersion: doc.templateVersion,
        type: doc.type,
        employeeId: doc.employeeId,
        title: doc.title,
        subject: doc.subject,
        body: doc.body,
        issueDate: todayIn(),
        signatoryName: doc.signatoryName,
        signatoryTitle: doc.signatoryTitle,
        status: "draft",
        revision: doc.revision + 1,
        supersedesId: doc.id,
        createdBy: ctx.user.id,
      })
      .returning();
    await audit(tx, ctx, { action: "document.revise", entityType: "issued_document", entityId: row.id, summary: `Started revision ${row.revision} of ${doc.refNo}: ${reason.trim()}` });
    return row;
  });
}

export async function voidDocument(ctx: Ctx, db: Tx, id: string, reason: string) {
  const { doc, emp } = await loadDoc(db, id);
  assertCan(ctx, "documents.archive", emp.branchId);
  if (doc.status !== "published") throw new UserError("Only published documents can be voided.");
  if (!reason.trim()) throw new UserError("Say why the document is being voided.", { reason: "Required" });
  await db
    .update(issuedDocuments)
    .set({ status: "voided", voidedBy: ctx.user.id, voidReason: reason.trim(), updatedAt: new Date() })
    .where(and(eq(issuedDocuments.id, id), eq(issuedDocuments.status, "published")));
  await audit(db, ctx, { action: "document.void", entityType: "issued_document", entityId: id, summary: `Voided ${doc.refNo} for ${emp.fullName}: ${reason.trim()}` });
}

export async function getDocument(ctx: Ctx, db: Tx, id: string) {
  const { doc, emp } = await loadDoc(db, id);
  const own = isSelf(ctx, emp.id);
  const admin = can(ctx, "documents.view", emp.branchId);
  if (!admin && !(own && ["published", "superseded"].includes(doc.status))) throw new AuthError("You don't have access to this document.");
  const history = await db
    .select()
    .from(issuedDocuments)
    .where(and(eq(issuedDocuments.refNo, doc.refNo), admin ? undefined : inArray(issuedDocuments.status, ["published", "superseded"])))
    .orderBy(desc(issuedDocuments.revision));
  const creator = await db.query.users.findFirst({ where: eq(users.id, doc.createdBy) });
  const publisher = doc.publishedBy ? await db.query.users.findFirst({ where: eq(users.id, doc.publishedBy) }) : null;
  const template = doc.templateId ? await db.query.documentTemplates.findFirst({ where: eq(documentTemplates.id, doc.templateId) }) : null;
  return {
    doc,
    employee: { id: emp.id, fullName: emp.fullName, employeeCode: emp.employeeCode, branchId: emp.branchId },
    history,
    createdByName: creator?.displayName ?? null,
    publishedByName: publisher?.displayName ?? null,
    template: template ? { allowStamp: template.allowStamp, allowSignature: template.allowSignature } : null,
    can: {
      edit: doc.status === "draft" && can(ctx, "documents.generate", emp.branchId) && (!own || ctx.isSuperadmin),
      publish: doc.status === "draft" && can(ctx, "documents.publish", emp.branchId) && (!own || ctx.isSuperadmin),
      revise: doc.status === "published" && can(ctx, "documents.generate", emp.branchId) && (!own || ctx.isSuperadmin),
      void: doc.status === "published" && can(ctx, "documents.archive", emp.branchId),
    },
  };
}

export async function readDocumentPdf(ctx: Ctx, db: Tx, id: string) {
  const { doc, emp } = await loadDoc(db, id);
  const own = isSelf(ctx, emp.id) && ["published", "superseded"].includes(doc.status);
  if (!own && !can(ctx, "documents.view", emp.branchId)) throw new AuthError("You don't have access to this document.");
  if (!doc.pdfFileId) throw new UserError("This document has no PDF yet.");
  const file = await readStoredFile(db, doc.pdfFileId);
  if (!file) throw new UserError("The PDF could not be found.");
  if (!own) await audit(db, ctx, { action: "document.download", entityType: "issued_document", entityId: doc.id, summary: `Downloaded ${doc.refNo}` });
  return { data: file.data, name: file.file.originalName };
}

export async function listDocuments(ctx: Ctx, db: Tx, f: { status?: string; type?: string; employeeId?: string; q?: string } = {}) {
  if (!can(ctx, "documents.view")) throw new AuthError();
  const scope = branchFilter(ctx, "documents.view");
  const conds = [
    f.status ? eq(issuedDocuments.status, f.status) : inArray(issuedDocuments.status, ["draft", "published", "voided"]),
    f.type ? eq(issuedDocuments.type, f.type) : undefined,
    f.employeeId ? eq(issuedDocuments.employeeId, f.employeeId) : undefined,
    scope ? inArray(employees.branchId, scope) : undefined,
  ];
  const rows = await db
    .select({ d: issuedDocuments, employeeName: employees.fullName, employeeCode: employees.employeeCode })
    .from(issuedDocuments)
    .innerJoin(employees, eq(employees.id, issuedDocuments.employeeId))
    .where(and(...conds))
    .orderBy(desc(issuedDocuments.createdAt))
    .limit(500);
  const q = f.q?.trim().toLowerCase();
  return q ? rows.filter((r) => [r.d.refNo, r.d.title, r.employeeName, r.employeeCode].some((s) => s.toLowerCase().includes(q))) : rows;
}

export async function myDocuments(ctx: Ctx, db: Tx) {
  if (!ctx.user.employeeId) return [];
  return db
    .select()
    .from(issuedDocuments)
    .where(and(eq(issuedDocuments.employeeId, ctx.user.employeeId), eq(issuedDocuments.status, "published")))
    .orderBy(desc(issuedDocuments.publishedAt));
}

/* ───────────── Requests ───────────── */

/** Document types an employee may request. Offer and appointment letters are HR-initiated only. */
export const REQUESTABLE_TYPES = ["experience_letter", "relieving_letter", "employment_verification", "internship_certificate", "salary_revision", "general_letter"];

export async function requestDocument(ctx: Ctx, db: Tx, input: { type: string; purpose: string }) {
  if (!ctx.user.employeeId) throw new UserError("Your account isn't linked to an employee profile.");
  if (!REQUESTABLE_TYPES.includes(input.type)) throw new UserError("Choose a document type.");
  if (!input.purpose.trim()) throw new UserError("Say what you need the document for.", { purpose: "Required" });
  const open = await db
    .select({ id: documentRequests.id })
    .from(documentRequests)
    .where(and(eq(documentRequests.employeeId, ctx.user.employeeId), eq(documentRequests.type, input.type), eq(documentRequests.status, "pending")));
  if (open.length) throw new UserError(`You already have a pending request for a ${DOCUMENT_TYPES[input.type].toLowerCase()}.`);
  const emp = (await db.query.employees.findFirst({ where: eq(employees.id, ctx.user.employeeId) }))!;
  const [row] = await db.insert(documentRequests).values({ employeeId: emp.id, type: input.type, purpose: input.purpose.trim().slice(0, 1000) }).returning();
  const handlers = (await usersWithPermission(db, "documents.generate", emp.branchId)).filter((u) => u.id !== ctx.user.id).map((u) => u.id);
  await notify(db, {
    userIds: handlers,
    type: "document",
    title: `${emp.fullName} requested a ${DOCUMENT_TYPES[input.type].toLowerCase()}`,
    body: input.purpose.trim().slice(0, 140),
    link: `/documents?tab=requests`,
    createdBy: ctx.user.id,
  });
  await audit(db, ctx, { action: "document_request.create", entityType: "document_request", entityId: row.id, summary: `Requested ${DOCUMENT_TYPES[input.type]}` });
  return row;
}

export async function cancelDocumentRequest(ctx: Ctx, db: Tx, id: string) {
  const r = await db.query.documentRequests.findFirst({ where: eq(documentRequests.id, id) });
  if (!r || !isSelf(ctx, r.employeeId)) throw new AuthError();
  if (r.status !== "pending") throw new UserError("Only pending requests can be cancelled.");
  await db.update(documentRequests).set({ status: "cancelled", handledAt: new Date() }).where(eq(documentRequests.id, id));
}

export async function rejectDocumentRequest(ctx: Ctx, db: Tx, id: string, note: string) {
  const r = await db.query.documentRequests.findFirst({ where: eq(documentRequests.id, id) });
  if (!r) throw new UserError("This request no longer exists.");
  const emp = (await db.query.employees.findFirst({ where: eq(employees.id, r.employeeId) }))!;
  assertCanGenerateFor(ctx, emp);
  if (r.status !== "pending") throw new UserError("This request has already been handled.");
  if (!note.trim()) throw new UserError("Add a short note for the employee.", { note: "Required" });
  await db
    .update(documentRequests)
    .set({ status: "rejected", responseNote: note.trim(), handledBy: ctx.user.id, handledAt: new Date() })
    .where(and(eq(documentRequests.id, id), eq(documentRequests.status, "pending")));
  const owner = await getUserByEmployee(db, emp.id);
  if (owner) {
    await notify(db, { userIds: [owner.id], type: "document", title: `Your ${DOCUMENT_TYPES[r.type].toLowerCase()} request was declined`, body: note.trim(), link: "/documents", createdBy: ctx.user.id });
  }
  await audit(db, ctx, { action: "document_request.reject", entityType: "document_request", entityId: id, summary: `Declined ${DOCUMENT_TYPES[r.type]} request from ${emp.fullName}` });
}

export async function listDocumentRequests(ctx: Ctx, db: Tx, mode: "mine" | "queue") {
  if (mode === "mine") {
    if (!ctx.user.employeeId) return [];
    return db
      .select({ r: documentRequests, employeeName: employees.fullName, employeeCode: employees.employeeCode })
      .from(documentRequests)
      .innerJoin(employees, eq(employees.id, documentRequests.employeeId))
      .where(eq(documentRequests.employeeId, ctx.user.employeeId))
      .orderBy(desc(documentRequests.createdAt));
  }
  if (!can(ctx, "documents.generate")) throw new AuthError();
  const scope = branchFilter(ctx, "documents.generate");
  return db
    .select({ r: documentRequests, employeeName: employees.fullName, employeeCode: employees.employeeCode })
    .from(documentRequests)
    .innerJoin(employees, eq(employees.id, documentRequests.employeeId))
    .where(and(scope ? inArray(employees.branchId, scope) : undefined, or(eq(documentRequests.status, "pending"), eq(documentRequests.status, "fulfilled"), eq(documentRequests.status, "rejected"))))
    .orderBy(desc(documentRequests.createdAt))
    .limit(300);
}

/** Employees the user may issue documents to (branch scope applied; never themselves unless Superadmin). */
export async function docEmployeeOptions(ctx: Ctx, db: Tx) {
  const scope = branchFilter(ctx, "documents.generate");
  if (Array.isArray(scope) && !scope.length) return [];
  const rows = await db
    .select({ id: employees.id, fullName: employees.fullName, employeeCode: employees.employeeCode, status: employees.status })
    .from(employees)
    .where(scope ? inArray(employees.branchId, scope) : undefined)
    .orderBy(employees.fullName);
  return rows.filter((r) => ctx.isSuperadmin || !isSelf(ctx, r.id));
}
