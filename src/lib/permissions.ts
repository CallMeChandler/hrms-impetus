/**
 * Permission catalogue. Shared by the server (enforcement) and the client (permission matrix,
 * navigation). Enforcement ALWAYS happens on the server; the client only uses this to adapt UI.
 */

export const SUPERADMIN_EMAILS = ["aakarsh0324@gmail.com", "admin@impetus-research.com"] as const;

export type ActionKey =
  | "view"
  | "create"
  | "edit"
  | "archive"
  | "approve"
  | "reject"
  | "export"
  | "generate"
  | "publish"
  | "apply"
  | "manage"
  | "sensitive"
  | "reimburse"
  | "confidential"
  | "statutory";

export const ACTION_LABELS: Record<ActionKey, string> = {
  view: "View",
  create: "Create",
  edit: "Edit",
  archive: "Delete / archive",
  approve: "Approve",
  reject: "Reject",
  export: "Export",
  generate: "Generate",
  publish: "Publish",
  apply: "Apply",
  manage: "Manage",
  sensitive: "Sensitive data",
  reimburse: "Mark paid",
  confidential: "Confidential",
  statutory: "Statutory",
};

type ModuleDef = {
  key: string;
  label: string;
  description: string;
  actions: Partial<Record<ActionKey, string>>;
  /** Actions that only a Superadmin may grant to others. */
  privileged?: ActionKey[];
  /** Whether permissions in this module can be limited to specific branches. */
  branchScoped?: boolean;
};

export const PERMISSION_MODULES: ModuleDef[] = [
  {
    key: "employees",
    label: "Employees",
    description: "Employee records, directory, imports and documents",
    actions: {
      view: "See full employee records",
      create: "Add employees and import spreadsheets",
      edit: "Edit employee information and documents",
      archive: "Deactivate employees",
      export: "Export employee records",
      sensitive: "See bank details, statutory identifiers and salary information",
      manage: "Configure custom fields, departments and designations",
    },
    branchScoped: true,
  },
  {
    key: "salary",
    label: "Salary slips",
    description: "Monthly salary slips and salary templates",
    actions: {
      view: "See salary slips of other employees",
      create: "Create drafts and import salary data",
      edit: "Edit drafts and create revisions",
      publish: "Publish salary slips to employees",
      archive: "Void salary slips",
      export: "Export salary data",
    },
    branchScoped: true,
  },
  {
    key: "documents",
    label: "Documents",
    description: "Letters, certificates and document requests",
    actions: {
      view: "See documents issued to other employees",
      generate: "Draft and generate documents",
      publish: "Issue documents to employees",
      archive: "Void issued documents",
      manage: "Edit document templates and handle requests",
    },
    branchScoped: true,
  },
  {
    key: "stamp",
    label: "Company stamp",
    description: "Apply the official company stamp on approved templates",
    actions: { apply: "Apply the company stamp to generated documents" },
    privileged: ["apply"],
  },
  {
    key: "signature",
    label: "Authorised signature",
    description: "Apply the authorised signatory's graphical signature",
    actions: { apply: "Apply the authorised signature to generated documents" },
    privileged: ["apply"],
  },
  {
    key: "official_assets",
    label: "Stamp and signature assets",
    description: "Upload, replace and revoke the official stamp and signature images",
    actions: { manage: "Manage official stamp and signature assets" },
    privileged: ["manage"],
  },
  {
    key: "holidays",
    label: "Holidays",
    description: "Branch holiday calendars",
    actions: { manage: "Add, edit, remove and import holidays" },
  },
  {
    key: "attendance",
    label: "Attendance",
    description: "Daily attendance and corrections",
    actions: {
      view: "See attendance of other employees",
      edit: "Update attendance manually",
      approve: "Approve correction requests",
      reject: "Reject correction requests",
      export: "Export attendance",
    },
    branchScoped: true,
  },
  {
    key: "leave",
    label: "Leave",
    description: "Leave applications, balances and policies",
    actions: {
      view: "See leave of other employees",
      approve: "Approve leave applications",
      reject: "Reject leave applications",
      edit: "Adjust leave balances",
      manage: "Configure leave types and policies",
      export: "Export leave records",
    },
    branchScoped: true,
  },
  {
    key: "expenses",
    label: "Expenses",
    description: "Expense claims and reimbursements",
    actions: {
      view: "See claims of other employees",
      approve: "Approve claims",
      reject: "Reject claims",
      reimburse: "Mark approved claims as reimbursed",
      manage: "Configure expense categories",
      export: "Export expense reports",
    },
    branchScoped: true,
  },
  {
    key: "grievances",
    label: "Helpdesk and grievances",
    description: "HR queries and grievances",
    actions: {
      manage: "Respond to general HR tickets",
      confidential: "Handle confidential grievances",
      statutory: "Handle statutory complaints (e.g. POSH)",
    },
    privileged: ["statutory"],
  },
  {
    key: "announcements",
    label: "Announcements",
    description: "Company announcements and the policy library",
    actions: {
      create: "Publish announcements and library documents",
      edit: "Edit announcements",
      archive: "Archive announcements",
    },
  },
  {
    key: "onboarding",
    label: "Onboarding and offboarding",
    description: "Joining and exit checklists",
    actions: { manage: "Run onboarding and offboarding checklists" },
    branchScoped: true,
  },
  {
    key: "analytics",
    label: "Analytics",
    description: "Dashboards, trends and reports",
    actions: { view: "See company-wide analytics" },
    branchScoped: true,
  },
  {
    key: "settings",
    label: "Company settings",
    description: "Company profile, branches, modules and mail",
    actions: { manage: "Change company settings" },
  },
  {
    key: "audit",
    label: "Audit log",
    description: "Security and activity history",
    actions: { view: "Read the audit log" },
  },
];

export type Permission = `${string}.${ActionKey}`;

export const ALL_PERMISSIONS: Permission[] = PERMISSION_MODULES.flatMap((m) =>
  (Object.keys(m.actions) as ActionKey[]).map((a) => `${m.key}.${a}` as Permission),
);

export const PRIVILEGED_PERMISSIONS = new Set<string>(
  PERMISSION_MODULES.flatMap((m) => (m.privileged ?? []).map((a) => `${m.key}.${a}`)),
);

export const BRANCH_SCOPED_MODULES = new Set(PERMISSION_MODULES.filter((m) => m.branchScoped).map((m) => m.key));

export function isKnownPermission(p: string): p is Permission {
  return (ALL_PERMISSIONS as string[]).includes(p);
}

export function permissionLabel(p: string): string {
  const [mod, action] = p.split(".");
  const m = PERMISSION_MODULES.find((x) => x.key === mod);
  return m ? `${m.label}: ${m.actions[action as ActionKey] ?? action}` : p;
}

/** Default permission sets for the built-in roles. Superadmin is implicit (everything). */
export const DEFAULT_ROLE_PERMISSIONS: Record<string, { name: string; description: string; permissions: Permission[] }> =
  {
    admin: {
      name: "Admin",
      description: "Runs day-to-day administration across modules",
      permissions: ALL_PERMISSIONS.filter((p) => !PRIVILEGED_PERMISSIONS.has(p)) as Permission[],
    },
    hr: {
      name: "HR",
      description: "Handles people operations, leave, attendance, payroll documents and helpdesk",
      permissions: [
        "employees.view",
        "employees.create",
        "employees.edit",
        "employees.archive",
        "employees.export",
        "employees.sensitive",
        "salary.view",
        "salary.create",
        "salary.edit",
        "salary.publish",
        "salary.export",
        "documents.view",
        "documents.generate",
        "documents.publish",
        "documents.manage",
        "holidays.manage",
        "attendance.view",
        "attendance.edit",
        "attendance.approve",
        "attendance.reject",
        "attendance.export",
        "leave.view",
        "leave.approve",
        "leave.reject",
        "leave.edit",
        "leave.export",
        "expenses.view",
        "expenses.approve",
        "expenses.reject",
        "expenses.export",
        "grievances.manage",
        "announcements.create",
        "announcements.edit",
        "announcements.archive",
        "onboarding.manage",
        "analytics.view",
      ],
    },
    employee: {
      name: "Employee",
      description: "Self-service access to their own information",
      permissions: [],
    },
  };
