import "server-only";
import ExcelJS from "exceljs";
import { eq } from "drizzle-orm";
import type { Tx } from "../db";
import { branches, departments, designations, employees, employmentTypes, users } from "../db/schema";
import { assertCan, can, type Ctx } from "../auth/context";
import { audit } from "../lib/audit";
import { UserError } from "../lib/errors";
import { addTableSheet, parseLooseDate, pick, readSheet, workbookBuffer } from "../lib/sheets";
import { checkAllowedEmail, isSuperadminEmail } from "@/lib/email-policy";
import { createEmployee } from "./employees";
import { decryptField } from "../lib/crypto";
import { readOwnImport } from "./files";

const TEMPLATE_COLUMNS = [
  { header: "Employee ID", key: "code", width: 14 },
  { header: "Full name", key: "name", width: 24 },
  { header: "Official email", key: "email", width: 30 },
  { header: "Personal email", key: "personalEmail", width: 26 },
  { header: "Phone", key: "phone", width: 16 },
  { header: "Date of birth", key: "dob", width: 14 },
  { header: "Joining date", key: "joining", width: 14 },
  { header: "Branch", key: "branch", width: 12 },
  { header: "Department", key: "department", width: 18 },
  { header: "Designation", key: "designation", width: 22 },
  { header: "Employment type", key: "type", width: 16 },
  { header: "Reporting manager email", key: "manager", width: 30 },
  { header: "Address", key: "address", width: 36 },
];

export async function employeeImportTemplate() {
  const wb = new ExcelJS.Workbook();
  const ws = addTableSheet(wb, "Employees", TEMPLATE_COLUMNS, []);
  ws.addRow({});
  const notes = wb.addWorksheet("How to fill");
  [
    "One employee per row. Full name, official email, joining date and branch are required.",
    "Official email must end with @impetus-research.com.",
    "Branch: use DEL or BLR (or the branch name).",
    "Dates: 2026-03-01 or 01/03/2026 (day first).",
    "Leave Employee ID empty to generate one (IR_DEL_37 and so on).",
    "Departments, designations and employment types that don't exist yet are created.",
  ].forEach((t) => notes.addRow([t]));
  notes.getColumn(1).width = 90;
  return workbookBuffer(wb);
}

export type EmployeeImportRow = {
  row: number;
  code: string | null;
  fullName: string;
  officialEmail: string;
  personalEmail: string | null;
  phone: string | null;
  dateOfBirth: string | null;
  joiningDate: string | null;
  branchId: string | null;
  branchLabel: string;
  department: string | null;
  designation: string | null;
  employmentType: string | null;
  managerEmail: string | null;
  address: string | null;
  errors: string[];
  warnings: string[];
};

export async function previewEmployeeImport(ctx: Ctx, db: Tx, data: Buffer, filename: string) {
  assertCan(ctx, "employees.create");
  const { rows } = await readSheet(data, filename);
  const allBranches = await db.select().from(branches);
  const existing = await db.select({ code: employees.employeeCode, email: employees.officialEmail }).from(employees);
  const existingUsers = new Set((await db.select({ email: users.email }).from(users)).map((u) => u.email));
  const codes = new Set(existing.map((e) => e.code.toLowerCase()));
  const emails = new Set(existing.map((e) => e.email));
  const deptNames = new Set((await db.select({ n: departments.name }).from(departments)).map((d) => d.n.toLowerCase()));
  const desigNames = new Set((await db.select({ n: designations.name }).from(designations)).map((d) => d.n.toLowerCase()));
  const typeNames = new Set((await db.select({ n: employmentTypes.name }).from(employmentTypes)).map((d) => d.n.toLowerCase()));
  const seenEmail = new Set<string>();
  const seenCode = new Set<string>();
  const fileEmails = new Set(rows.map((r) => pick(r.values, "official email", "email").toLowerCase()));

  const out: EmployeeImportRow[] = rows.map(({ row, values }) => {
    const errors: string[] = [];
    const warnings: string[] = [];
    const fullName = pick(values, "full name", "name");
    const rawEmail = pick(values, "official email", "email");
    const em = checkAllowedEmail(rawEmail);
    const officialEmail = em.ok ? em.email : rawEmail.toLowerCase();
    if (!fullName) errors.push("Full name is missing");
    if (!em.ok) errors.push(em.reason);
    else if (isSuperadminEmail(em.email)) errors.push("This address is reserved for a Superadmin");
    else if (!em.email.endsWith("@impetus-research.com")) errors.push("Use an @impetus-research.com address");
    if (emails.has(officialEmail) || existingUsers.has(officialEmail)) errors.push("An employee with this email already exists");
    if (seenEmail.has(officialEmail)) errors.push("This email appears twice in the file");
    seenEmail.add(officialEmail);
    const code = pick(values, "employee id", "employee code", "code") || null;
    if (code && codes.has(code.toLowerCase())) errors.push(`Employee ID ${code} is already in use`);
    if (code && seenCode.has(code.toLowerCase())) errors.push(`Employee ID ${code} appears twice in the file`);
    if (code) seenCode.add(code.toLowerCase());
    const joiningRaw = pick(values, "joining date", "date of joining", "doj");
    const joiningDate = parseLooseDate(joiningRaw);
    if (!joiningDate) errors.push(joiningRaw ? `"${joiningRaw}" isn't a date we can read` : "Joining date is missing");
    const dobRaw = pick(values, "date of birth", "dob");
    const dateOfBirth = parseLooseDate(dobRaw);
    if (dobRaw && !dateOfBirth) warnings.push(`Date of birth "${dobRaw}" was ignored`);
    const branchLabel = pick(values, "branch", "office", "location");
    const b = allBranches.find((x) => [x.code.toLowerCase(), x.name.toLowerCase()].includes(branchLabel.toLowerCase()) || (branchLabel.toLowerCase() === "bangalore" && x.code === "BLR"));
    if (!b) errors.push(branchLabel ? `Unknown branch "${branchLabel}"` : "Branch is missing");
    else if (!can(ctx, "employees.create", b.id)) errors.push(`You can't add employees to ${b.name}`);
    const department = pick(values, "department") || null;
    const designation = pick(values, "designation", "title") || null;
    const employmentType = pick(values, "employment type", "type") || null;
    if (department && !deptNames.has(department.toLowerCase())) warnings.push(`Department "${department}" will be created`);
    if (designation && !desigNames.has(designation.toLowerCase())) warnings.push(`Designation "${designation}" will be created`);
    if (employmentType && !typeNames.has(employmentType.toLowerCase())) warnings.push(`Employment type "${employmentType}" will be created`);
    const managerEmail = pick(values, "reporting manager email", "manager email", "reporting manager").toLowerCase() || null;
    if (managerEmail && !emails.has(managerEmail) && !fileEmails.has(managerEmail)) warnings.push("Reporting manager not found, left empty");
    return {
      row,
      code,
      fullName,
      officialEmail,
      personalEmail: pick(values, "personal email") || null,
      phone: pick(values, "phone", "mobile") || null,
      dateOfBirth,
      joiningDate,
      branchId: b?.id ?? null,
      branchLabel: b?.name ?? branchLabel,
      department,
      designation,
      employmentType,
      managerEmail,
      address: pick(values, "address") || null,
      errors,
      warnings,
    };
  });
  return { rows: out, valid: out.filter((r) => !r.errors.length).length, invalid: out.filter((r) => r.errors.length).length };
}

async function findOrCreate(tx: Tx, table: typeof departments | typeof designations | typeof employmentTypes, name: string | null) {
  if (!name) return null;
  const all = await tx.select().from(table);
  const hit = all.find((r) => r.name.toLowerCase() === name.toLowerCase());
  if (hit) return hit.id;
  const [row] = await tx.insert(table).values({ name }).returning();
  return row.id;
}

export async function previewEmployeeImportFile(ctx: Ctx, db: Tx, fileId: string) {
  const f = await readOwnImport(ctx, db, fileId);
  return previewEmployeeImport(ctx, db, f.data, f.name);
}

/** Re-parses the uploaded file on the server, so the client can't alter rows between preview and commit. */
export async function commitEmployeeImport(ctx: Ctx, db: Tx, fileId: string, opts: { activateAccounts: boolean }) {
  assertCan(ctx, "employees.create");
  const { rows } = await previewEmployeeImportFile(ctx, db, fileId);
  const valid = rows.filter((r) => !r.errors.length);
  if (!valid.length) throw new UserError("There are no valid rows to import.");
  return db.transaction(async (tx) => {
    const created: { id: string; email: string }[] = [];
    for (const r of valid) {
      const emp = await createEmployee(ctx, tx, {
        employeeCode: r.code,
        fullName: r.fullName,
        officialEmail: r.officialEmail,
        personalEmail: r.personalEmail,
        phone: r.phone,
        dateOfBirth: r.dateOfBirth,
        joiningDate: r.joiningDate!,
        branchId: r.branchId!,
        departmentId: await findOrCreate(tx, departments, r.department),
        designationId: await findOrCreate(tx, designations, r.designation),
        employmentTypeId: await findOrCreate(tx, employmentTypes, r.employmentType),
        reportingManagerId: null,
        address: r.address,
        emergencyContactName: null,
        emergencyContactPhone: null,
        emergencyContactRelation: null,
        roleIds: [],
        createAccount: opts.activateAccounts,
      });
      created.push({ id: emp.id, email: r.officialEmail });
    }
    // Second pass: reporting managers (they may be in the same file).
    for (const r of valid) {
      if (!r.managerEmail) continue;
      const mgr = await tx.query.employees.findFirst({ where: eq(employees.officialEmail, r.managerEmail) });
      const me = created.find((c) => c.email === r.officialEmail);
      if (mgr && me && mgr.id !== me.id) await tx.update(employees).set({ reportingManagerId: mgr.id }).where(eq(employees.id, me.id));
    }
    await audit(tx, ctx, { action: "employee.import", entityType: "employee", entityId: null, summary: `Imported ${created.length} employees from a spreadsheet` });
    return { created: created.length, skipped: rows.length - valid.length };
  });
}

/** Spreadsheet export of the employees the user may see. Sensitive columns only with employees.sensitive. */
export async function exportEmployees(ctx: Ctx, db: Tx) {
  assertCan(ctx, "employees.export");
  const all = await db
    .select({ e: employees, branch: branches.name, branchId: branches.id, dept: departments.name, desig: designations.name, type: employmentTypes.name })
    .from(employees)
    .leftJoin(branches, eq(branches.id, employees.branchId))
    .leftJoin(departments, eq(departments.id, employees.departmentId))
    .leftJoin(designations, eq(designations.id, employees.designationId))
    .leftJoin(employmentTypes, eq(employmentTypes.id, employees.employmentTypeId));
  const rows = all.filter((r) => can(ctx, "employees.export", r.e.branchId));
  const names = new Map(all.map((r) => [r.e.id, r.e.fullName]));
  const sensitiveAll = rows.every((r) => can(ctx, "employees.sensitive", r.e.branchId));
  const columns = [
    { header: "Employee ID", key: "code" },
    { header: "Full name", key: "name", width: 24 },
    { header: "Official email", key: "email", width: 30 },
    { header: "Personal email", key: "personalEmail", width: 26 },
    { header: "Phone", key: "phone" },
    { header: "Date of birth", key: "dob" },
    { header: "Joining date", key: "joining" },
    { header: "Status", key: "status" },
    { header: "Last working date", key: "lwd" },
    { header: "Branch", key: "branch" },
    { header: "Department", key: "department", width: 18 },
    { header: "Designation", key: "designation", width: 22 },
    { header: "Employment type", key: "type" },
    { header: "Reporting manager", key: "manager", width: 22 },
    { header: "Address", key: "address", width: 36 },
    ...(sensitiveAll
      ? [
          { header: "Bank", key: "bank" },
          { header: "Account number", key: "account", width: 20 },
          { header: "IFSC", key: "ifsc" },
          { header: "PAN", key: "pan" },
          { header: "UAN", key: "uan" },
          { header: "Annual CTC", key: "ctc" },
        ]
      : []),
  ];
  const data = rows.map((r) => ({
    code: r.e.employeeCode,
    name: r.e.fullName,
    email: r.e.officialEmail,
    personalEmail: r.e.personalEmail,
    phone: r.e.phone,
    dob: r.e.dateOfBirth,
    joining: r.e.joiningDate,
    status: r.e.status,
    lwd: r.e.lastWorkingDate,
    branch: r.branch,
    department: r.dept,
    designation: r.desig,
    type: r.type,
    manager: r.e.reportingManagerId ? names.get(r.e.reportingManagerId) : null,
    address: r.e.address,
    ...(sensitiveAll
      ? { bank: r.e.bankName, account: decryptField(r.e.bankAccountNumberEnc), ifsc: r.e.bankIfsc, pan: decryptField(r.e.panEnc), uan: r.e.uan, ctc: r.e.annualCtc ? Number(r.e.annualCtc) : null }
      : {}),
  }));
  const wb = new ExcelJS.Workbook();
  addTableSheet(wb, "Employees", columns, data);
  await audit(db, ctx, { action: "employee.export", entityType: "employee", entityId: null, summary: `Exported ${data.length} employee records${sensitiveAll ? " including bank and statutory details" : ""}` });
  return workbookBuffer(wb);
}
