import "server-only";
import ExcelJS from "exceljs";
import { and, asc, desc, eq, inArray, ne, or } from "drizzle-orm";
import type { Tx } from "../db";
import { designations, employees, mailQueue, salarySlips, salaryTemplates, users, type SalaryLine } from "../db/schema";
import { AuthError, assertCan, branchFilter, can, getUserByEmployee, isSelf, type Ctx } from "../auth/context";
import { audit, nextRef } from "../lib/audit";
import { UserError } from "../lib/errors";
import { readStoredFile, storeFile } from "../lib/storage";
import { computeSalaryTotals, formatINR, isValidMoney, normalizeMoney } from "@/lib/money";
import { MONTHS, isValidISODate, ordinalDate, slipPeriod } from "@/lib/dates";
import { renderSalarySlip } from "../pdf/salary-slip";
import { getActiveAsset, logAssetUse } from "./official-assets";
import { getSetting } from "./settings";
import { notify } from "./notifications";
import { noticeEmail } from "../mail/templates";
import { env } from "../env";

export type Slip = typeof salarySlips.$inferSelect;

function cleanLines(lines: SalaryLine[], kind: string): SalaryLine[] {
  if (lines.length > 30) throw new UserError(`A slip can have at most 30 ${kind} lines.`);
  return lines.map((l) => {
    const label = l.label.trim().slice(0, 60);
    const raw = (l.amount ?? "").toString().replace(/,/g, "").trim();
    if (raw !== "" && !isValidMoney(raw)) throw new UserError(`"${raw}" isn't a valid amount for ${label || "a line"}.`);
    if (raw !== "" && raw.startsWith("-")) throw new UserError(`Amounts can't be negative (${label}).`);
    if (raw !== "" && !label) throw new UserError(`Add a label for the ${kind} amount ${raw}.`);
    return { label, amount: raw === "" ? "" : normalizeMoney(raw), ...(l.informational ? { informational: true } : {}) };
  });
}

async function loadEmployee(db: Tx, employeeId: string) {
  const [row] = await db
    .select({ e: employees, designation: designations.name })
    .from(employees)
    .leftJoin(designations, eq(designations.id, employees.designationId))
    .where(eq(employees.id, employeeId));
  if (!row) throw new UserError("This employee no longer exists.");
  return row;
}

export type DraftInput = {
  employeeId: string;
  periodYear: number;
  periodMonth: number;
  earnings: SalaryLine[];
  deductions: SalaryLine[];
  issueDate: string;
  notes: string | null;
  designation?: string | null;
};

async function assertNoClash(db: Tx, employeeId: string, y: number, m: number, ignoreId?: string) {
  const existing = await db
    .select({ id: salarySlips.id, status: salarySlips.status })
    .from(salarySlips)
    .where(and(eq(salarySlips.employeeId, employeeId), eq(salarySlips.periodYear, y), eq(salarySlips.periodMonth, m), inArray(salarySlips.status, ["draft", "published"])));
  const others = existing.filter((x) => x.id !== ignoreId);
  if (others.some((x) => x.status === "draft")) throw new UserError(`There's already a draft for ${MONTHS[m - 1]} ${y}. Open it instead of creating another.`);
  if (others.some((x) => x.status === "published")) {
    throw new UserError(`A salary slip for ${MONTHS[m - 1]} ${y} is already published. To correct it, create a revision.`);
  }
}

export async function createDraft(ctx: Ctx, db: Tx, input: DraftInput) {
  const { e, designation } = await loadEmployee(db, input.employeeId);
  assertCan(ctx, "salary.create", e.branchId);
  if (isSelf(ctx, e.id) && !ctx.isSuperadmin) throw new AuthError("You can't create your own salary slip.");
  if (!isValidISODate(input.issueDate)) throw new UserError("Choose the issue date.", { issueDate: "Required" });
  const earnings = cleanLines(input.earnings, "earning");
  const deductions = cleanLines(input.deductions, "deduction");
  const totals = computeSalaryTotals(earnings, deductions);
  if (totals.netPay.startsWith("-")) throw new UserError("Deductions are larger than earnings. Check the amounts.");
  await assertNoClash(db, e.id, input.periodYear, input.periodMonth);
  return db.transaction(async (tx) => {
    const refNo = await nextRef(tx, "SAL", input.periodYear);
    const [slip] = await tx
      .insert(salarySlips)
      .values({
        refNo,
        employeeId: e.id,
        periodYear: input.periodYear,
        periodMonth: input.periodMonth,
        employeeName: e.fullName,
        employeeCode: e.employeeCode,
        designation: input.designation ?? designation,
        earnings,
        deductions,
        ...totals,
        issueDate: input.issueDate,
        notes: input.notes,
        createdBy: ctx.user.id,
      })
      .returning();
    await audit(tx, ctx, { action: "salary.draft_create", entityType: "salary_slip", entityId: slip.id, summary: `Created salary slip draft ${refNo} for ${e.fullName}, ${slipPeriod(input.periodYear, input.periodMonth)}` });
    return slip;
  });
}

export async function updateDraft(ctx: Ctx, db: Tx, id: string, input: Omit<DraftInput, "employeeId">) {
  const slip = await db.query.salarySlips.findFirst({ where: eq(salarySlips.id, id) });
  if (!slip) throw new UserError("This slip no longer exists.");
  const { e } = await loadEmployee(db, slip.employeeId);
  assertCan(ctx, "salary.edit", e.branchId);
  if (slip.status !== "draft") throw new UserError("Only drafts can be edited. Create a revision to correct a published slip.");
  const earnings = cleanLines(input.earnings, "earning");
  const deductions = cleanLines(input.deductions, "deduction");
  const totals = computeSalaryTotals(earnings, deductions);
  if (totals.netPay.startsWith("-")) throw new UserError("Deductions are larger than earnings. Check the amounts.");
  if (slip.revision === 1 && (slip.periodYear !== input.periodYear || slip.periodMonth !== input.periodMonth)) {
    await assertNoClash(db, slip.employeeId, input.periodYear, input.periodMonth, slip.id);
  } else if (slip.revision > 1 && (slip.periodYear !== input.periodYear || slip.periodMonth !== input.periodMonth)) {
    throw new UserError("A revision must keep the original month.");
  }
  const [updated] = await db
    .update(salarySlips)
    .set({
      periodYear: input.periodYear,
      periodMonth: input.periodMonth,
      earnings,
      deductions,
      ...totals,
      issueDate: input.issueDate,
      notes: input.notes,
      designation: input.designation ?? slip.designation,
      updatedAt: new Date(),
    })
    .where(and(eq(salarySlips.id, id), eq(salarySlips.status, "draft")))
    .returning();
  await audit(db, ctx, { action: "salary.draft_update", entityType: "salary_slip", entityId: id, summary: `Updated draft ${slip.refNo}` });
  return updated;
}

/** Who may see a slip: holders of salary.view for the branch, or the employee once published. */
export async function getSlip(ctx: Ctx, db: Tx, id: string) {
  const slip = await db.query.salarySlips.findFirst({ where: eq(salarySlips.id, id) });
  if (!slip) return null;
  const emp = await db.query.employees.findFirst({ where: eq(employees.id, slip.employeeId) });
  if (!emp) return null;
  const admin = can(ctx, "salary.view", emp.branchId);
  if (!admin && !(isSelf(ctx, emp.id) && slip.status === "published")) return null;
  return { slip, employee: emp, admin };
}

async function slipData(db: Tx, slip: Slip) {
  const company = await getSetting(db, "company");
  const docs = await getSetting(db, "documents");
  return {
    company: { name: company.name, address: company.address, cin: company.cin },
    employeeName: slip.employeeName,
    employeeCode: slip.employeeCode,
    designation: slip.designation,
    periodYear: slip.periodYear,
    periodMonth: slip.periodMonth,
    earnings: slip.earnings,
    deductions: slip.deductions,
    totalEarnings: slip.totalEarnings,
    totalDeductions: slip.totalDeductions,
    netPay: slip.netPay,
    issueDate: slip.issueDate,
    refNo: slip.refNo,
    revision: slip.revision,
    showLogo: docs.salarySlipLogo,
  };
}

/** Draft preview: watermarked, with placeholder boxes instead of the real stamp and signature. */
export async function previewPdf(ctx: Ctx, db: Tx, id: string, opts: { stamp: boolean; signature: boolean }) {
  const found = await getSlip(ctx, db, id);
  if (!found || !found.admin) throw new AuthError();
  return renderSalarySlip({
    ...(await slipData(db, found.slip)),
    draft: found.slip.status === "draft",
    stampPng: null,
    signaturePng: null,
    placeholders: { stamp: opts.stamp, signature: opts.signature },
  });
}

export type PublishInput = {
  applyStamp: boolean;
  applySignature: boolean;
  /** Must be true when a stamp or signature is applied (explicit confirmation). */
  confirmOfficial: boolean;
  email: "none" | "now" | "scheduled";
  emailAt: string | null;
};

export async function publishSlip(ctx: Ctx, db: Tx, id: string, input: PublishInput) {
  const slip = await db.query.salarySlips.findFirst({ where: eq(salarySlips.id, id) });
  if (!slip) throw new UserError("This slip no longer exists.");
  const emp = (await db.query.employees.findFirst({ where: eq(employees.id, slip.employeeId) }))!;
  assertCan(ctx, "salary.publish", emp.branchId);
  if (isSelf(ctx, emp.id) && !ctx.isSuperadmin) throw new AuthError("You can't publish your own salary slip.");
  if (slip.status !== "draft") throw new UserError(`This slip is already ${slip.status}.`);
  if (input.applyStamp && !can(ctx, "stamp.apply")) throw new AuthError("You don't have permission to apply the company stamp.");
  if (input.applySignature && !can(ctx, "signature.apply")) throw new AuthError("You don't have permission to apply the authorised signature.");
  if ((input.applyStamp || input.applySignature) && !input.confirmOfficial) {
    throw new UserError("Confirm that you're issuing an official stamped or signed document.");
  }
  const stamp = input.applyStamp ? await getActiveAsset(db, "stamp") : null;
  const signature = input.applySignature ? await getActiveAsset(db, "signature") : null;
  if (input.applyStamp && !stamp) throw new UserError("No active company stamp is available. A Superadmin can upload one in Settings.");
  if (input.applySignature && !signature) throw new UserError("No active signature is available. A Superadmin can upload one in Settings.");
  let scheduledAt: Date | null = null;
  if (input.email === "scheduled") {
    if (!input.emailAt) throw new UserError("Choose when to email the slip.", { emailAt: "Required" });
    scheduledAt = new Date(input.emailAt);
    if (Number.isNaN(scheduledAt.getTime())) throw new UserError("Choose a valid date and time.");
  }

  const pdf = await renderSalarySlip({
    ...(await slipData(db, slip)),
    draft: false,
    stampPng: stamp?.png ? new Uint8Array(stamp.png) : null,
    signaturePng: signature?.png ? new Uint8Array(signature.png) : null,
    placeholders: { stamp: false, signature: false },
  });

  return db.transaction(async (tx) => {
    const file = await storeFile(tx, {
      data: Buffer.from(pdf),
      originalName: `Salary slip ${slipPeriod(slip.periodYear, slip.periodMonth)} ${slip.employeeCode}${slip.revision > 1 ? ` rev${slip.revision}` : ""}.pdf`,
      mimeType: "application/pdf",
      category: "generated_pdf",
      uploadedBy: ctx.user.id,
    });
    if (slip.supersedesId) {
      await tx.update(salarySlips).set({ status: "superseded", updatedAt: new Date() }).where(and(eq(salarySlips.id, slip.supersedesId), eq(salarySlips.status, "published")));
    }
    const updated = await tx
      .update(salarySlips)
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
      .where(and(eq(salarySlips.id, id), eq(salarySlips.status, "draft")))
      .returning();
    if (!updated.length) throw new UserError("Someone else just published this slip.");
    const doc = { type: "salary_slip", id: slip.id, ref: slip.refNo, revision: slip.revision, employeeId: emp.id };
    if (stamp) await logAssetUse(tx, ctx, stamp.asset, doc);
    if (signature) await logAssetUse(tx, ctx, signature.asset, doc);
    await audit(tx, ctx, {
      action: "salary.publish",
      entityType: "salary_slip",
      entityId: slip.id,
      summary: `Published salary slip ${slip.refNo}${slip.revision > 1 ? ` (revision ${slip.revision})` : ""} for ${emp.fullName}${stamp ? ", stamped" : ""}${signature ? ", signed" : ""}`,
      metadata: { stampAsset: stamp?.asset.version ?? null, signatureAsset: signature?.asset.version ?? null, email: input.email },
    });
    const owner = await getUserByEmployee(tx, emp.id);
    if (owner) {
      await notify(tx, {
        userIds: [owner.id],
        type: "salary_slip",
        title: `Your salary slip for ${MONTHS[slip.periodMonth - 1]} ${slip.periodYear} is ready`,
        body: slip.revision > 1 ? "This is a corrected version that replaces the earlier slip." : `Net pay ${formatINR(slip.netPay, { symbol: true })}`,
        link: `/payslips/${slip.id}`,
        createdBy: ctx.user.id,
      });
    }
    if (input.email !== "none") await queueSlipEmail(tx, ctx, updated[0], emp, scheduledAt ?? new Date());
    return updated[0];
  });
}

async function queueSlipEmail(tx: Tx, ctx: Ctx, slip: Slip, emp: typeof employees.$inferSelect, when: Date) {
  if (!slip.pdfFileId) return;
  const period = `${MONTHS[slip.periodMonth - 1]} ${slip.periodYear}`;
  const mail = noticeEmail({
    title: `Salary slip for ${period}`,
    greetingName: emp.fullName,
    paragraphs: [
      `Your salary slip for ${period} is attached${slip.revision > 1 ? ". It replaces the version sent earlier" : ""}.`,
      `You can also download it any time from the HR portal.`,
    ],
    action: { href: new URL(`/payslips/${slip.id}`, env().APP_URL).toString(), label: "Open salary slips" },
    footerNote: "This email contains confidential salary information intended only for the addressee.",
  });
  await tx.insert(mailQueue).values({
    toEmail: emp.officialEmail,
    subject: `Salary slip for ${period}`,
    html: mail.html,
    text: mail.text,
    attachmentFileIds: [slip.pdfFileId],
    kind: "salary_slip",
    refId: slip.id,
    scheduledAt: when,
    createdBy: ctx.user.id,
  });
}

/** Schedule emails for every published slip of a month that hasn't been queued yet. */
export async function scheduleMonthEmails(ctx: Ctx, db: Tx, input: { year: number; month: number; at: string }) {
  assertCan(ctx, "salary.publish");
  const when = new Date(input.at);
  if (Number.isNaN(when.getTime())) throw new UserError("Choose a valid date and time.");
  const scope = branchFilter(ctx, "salary.publish");
  const where = [eq(salarySlips.periodYear, input.year), eq(salarySlips.periodMonth, input.month), eq(salarySlips.status, "published")];
  if (scope) where.push(inArray(employees.branchId, scope));
  const rows = await db.select({ s: salarySlips, e: employees }).from(salarySlips).innerJoin(employees, eq(employees.id, salarySlips.employeeId)).where(and(...where));
  let queued = 0;
  await db.transaction(async (tx) => {
    for (const r of rows) {
      const already = await tx.query.mailQueue.findFirst({ where: and(eq(mailQueue.kind, "salary_slip"), eq(mailQueue.refId, r.s.id), ne(mailQueue.status, "cancelled"), ne(mailQueue.status, "failed")) });
      if (already) continue;
      await queueSlipEmail(tx, ctx, r.s, r.e, when);
      queued++;
    }
    await audit(tx, ctx, { action: "salary.schedule_email", entityType: "salary_slip", summary: `Scheduled ${queued} salary slip emails for ${slipPeriod(input.year, input.month)} at ${when.toISOString()}` });
  });
  return queued;
}

export async function createRevision(ctx: Ctx, db: Tx, id: string, reason: string) {
  const slip = await db.query.salarySlips.findFirst({ where: eq(salarySlips.id, id) });
  if (!slip) throw new UserError("This slip no longer exists.");
  const emp = (await db.query.employees.findFirst({ where: eq(employees.id, slip.employeeId) }))!;
  assertCan(ctx, "salary.edit", emp.branchId);
  if (slip.status !== "published") throw new UserError("Only published slips can be revised.");
  const open = await db.query.salarySlips.findFirst({
    where: and(eq(salarySlips.employeeId, slip.employeeId), eq(salarySlips.periodYear, slip.periodYear), eq(salarySlips.periodMonth, slip.periodMonth), eq(salarySlips.status, "draft")),
  });
  if (open) return open;
  return db.transaction(async (tx) => {
    const [rev] = await tx
      .insert(salarySlips)
      .values({
        refNo: slip.refNo,
        employeeId: slip.employeeId,
        periodYear: slip.periodYear,
        periodMonth: slip.periodMonth,
        revision: slip.revision + 1,
        supersedesId: slip.id,
        employeeName: slip.employeeName,
        employeeCode: slip.employeeCode,
        designation: slip.designation,
        earnings: slip.earnings,
        deductions: slip.deductions,
        totalEarnings: slip.totalEarnings,
        totalDeductions: slip.totalDeductions,
        netPay: slip.netPay,
        issueDate: slip.issueDate,
        notes: slip.notes,
        revisionReason: reason,
        createdBy: ctx.user.id,
      })
      .returning();
    await audit(tx, ctx, { action: "salary.revision_create", entityType: "salary_slip", entityId: rev.id, summary: `Started revision ${rev.revision} of ${slip.refNo}: ${reason}` });
    return rev;
  });
}

export async function voidSlip(ctx: Ctx, db: Tx, id: string, reason: string) {
  const slip = await db.query.salarySlips.findFirst({ where: eq(salarySlips.id, id) });
  if (!slip) throw new UserError("This slip no longer exists.");
  const emp = (await db.query.employees.findFirst({ where: eq(employees.id, slip.employeeId) }))!;
  assertCan(ctx, slip.status === "draft" ? "salary.edit" : "salary.archive", emp.branchId);
  if (!["draft", "published"].includes(slip.status)) throw new UserError(`This slip is already ${slip.status}.`);
  await db.transaction(async (tx) => {
    await tx.update(salarySlips).set({ status: "voided", voidedBy: ctx.user.id, voidedAt: new Date(), voidReason: reason, updatedAt: new Date() }).where(eq(salarySlips.id, id));
    // Cancel any unsent email for it.
    await tx.update(mailQueue).set({ status: "cancelled" }).where(and(eq(mailQueue.kind, "salary_slip"), eq(mailQueue.refId, id), eq(mailQueue.status, "pending")));
    await audit(tx, ctx, { action: slip.status === "draft" ? "salary.draft_discard" : "salary.void", entityType: "salary_slip", entityId: id, summary: `${slip.status === "draft" ? "Discarded draft" : "Voided"} ${slip.refNo} for ${emp.fullName}: ${reason}` });
  });
  return slip.status as "draft" | "published";
}

export async function listSlips(ctx: Ctx, db: Tx, f: { year?: number; month?: number; status?: string; employeeId?: string; branchId?: string }) {
  const scope = branchFilter(ctx, "salary.view");
  if (Array.isArray(scope) && !scope.length) throw new AuthError();
  const where = [];
  if (scope) where.push(inArray(employees.branchId, scope));
  if (f.year) where.push(eq(salarySlips.periodYear, f.year));
  if (f.month) where.push(eq(salarySlips.periodMonth, f.month));
  if (f.status) where.push(eq(salarySlips.status, f.status));
  else where.push(inArray(salarySlips.status, ["draft", "published"]));
  if (f.employeeId) where.push(eq(salarySlips.employeeId, f.employeeId));
  if (f.branchId) where.push(eq(employees.branchId, f.branchId));
  return db
    .select({ s: salarySlips, branchId: employees.branchId, publisher: users.displayName })
    .from(salarySlips)
    .innerJoin(employees, eq(employees.id, salarySlips.employeeId))
    .leftJoin(users, eq(users.id, salarySlips.publishedBy))
    .where(and(...where))
    .orderBy(desc(salarySlips.periodYear), desc(salarySlips.periodMonth), asc(salarySlips.employeeName));
}

export async function mySlips(ctx: Ctx, db: Tx) {
  if (!ctx.employee) return [];
  return db
    .select()
    .from(salarySlips)
    .where(and(eq(salarySlips.employeeId, ctx.employee.id), eq(salarySlips.status, "published")))
    .orderBy(desc(salarySlips.periodYear), desc(salarySlips.periodMonth));
}

export async function slipHistory(ctx: Ctx, db: Tx, employeeId: string) {
  const emp = await db.query.employees.findFirst({ where: eq(employees.id, employeeId) });
  if (!emp) return [];
  if (!can(ctx, "salary.view", emp.branchId)) {
    if (!isSelf(ctx, employeeId)) throw new AuthError();
    return mySlips(ctx, db);
  }
  return db.select().from(salarySlips).where(eq(salarySlips.employeeId, employeeId)).orderBy(desc(salarySlips.periodYear), desc(salarySlips.periodMonth), desc(salarySlips.revision));
}

export async function readSlipPdf(ctx: Ctx, db: Tx, id: string) {
  const found = await getSlip(ctx, db, id);
  if (!found || !found.slip.pdfFileId) return null;
  const stored = await readStoredFile(db, found.slip.pdfFileId);
  if (!stored) return null;
  await audit(db, ctx, { action: "salary.download", entityType: "salary_slip", entityId: id, summary: `Downloaded ${found.slip.refNo}` });
  return { data: stored.data, name: stored.file.originalName };
}

/* ───── Templates ───── */

export async function listTemplates(ctx: Ctx, db: Tx) {
  assertCan(ctx, "salary.create");
  return db.select().from(salaryTemplates).where(eq(salaryTemplates.archived, false)).orderBy(asc(salaryTemplates.name));
}

export async function saveTemplate(ctx: Ctx, db: Tx, input: { id?: string | null; name: string; earnings: SalaryLine[]; deductions: SalaryLine[]; archived?: boolean }) {
  assertCan(ctx, "salary.create");
  const earnings = cleanLines(input.earnings, "earning");
  const deductions = cleanLines(input.deductions, "deduction");
  if (input.id) {
    await db.update(salaryTemplates).set({ name: input.name, earnings, deductions, archived: input.archived ?? false, updatedAt: new Date() }).where(eq(salaryTemplates.id, input.id));
    await audit(db, ctx, { action: "salary.template_update", entityType: "salary_template", entityId: input.id, summary: `Updated salary template ${input.name}` });
    return input.id;
  }
  const [row] = await db.insert(salaryTemplates).values({ name: input.name, earnings, deductions, createdBy: ctx.user.id }).returning();
  await audit(db, ctx, { action: "salary.template_create", entityType: "salary_template", entityId: row.id, summary: `Created salary template ${input.name}` });
  return row.id;
}

/** Bulk drafts for several employees, from a template or from each employee's previous slip. */
export async function bulkCreate(
  ctx: Ctx,
  db: Tx,
  input: { employeeIds: string[]; periodYear: number; periodMonth: number; source: "template" | "previous"; templateId: string | null; issueDate: string },
) {
  assertCan(ctx, "salary.create");
  const tpl = input.source === "template" && input.templateId ? await db.query.salaryTemplates.findFirst({ where: eq(salaryTemplates.id, input.templateId) }) : null;
  if (input.source === "template" && !tpl) throw new UserError("Choose a salary template.");
  const results: { employeeId: string; name: string; ok: boolean; message: string; slipId?: string }[] = [];
  for (const employeeId of input.employeeIds) {
    const { e } = await loadEmployee(db, employeeId);
    try {
      let earnings: SalaryLine[];
      let deductions: SalaryLine[];
      if (tpl) {
        earnings = tpl.earnings;
        deductions = tpl.deductions;
      } else {
        const prev = await db.query.salarySlips.findFirst({
          where: and(eq(salarySlips.employeeId, employeeId), eq(salarySlips.status, "published")),
          orderBy: [desc(salarySlips.periodYear), desc(salarySlips.periodMonth)],
        });
        if (!prev) throw new UserError("No earlier published slip to copy from.");
        earnings = prev.earnings;
        deductions = prev.deductions;
      }
      const slip = await createDraft(ctx, db, { employeeId, periodYear: input.periodYear, periodMonth: input.periodMonth, earnings, deductions, issueDate: input.issueDate, notes: null });
      results.push({ employeeId, name: e.fullName, ok: true, message: "Draft created", slipId: slip.id });
    } catch (err) {
      results.push({ employeeId, name: e.fullName, ok: false, message: err instanceof Error ? err.message : "Failed" });
    }
  }
  return results;
}

/* ───── Excel import ───── */

export async function buildImportTemplate(ctx: Ctx, db: Tx, templateId: string) {
  assertCan(ctx, "salary.create");
  const tpl = await db.query.salaryTemplates.findFirst({ where: eq(salaryTemplates.id, templateId) });
  if (!tpl) throw new UserError("Choose a salary template.");
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Salary data");
  const header = ["Employee ID", "Employee name"];
  tpl.earnings.forEach((l, i) => l.label && header.push(`Earning ${i + 1}: ${l.label}`));
  tpl.deductions.forEach((l, i) => l.label && header.push(`Deduction ${i + 1}: ${l.label}`));
  ws.addRow(header);
  ws.getRow(1).font = { bold: true };
  const scope = branchFilter(ctx, "salary.create");
  const emps = await db
    .select()
    .from(employees)
    .where(and(ne(employees.status, "exited"), scope ? inArray(employees.branchId, scope) : undefined))
    .orderBy(asc(employees.fullName));
  for (const e of emps) ws.addRow([e.employeeCode, e.fullName]);
  ws.columns.forEach((c, i) => (c.width = i < 2 ? 22 : 26));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export type ImportPreviewRow = {
  row: number;
  employeeCode: string;
  employeeId: string | null;
  employeeName: string | null;
  earnings: SalaryLine[];
  deductions: SalaryLine[];
  totals: { totalEarnings: string; totalDeductions: string; netPay: string } | null;
  errors: string[];
};

export async function previewImport(ctx: Ctx, db: Tx, data: Buffer, input: { templateId: string; periodYear: number; periodMonth: number }) {
  assertCan(ctx, "salary.create");
  const tpl = await db.query.salaryTemplates.findFirst({ where: eq(salaryTemplates.id, input.templateId) });
  if (!tpl) throw new UserError("Choose a salary template.");
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(data as unknown as ArrayBuffer);
  } catch {
    throw new UserError("That file couldn't be read as an Excel workbook (.xlsx).");
  }
  const ws = wb.worksheets[0];
  if (!ws) throw new UserError("The workbook is empty.");
  const head = (ws.getRow(1).values as unknown[]).map((v) => String(v ?? "").trim());
  const codeCol = head.findIndex((h) => /^employee id$/i.test(h));
  if (codeCol < 0) throw new UserError('The first row needs an "Employee ID" column. Download the template to get the right layout.');
  const colFor = (kind: "Earning" | "Deduction", i: number) => head.findIndex((h) => h.toLowerCase().startsWith(`${kind.toLowerCase()} ${i + 1}:`));
  const out: ImportPreviewRow[] = [];
  const seen = new Set<string>();
  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const code = String((row.getCell(codeCol).value as string | null) ?? "").trim();
    if (!code) continue;
    const errors: string[] = [];
    if (seen.has(code)) errors.push("This employee appears more than once in the file.");
    seen.add(code);
    const cell = (c: number) => {
      if (c < 0) return "";
      const v = row.getCell(c).value as unknown;
      if (v === null || v === undefined) return "";
      if (typeof v === "object" && v && "result" in v) return String((v as { result: unknown }).result ?? "");
      return String(v).trim();
    };
    const map = (lines: SalaryLine[], kind: "Earning" | "Deduction") =>
      lines.map((l, i) => {
        const raw = cell(colFor(kind, i)).replace(/,/g, "");
        if (raw && !isValidMoney(raw)) errors.push(`${l.label}: "${raw}" isn't a number.`);
        return { ...l, amount: raw && isValidMoney(raw) ? normalizeMoney(raw) : l.label ? (l.amount === "" ? "" : "0.00") : "" };
      });
    const earnings = map(tpl.earnings, "Earning");
    const deductions = map(tpl.deductions, "Deduction");
    const emp = await db.query.employees.findFirst({ where: eq(employees.employeeCode, code) });
    if (!emp) errors.push(`No employee with ID ${code}.`);
    else if (!can(ctx, "salary.create", emp.branchId)) errors.push("You can't create slips for this employee's branch.");
    else {
      const clash = await db.query.salarySlips.findFirst({
        where: and(eq(salarySlips.employeeId, emp.id), eq(salarySlips.periodYear, input.periodYear), eq(salarySlips.periodMonth, input.periodMonth), or(eq(salarySlips.status, "draft"), eq(salarySlips.status, "published"))),
      });
      if (clash) errors.push(`A ${clash.status} slip for this month already exists.`);
    }
    const totals = errors.length ? null : computeSalaryTotals(earnings, deductions);
    if (totals?.netPay.startsWith("-")) errors.push("Deductions are larger than earnings.");
    out.push({ row: r, employeeCode: code, employeeId: emp?.id ?? null, employeeName: emp?.fullName ?? null, earnings, deductions, totals, errors });
  }
  return out;
}

/** Re-reads the uploaded workbook on the server (never trusts rows sent back by the browser). */
export async function commitImport(ctx: Ctx, db: Tx, data: Buffer, input: { templateId: string; periodYear: number; periodMonth: number; issueDate: string }) {
  assertCan(ctx, "salary.create");
  if (!isValidISODate(input.issueDate)) throw new UserError("Choose the issue date.", { issueDate: "Required" });
  const rows = await previewImport(ctx, db, data, input);
  const results: { code: string; ok: boolean; slipId?: string; error?: string }[] = [];
  for (const r of rows) {
    if (!r.employeeId || r.errors.length) continue;
    try {
      const slip = await createDraft(ctx, db, { employeeId: r.employeeId, periodYear: input.periodYear, periodMonth: input.periodMonth, earnings: r.earnings, deductions: r.deductions, issueDate: input.issueDate, notes: "Imported from Excel" });
      results.push({ code: r.employeeCode, ok: true, slipId: slip.id });
    } catch (err) {
      results.push({ code: r.employeeCode, ok: false, error: err instanceof Error ? err.message : "Failed" });
    }
  }
  return results;
}

export function describeIssueDate(iso: string) {
  return ordinalDate(iso);
}


/** Employees the user may create slips for (branch scope applied; never themselves unless Superadmin). */
export async function slipEmployeeOptions(ctx: Ctx, db: Tx) {
  const scope = branchFilter(ctx, "salary.create");
  if (Array.isArray(scope) && !scope.length) return [];
  const rows = await db
    .select({ id: employees.id, fullName: employees.fullName, employeeCode: employees.employeeCode, branchId: employees.branchId, designation: designations.name, status: employees.status })
    .from(employees)
    .leftJoin(designations, eq(designations.id, employees.designationId))
    .where(and(ne(employees.status, "exited"), scope ? inArray(employees.branchId, scope) : undefined))
    .orderBy(asc(employees.fullName));
  return rows.filter((r) => ctx.isSuperadmin || !isSelf(ctx, r.id));
}

/** Every version of one employee's slip for one month, newest first. */
export async function slipVersions(ctx: Ctx, db: Tx, slip: Slip) {
  const all = await slipHistory(ctx, db, slip.employeeId);
  return all.filter((s) => s.periodYear === slip.periodYear && s.periodMonth === slip.periodMonth);
}
