import { notFound } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { can } from "@/server/auth/context";
import { docEmployeeOptions, listTemplates } from "@/server/services/documents";
import { getSetting } from "@/server/services/settings";
import { DOCUMENT_TYPES } from "@/server/db/defaults";
import { PageHeader } from "@/components/ui/primitives";
import { todayIn } from "@/lib/dates";
import { NewDocument } from "./new-document";

export const metadata = { title: "Issue a document" };

export default async function NewDocumentPage({ searchParams }: { searchParams: Promise<{ employee?: string; type?: string; request?: string; template?: string }> }) {
  const sp = await searchParams;
  const ctx = await requireContext();
  const db = await getDb();
  if (!(await getSetting(db, "modules")).documents || !can(ctx, "documents.generate")) notFound();
  const [employees, templates] = await Promise.all([docEmployeeOptions(ctx, db), listTemplates(ctx, db)]);
  const tpl = templates.find((t) => t.id === sp.template) ?? templates.find((t) => t.type === sp.type);
  return (
    <>
      <PageHeader title="Issue a document" description="Pick who it's for and which letter. The employee's details are filled in for you, and you can edit the text before issuing." back={{ href: "/documents", label: "Documents" }} />
      <NewDocument
        employees={employees.map((e) => ({ id: e.id, label: `${e.fullName} (${e.employeeCode})${e.status === "exited" ? ", left" : ""}` }))}
        templates={templates.map((t) => ({ id: t.id, name: t.name, typeLabel: DOCUMENT_TYPES[t.type] ?? t.type, subject: t.subject, body: t.body }))}
        initial={{ employeeId: employees.some((e) => e.id === sp.employee) ? sp.employee! : "", templateId: tpl?.id ?? "", issueDate: todayIn(), requestId: sp.request && /^[0-9a-f-]{36}$/i.test(sp.request) ? sp.request : null }}
      />
    </>
  );
}
