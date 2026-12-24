"use server";
import { z } from "zod";
import { action, zDate, zId, zOptDate, zOptText, zText } from "@/server/lib/action";
import {
  createEmployee,
  setAccountStatus,
  setEmployeeRoles,
  setEmploymentStatus,
  suggestEmployeeCode,
  updateEmployee,
} from "@/server/services/employees";
import { addEmployeeDoc, archiveEmployeeDoc } from "@/server/services/employee-docs";
import { saveFieldValues } from "@/server/services/custom-fields";
import { commitEmployeeImport, previewEmployeeImportFile } from "@/server/services/employee-import";

const zOptId = zId.or(z.literal("")).nullish().transform((v) => v || null);
const zOptEmail = z
  .string()
  .trim()
  .toLowerCase()
  .email("Enter a valid email")
  .or(z.literal(""))
  .nullish()
  .transform((v) => v || null);
const zPhone = z
  .string()
  .trim()
  .regex(/^\+?[0-9 ()-]{7,20}$/, "Enter a valid phone number")
  .or(z.literal(""))
  .nullish()
  .transform((v) => v || null);

const sensitive = z
  .object({
    bankName: zOptText(100),
    bankAccountName: zOptText(120),
    bankAccountNumber: z
      .string()
      .trim()
      .regex(/^[0-9 ]{6,24}$/, "Enter digits only")
      .or(z.literal(""))
      .nullish()
      .transform((v) => v || null),
    bankIfsc: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, "IFSC looks like HDFC0001234")
      .or(z.literal(""))
      .nullish()
      .transform((v) => v || null),
    pan: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/, "PAN looks like ABCDE1234F")
      .or(z.literal(""))
      .nullish()
      .transform((v) => v || null),
    aadhaar: z
      .string()
      .trim()
      .regex(/^[0-9 ]{12,14}$/, "Aadhaar has 12 digits")
      .or(z.literal(""))
      .nullish()
      .transform((v) => v || null),
    uan: zOptText(20),
    esicNumber: zOptText(20),
    annualCtc: z
      .string()
      .trim()
      .regex(/^\d+(\.\d{1,2})?$/, "Enter an amount like 600000")
      .or(z.literal(""))
      .nullish()
      .transform((v) => v || null),
  })
  .optional();

const base = {
  employeeCode: zOptText(30),
  fullName: zText(120, "Full name"),
  officialEmail: z.string().trim().toLowerCase().email("Enter a valid email"),
  personalEmail: zOptEmail,
  phone: zPhone,
  dateOfBirth: zOptDate,
  joiningDate: zDate,
  departmentId: zOptId,
  designationId: zOptId,
  employmentTypeId: zOptId,
  reportingManagerId: zOptId,
  branchId: zId,
  address: zOptText(500),
  emergencyContactName: zOptText(120),
  emergencyContactPhone: zPhone,
  emergencyContactRelation: zOptText(60),
  photoFileId: zOptId,
  sensitive,
};

export const createEmployeeAction = action(
  z.object({ ...base, roleIds: z.array(zId).max(20), createAccount: z.boolean(), custom: z.record(z.string(), z.unknown()).optional() }),
  async (ctx, input, db) => {
    const { custom, ...rest } = input;
    const emp = await db.transaction(async (tx) => {
      const e = await createEmployee(ctx, tx, rest);
      await saveFieldValues(ctx, tx, e.id, custom ?? {}, { creating: true });
      return e;
    });
    return { data: { id: emp.id }, message: `${emp.fullName} has been added.` };
  },
);

export const updateEmployeeAction = action(
  z.object({ id: zId, data: z.object(base).partial() }),
  async (ctx, { id, data }, db) => {
    await updateEmployee(ctx, db, id, data);
    return { data: null, message: "Changes saved." };
  },
);

export const saveCustomFieldsAction = action(z.object({ employeeId: zId, values: z.record(z.string(), z.unknown()) }), async (ctx, { employeeId, values }, db) => {
  await saveFieldValues(ctx, db, employeeId, values);
  return { data: null, message: "Changes saved." };
});

export const setAccountStatusAction = action(z.object({ employeeId: zId, active: z.boolean() }), async (ctx, { employeeId, active }, db) => {
  await setAccountStatus(ctx, db, employeeId, active);
  return { data: null, message: active ? "Portal access turned on." : "Portal access turned off. They have been signed out." };
});

export const setEmploymentStatusAction = action(
  z.object({
    employeeId: zId,
    status: z.enum(["active", "notice", "exited"]),
    resignationDate: zOptDate,
    lastWorkingDate: zOptDate,
    exitReason: zOptText(500),
  }),
  async (ctx, { employeeId, ...input }, db) => {
    await setEmploymentStatus(ctx, db, employeeId, input);
    return { data: null, message: "Employment status updated." };
  },
);

export const setEmployeeRolesAction = action(z.object({ employeeId: zId, roleIds: z.array(zId).max(20) }), async (ctx, { employeeId, roleIds }, db) => {
  await setEmployeeRoles(ctx, db, employeeId, roleIds);
  return { data: null, message: "Roles updated." };
});

export const suggestCodeAction = action(z.object({ branchId: zId }), async (_ctx, { branchId }, db) => suggestEmployeeCode(db, branchId));

export const addEmployeeDocAction = action(
  z.object({ employeeId: zId, fileId: zId, title: zText(120, "Title"), docType: z.string().max(40), visibleToEmployee: z.boolean() }),
  async (ctx, input, db) => {
    await addEmployeeDoc(ctx, db, input);
    return { data: null, message: "Document added." };
  },
);

export const archiveEmployeeDocAction = action(z.object({ id: zId }), async (ctx, { id }, db) => {
  await archiveEmployeeDoc(ctx, db, id);
  return { data: null, message: "Document removed." };
});

export const previewEmployeeImportAction = action(z.object({ fileId: zId }), async (ctx, { fileId }, db) => previewEmployeeImportFile(ctx, db, fileId));

export const commitEmployeeImportAction = action(z.object({ fileId: zId, activateAccounts: z.boolean() }), async (ctx, { fileId, activateAccounts }, db) => {
  const r = await commitEmployeeImport(ctx, db, fileId, { activateAccounts });
  return { data: r, message: `${r.created} employees added${r.skipped ? `, ${r.skipped} rows skipped` : ""}.` };
});
