import { notFound } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { can } from "@/server/auth/context";
import { getAllSettings } from "@/server/services/settings";
import { allLists, listBranches } from "@/server/services/org";
import { listDefinitions, FIELD_TYPES, VISIBILITY } from "@/server/services/custom-fields";
import { leaveTypesAll } from "@/server/services/leave";
import { categories } from "@/server/services/expenses";
import { listAssets, listAssetUsage } from "@/server/services/official-assets";
import { PageHeader } from "@/components/ui/primitives";
import { LinkTabs } from "@/components/ui/menu";
import { smtpConfigured } from "@/server/env";
import {
  AssetsPanel,
  BranchesPanel,
  CategoriesPanel,
  CompanyPanel,
  FieldsPanel,
  LeaveTypesPanel,
  ListsPanel,
} from "./settings-client";

export const metadata = { title: "Settings" };

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const ctx = await requireContext();
  const sp = await searchParams;
  const db = await getDb();
  const tabs: { key: string; label: string }[] = [];
  if (can(ctx, "settings.manage")) tabs.push({ key: "general", label: "Company" }, { key: "offices", label: "Offices and timings" });
  if (can(ctx, "employees.manage")) tabs.push({ key: "lists", label: "Departments and titles" });
  if (can(ctx, "settings.manage")) tabs.push({ key: "fields", label: "Employee fields" });
  if (can(ctx, "leave.manage")) tabs.push({ key: "leave", label: "Leave types" });
  if (can(ctx, "expenses.manage")) tabs.push({ key: "expenses", label: "Expense categories" });
  if (can(ctx, "official_assets.manage")) tabs.push({ key: "assets", label: "Stamp and signature" });
  if (!tabs.length) notFound();
  const tab = tabs.find((t) => t.key === sp.tab)?.key ?? tabs[0].key;
  const s = await getAllSettings(db);
  const branches = await listBranches(db);

  return (
    <>
      <PageHeader title="Settings" description="Changes here apply to everyone and are recorded in the audit log." />
      <LinkTabs tabs={tabs} />
      {tab === "general" && (
        <CompanyPanel company={s.company} modules={s.modules} mail={s.mail} documents={s.documents} isSuperadmin={ctx.isSuperadmin} smtpReady={smtpConfigured()} />
      )}
      {tab === "offices" && (
        <BranchesPanel
          branches={branches.map((b) => ({ id: b.id, code: b.code, name: b.name, city: b.city, address: b.address, workingDays: b.workingDays, officeStart: b.officeStart, officeEnd: b.officeEnd, graceMinutes: b.graceMinutes }))}
          attendance={s.attendance}
          canAttendance={can(ctx, "attendance.edit")}
        />
      )}
      {tab === "lists" && <ListsPanel lists={await allLists(db)} />}
      {tab === "fields" && (
        <FieldsPanel
          defs={await (async () => {
            const d = await listDefinitions(db, { includeArchived: true });
            return {
              sections: d.sections.map((x) => ({ id: x.id, name: x.name, archived: x.archived })),
              fields: d.fields.map((f) => ({ id: f.id, label: f.label, type: f.type, sectionId: f.sectionId, required: f.required, defaultValue: f.defaultValue, options: f.options, helpText: f.helpText, visibility: f.visibility, employeeEditable: f.employeeEditable, archived: f.archived })),
            };
          })()}
          types={FIELD_TYPES}
          visibility={VISIBILITY.map((v) => ({ value: v.value, label: v.label }))}
        />
      )}
      {tab === "leave" && (
        <LeaveTypesPanel
          types={(await leaveTypesAll(db)).map((t) => ({
            id: t.id,
            code: t.code,
            name: t.name,
            color: t.color,
            paid: t.paid,
            annualAllocation: t.annualAllocation,
            accrual: t.accrual as "annual" | "monthly" | "none",
            carryForwardMax: t.carryForwardMax,
            allowHalfDay: t.allowHalfDay,
            attachmentAfterDays: t.attachmentAfterDays,
            unlimited: t.unlimited,
            minServiceMonths: t.minServiceMonths,
            branchIds: t.branchIds,
            resetMonth: t.resetMonth,
            archived: t.archived,
          }))}
          branches={branches.map((b) => ({ id: b.id, name: b.name }))}
          leaveSettings={s.leave}
        />
      )}
      {tab === "expenses" && <CategoriesPanel items={(await categories(db, true)).map((c) => ({ id: c.id, name: c.name, archived: c.archived }))} />}
      {tab === "assets" && (
        <AssetsPanel
          assets={(await listAssets(ctx, db)).map((r) => ({ id: r.a.id, kind: r.a.kind, version: r.a.version, label: r.a.label, status: r.a.status, createdAt: r.a.createdAt.toISOString(), uploader: r.uploader }))}
          usage={(await listAssetUsage(ctx, db, 100)).map((u) => ({
            id: u.u.id,
            kind: u.u.assetKind,
            version: u.u.assetVersion,
            documentType: u.u.documentType,
            documentRef: u.u.documentRef,
            documentRevision: u.u.documentRevision,
            userName: u.userName,
            employeeName: u.employeeName,
            createdAt: u.u.createdAt.toISOString(),
          }))}
        />
      )}
    </>
  );
}
