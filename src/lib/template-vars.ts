/** Placeholder handling for document templates ({{employee.fullName}}, {{input.purpose}}, …). */

export const PLACEHOLDER_RE = /\{\{\s*([a-zA-Z]+)\.([a-zA-Z0-9_]+)\s*\}\}|\{\{\s*(today)\s*\}\}/g;

export const STANDARD_PLACEHOLDERS: { key: string; label: string }[] = [
  { key: "employee.fullName", label: "Full name" },
  { key: "employee.employeeCode", label: "Employee ID" },
  { key: "employee.designation", label: "Designation" },
  { key: "employee.department", label: "Department" },
  { key: "employee.branch", label: "Branch" },
  { key: "employee.joiningDate", label: "Joining date" },
  { key: "employee.lastWorkingDate", label: "Last working date" },
  { key: "employee.resignationDate", label: "Resignation date" },
  { key: "employee.reportingManager", label: "Reporting manager" },
  { key: "employee.officialEmail", label: "Official email" },
  { key: "employee.address", label: "Address" },
  { key: "company.name", label: "Company legal name" },
  { key: "company.displayName", label: "Company name" },
  { key: "company.address", label: "Company address" },
  { key: "company.cin", label: "CIN" },
  { key: "today", label: "Today's date" },
];

/** Free-text inputs ({{input.x}}) that the person generating the document must fill in. */
export function extractInputs(...texts: (string | null | undefined)[]): string[] {
  const keys = new Set<string>();
  for (const t of texts) {
    if (!t) continue;
    for (const m of t.matchAll(PLACEHOLDER_RE)) if (m[1] === "input") keys.add(m[2]);
  }
  return [...keys];
}

export function inputLabel(key: string) {
  return key.replace(/([A-Z])/g, " $1").replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()).trim();
}

export function fillTemplate(text: string, vars: Record<string, string | null | undefined>): { text: string; missing: string[] } {
  const missing: string[] = [];
  const out = text.replace(PLACEHOLDER_RE, (whole, ns, key, today) => {
    const k = today ? "today" : `${ns}.${key}`;
    const v = vars[k];
    if (v === undefined || v === null || v === "") {
      missing.push(k);
      return `[${k}]`;
    }
    return v;
  });
  return { text: out, missing: [...new Set(missing)] };
}
