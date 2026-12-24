"use server";
import { z } from "zod";
import { action, zId, zOptText, zText } from "@/server/lib/action";
import { saveBranch, saveCompany, saveListItem, saveModules, savePolicy } from "@/server/services/org";
import { reorderFields, saveField, saveSection, setFieldArchived } from "@/server/services/custom-fields";
import { saveLeaveType, runCarryForward } from "@/server/services/leave";
import { saveCategory } from "@/server/services/expenses";
import { reactivateAsset, revokeAsset } from "@/server/services/official-assets";

export const saveCompanyAction = action(
  z.object({
    name: zText(120, "Legal name"),
    displayName: zText(80, "Name"),
    address: zText(300, "Address"),
    cin: z.string().trim().max(30),
    email: z.string().trim().max(120),
    phone: z.string().trim().max(30),
    website: z.string().trim().max(120),
  }),
  async (ctx, input, db) => {
    await saveCompany(ctx, db, input);
    return { data: null, message: "Company details saved." };
  },
);

export const saveModulesAction = action(
  z.object({ attendance: z.boolean(), leave: z.boolean(), expenses: z.boolean(), helpdesk: z.boolean(), announcements: z.boolean(), documents: z.boolean(), salary: z.boolean(), onboarding: z.boolean() }),
  async (ctx, input, db) => {
    await saveModules(ctx, db, input);
    return { data: null, message: "Modules updated." };
  },
);

export const saveMailSettingsAction = action(z.object({ emailSalarySlipOnPublish: z.boolean(), emailNotifications: z.boolean() }), async (ctx, input, db) => {
  await savePolicy(ctx, db, "mail", input);
  return { data: null, message: "Email settings saved." };
});

export const saveAttendanceSettingsAction = action(z.object({ allowWorkFromHome: z.boolean(), selfCheckIn: z.boolean() }), async (ctx, input, db) => {
  await savePolicy(ctx, db, "attendance", input);
  return { data: null, message: "Attendance settings saved." };
});

export const saveLeaveSettingsAction = action(z.object({ managerCanApprove: z.boolean() }), async (ctx, input, db) => {
  await savePolicy(ctx, db, "leave", input);
  return { data: null, message: "Leave settings saved." };
});

export const saveDocumentSettingsAction = action(z.object({ salarySlipLogo: z.boolean() }), async (ctx, input, db) => {
  await savePolicy(ctx, db, "documents", input);
  return { data: null, message: "Document settings saved." };
});

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time like 09:30");
export const saveBranchAction = action(
  z.object({
    id: zId.nullish(),
    code: z.string().trim().toUpperCase().max(5),
    name: zText(60, "Name"),
    city: zText(60, "City"),
    address: zOptText(300),
    workingDays: z.array(z.number().int().min(0).max(6)).max(7),
    officeStart: hhmm,
    officeEnd: hhmm,
    graceMinutes: z.number().int().min(0).max(180),
  }),
  async (ctx, input, db) => {
    await saveBranch(ctx, db, input);
    return { data: null, message: "Office saved." };
  },
);

export const saveListItemAction = action(
  z.object({ list: z.enum(["departments", "designations", "employmentTypes"]), id: zId.nullish(), name: zText(80, "Name"), archived: z.boolean().optional() }),
  async (ctx, { list, ...input }, db) => {
    await saveListItem(ctx, db, list, input);
    return { data: null, message: input.archived ? "Archived." : "Saved." };
  },
);

export const saveFieldAction = action(
  z.object({
    id: zId.nullish(),
    label: zText(80, "Label"),
    type: z.enum(["short_text", "long_text", "number", "currency", "date", "email", "phone", "dropdown", "multi_select", "checkbox", "file"]),
    sectionId: zId.or(z.literal("")).nullish().transform((v) => v || null),
    required: z.boolean(),
    defaultValue: z.unknown(),
    options: z.array(z.string().max(80)).max(100).nullable(),
    helpText: zOptText(200),
    visibility: z.enum(["everyone", "managers", "self_and_hr", "hr"]),
    employeeEditable: z.boolean(),
  }),
  async (ctx, input, db) => {
    await saveField(ctx, db, input);
    return { data: null, message: input.id ? "Field saved." : "Field added." };
  },
);

export const archiveFieldAction = action(z.object({ id: zId, archived: z.boolean() }), async (ctx, { id, archived }, db) => {
  await setFieldArchived(ctx, db, id, archived);
  return { data: null, message: archived ? "Field archived. Existing values are kept." : "Field restored." };
});

export const reorderFieldsAction = action(z.object({ ids: z.array(zId).max(200) }), async (ctx, { ids }, db) => {
  await reorderFields(ctx, db, ids);
  return null;
});

export const saveSectionAction = action(z.object({ id: zId.nullish(), name: zText(60, "Name"), archived: z.boolean().optional() }), async (ctx, input, db) => {
  await saveSection(ctx, db, input);
  return { data: null, message: "Section saved." };
});

const zNum = z
  .string()
  .trim()
  .regex(/^\d+(\.\d{1,2})?$/, "Enter a number")
  .or(z.literal(""));
export const saveLeaveTypeAction = action(
  z.object({
    id: zId.nullish(),
    code: z.string().trim().toUpperCase().regex(/^[A-Z]{1,6}$/, "1 to 6 letters"),
    name: zText(60, "Name"),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    paid: z.boolean(),
    annualAllocation: zNum,
    accrual: z.enum(["annual", "monthly", "none"]),
    carryForwardMax: zNum,
    allowHalfDay: z.boolean(),
    attachmentAfterDays: zNum.nullable(),
    unlimited: z.boolean(),
    minServiceMonths: z.number().int().min(0).max(120),
    branchIds: z.array(zId).max(10).nullable(),
    resetMonth: z.number().int().min(1).max(12),
    archived: z.boolean().optional(),
  }),
  async (ctx, input, db) => {
    await saveLeaveType(ctx, db, input);
    return { data: null, message: "Leave type saved." };
  },
);

export const runCarryForwardAction = action(z.object({ fromYear: z.number().int().min(2000).max(2100) }), async (ctx, { fromYear }, db) => {
  const r = await runCarryForward(ctx, db, fromYear);
  return { data: r, message: "Carry forward done." };
});

export const saveCategoryAction = action(z.object({ id: zId.nullish(), name: zText(60, "Name"), archived: z.boolean().optional() }), async (ctx, input, db) => {
  await saveCategory(ctx, db, input);
  return { data: null, message: "Category saved." };
});

export const revokeAssetAction = action(z.object({ id: zId }), async (ctx, { id }, db) => {
  await revokeAsset(ctx, db, id);
  return { data: null, message: "Revoked. It can no longer be applied to documents." };
});

export const reactivateAssetAction = action(z.object({ id: zId }), async (ctx, { id }, db) => {
  await reactivateAsset(ctx, db, id);
  return { data: null, message: "This version is now the active one." };
});
