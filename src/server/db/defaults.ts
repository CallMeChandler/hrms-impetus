import type { ChecklistTemplateItem, SalaryLine } from "./schema";

/** Company details as printed on the supplied salary slip. */
export const COMPANY_DEFAULTS = {
  name: "IMPETUS RESEARCH PVT LTD",
  displayName: "Impetus Research",
  address: "#340, 3rd FLOOR, BLOCK B, SECTOR 19, DWARKA, NEW DELHI - 110075",
  cin: "U74999DL2006PTC154806",
  email: "",
  phone: "",
  website: "",
};

export const DEFAULT_EXPENSE_CATEGORIES = [
  "Travel",
  "Cab and transportation",
  "Fuel",
  "Accommodation",
  "Meals",
  "Client meetings",
  "Office supplies",
  "Software subscriptions",
  "Internet and telephone",
  "Miscellaneous",
];

export const DEFAULT_EMPLOYMENT_TYPES = ["Full-time", "Part-time", "Contract", "Intern", "Consultant"];

/**
 * Leave categories requested in the specification. Annual allocations are deliberately 0:
 * the company's leave policy wasn't supplied, so HR configures the numbers in Settings › Leave.
 */
export const DEFAULT_LEAVE_TYPES = [
  { code: "CL", name: "Casual leave", color: "#2563EB", paid: true, unlimited: false, accrual: "annual" },
  { code: "SL", name: "Sick leave", color: "#0D9488", paid: true, unlimited: false, accrual: "annual" },
  { code: "EL", name: "Earned leave", color: "#002060", paid: true, unlimited: false, accrual: "monthly" },
  { code: "CO", name: "Compensatory off", color: "#B45309", paid: true, unlimited: false, accrual: "none" },
  { code: "LWP", name: "Unpaid leave", color: "#64748B", paid: false, unlimited: true, accrual: "none" },
] as const;

/**
 * Salary components exactly as they appear on the supplied reference slip (labels and order).
 * Blank amounts print as empty cells; "0" prints as "₹ -", matching the reference.
 */
export const REFERENCE_SLIP_EARNINGS: SalaryLine[] = [
  { label: "BASIC SALARY", amount: "0" },
  { label: "HRA", amount: "0" },
  { label: "PHONE AND INTERNET ALLOWANCE", amount: "0" },
  { label: "EDUCATION  ALLOWANCE", amount: "0" },
  { label: "SPECIAL ALLOWANCE", amount: "0" },
  { label: "", amount: "" },
  { label: "ARREARS", amount: "0" },
];

export const REFERENCE_SLIP_DEDUCTIONS: SalaryLine[] = [
  { label: "PROVIDENT FUND EMPLOYER", amount: "0", informational: true },
  { label: "PROVIDENT FUND EMPLOYER", amount: "0" },
  { label: "LOAN", amount: "0" },
  { label: "TDS", amount: "" },
  { label: "Others Specify Below:", amount: "" },
];

export const DOCUMENT_TYPES: Record<string, string> = {
  offer_letter: "Offer letter",
  appointment_letter: "Appointment letter",
  experience_letter: "Experience letter",
  relieving_letter: "Relieving letter",
  internship_certificate: "Internship certificate",
  employment_verification: "Employment verification letter",
  salary_revision: "Salary revision letter",
  promotion_letter: "Promotion letter",
  general_letter: "General company letter",
};

/**
 * Starter letter templates. These are editable drafts for HR, not legal advice; HR should review
 * them before first use. Placeholders: {{employee.*}}, {{company.*}}, {{today}}, {{input.*}}.
 */
export const DEFAULT_DOCUMENT_TEMPLATES: { type: string; name: string; subject: string; body: string }[] = [
  {
    type: "offer_letter",
    name: "Offer letter",
    subject: "Offer of employment",
    body: `Dear {{employee.fullName}},

We are pleased to offer you the position of **{{employee.designation}}** in the {{employee.department}} team at {{company.displayName}}, based at our {{employee.branch}} office.

Your expected date of joining is {{employee.joiningDate}}. Your annual cost to company will be **INR {{input.annualCtc}}**, the break-up of which will be shared with your appointment letter.

This offer is subject to satisfactory verification of your documents and references. Please confirm your acceptance by {{input.acceptBy}}.

We look forward to welcoming you to the team.`,
  },
  {
    type: "appointment_letter",
    name: "Appointment letter",
    subject: "Letter of appointment",
    body: `Dear {{employee.fullName}},

Further to your acceptance of our offer, we are pleased to appoint you as **{{employee.designation}}** with effect from {{employee.joiningDate}}, at our {{employee.branch}} office. Your employee ID is {{employee.employeeCode}}.

You will report to {{employee.reportingManager}}. Your employment will be governed by the company's policies as amended from time to time.

Please sign and return a copy of this letter as a token of your acceptance.`,
  },
  {
    type: "experience_letter",
    name: "Experience letter",
    subject: "Experience certificate",
    body: `**TO WHOMSOEVER IT MAY CONCERN**

This is to certify that {{employee.fullName}} (Employee ID {{employee.employeeCode}}) was employed with {{company.displayName}} from {{employee.joiningDate}} to {{employee.lastWorkingDate}}. At the time of leaving, they held the position of {{employee.designation}} in the {{employee.department}} team.

We wish them every success in their future endeavours.`,
  },
  {
    type: "relieving_letter",
    name: "Relieving letter",
    subject: "Relieving letter",
    body: `Dear {{employee.fullName}},

This is to confirm that your resignation has been accepted and you are relieved from your duties as {{employee.designation}} with effect from the close of business on {{employee.lastWorkingDate}}.

We confirm that you have completed the exit formalities. We thank you for your contribution and wish you the very best.`,
  },
  {
    type: "internship_certificate",
    name: "Internship certificate",
    subject: "Internship certificate",
    body: `**TO WHOMSOEVER IT MAY CONCERN**

This is to certify that {{employee.fullName}} completed an internship with {{company.displayName}} in the {{employee.department}} team from {{employee.joiningDate}} to {{employee.lastWorkingDate}}.

During the internship they worked on {{input.projectSummary}}.

We wish them success in their future endeavours.`,
  },
  {
    type: "employment_verification",
    name: "Employment verification letter",
    subject: "Employment verification",
    body: `**TO WHOMSOEVER IT MAY CONCERN**

This is to confirm that {{employee.fullName}} (Employee ID {{employee.employeeCode}}) has been employed with {{company.displayName}} since {{employee.joiningDate}} and currently holds the position of {{employee.designation}}.

This letter is issued at the employee's request for the purpose of {{input.purpose}}.`,
  },
  {
    type: "salary_revision",
    name: "Salary revision letter",
    subject: "Revision of compensation",
    body: `Dear {{employee.fullName}},

In recognition of your contribution, we are pleased to inform you that your annual cost to company has been revised to **INR {{input.revisedCtc}}** with effect from {{input.effectiveDate}}.

All other terms and conditions of your employment remain unchanged.`,
  },
  {
    type: "promotion_letter",
    name: "Promotion letter",
    subject: "Promotion",
    body: `Dear {{employee.fullName}},

We are pleased to inform you that you have been promoted to the position of **{{input.newDesignation}}** with effect from {{input.effectiveDate}}.

We appreciate your dedication and look forward to your continued contribution.`,
  },
  {
    type: "general_letter",
    name: "General letter",
    subject: "{{input.subject}}",
    body: `Dear {{employee.fullName}},

{{input.body}}`,
  },
];

export const DEFAULT_ONBOARDING_ITEMS: ChecklistTemplateItem[] = [
  { title: "Create portal account and assign role", description: "Done automatically when the employee is added." },
  { title: "Collect identity and address proof" },
  { title: "Collect educational and previous employment documents" },
  { title: "Collect bank details and PAN" },
  { title: "Issue appointment letter" },
  { title: "Share company policies and holiday calendar" },
  { title: "Set up email and system access" },
  { title: "Introduce to reporting manager and team" },
];

export const DEFAULT_OFFBOARDING_ITEMS: ChecklistTemplateItem[] = [
  { title: "Record resignation and last working date" },
  { title: "Handover of responsibilities" },
  { title: "Return of company assets (laptop, ID card, access card)" },
  { title: "Settle pending expense claims" },
  { title: "Full and final settlement" },
  { title: "Issue relieving and experience letters" },
  { title: "Revoke email and system access" },
  { title: "Deactivate portal account" },
];

export const TICKET_CATEGORIES: Record<string, { label: string; confidentiality: "general" | "confidential" | "statutory" }> = {
  general: { label: "General HR query", confidentiality: "general" },
  salary: { label: "Salary query", confidentiality: "general" },
  attendance: { label: "Attendance issue", confidentiality: "general" },
  leave: { label: "Leave issue", confidentiality: "general" },
  it_admin: { label: "IT or admin request", confidentiality: "general" },
  workplace: { label: "Workplace concern", confidentiality: "confidential" },
  grievance: { label: "Confidential grievance", confidentiality: "confidential" },
  posh: { label: "Sexual harassment complaint (POSH)", confidentiality: "statutory" },
};

export const ANNOUNCEMENT_CATEGORIES: Record<string, string> = {
  announcement: "Company announcement",
  hr_notice: "HR notice",
  policy_update: "Policy update",
  office_closure: "Office closure",
  event: "Company event",
  holiday_update: "Holiday update",
  general: "General information",
};

export const DEFAULT_MODULES = {
  attendance: true,
  leave: true,
  expenses: true,
  helpdesk: true,
  announcements: true,
  documents: true,
  salary: true,
  onboarding: true,
};

export type ModuleKey = keyof typeof DEFAULT_MODULES;
