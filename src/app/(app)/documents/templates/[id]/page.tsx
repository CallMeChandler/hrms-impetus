import { notFound } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { can } from "@/server/auth/context";
import { getTemplate } from "@/server/services/documents";
import { listDefinitions } from "@/server/services/custom-fields";
import { getSetting } from "@/server/services/settings";
import { DOCUMENT_TYPES } from "@/server/db/defaults";
import { PageHeader } from "@/components/ui/primitives";
import { STANDARD_PLACEHOLDERS } from "@/lib/template-vars";
import { TemplateEditor } from "./template-editor";

export const metadata = { title: "Document template" };

export default async function TemplatePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requireContext();
  const db = await getDb();
  if (!(await getSetting(db, "modules")).documents || !can(ctx, "documents.manage")) notFound();
  const isNew = id === "new";
  if (!isNew && !/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const data = isNew ? null : await getTemplate(ctx, db, id).catch(() => null);
  if (!isNew && !data) notFound();
  const defs = await listDefinitions(db);
  const placeholders = [
    ...STANDARD_PLACEHOLDERS.map((p) => ({ ...p, group: p.key.startsWith("company") ? "Company" : p.key === "today" ? "Date" : "Employee" })),
    ...defs.fields.filter((f) => f.type !== "file").map((f) => ({ key: `custom.${f.key}`, label: f.label, group: "Custom fields" })),
  ];
  const t = data?.template;
  return (
    <>
      <PageHeader title={t ? t.name : "New template"} description={t ? `${DOCUMENT_TYPES[t.type] ?? t.type}, version ${t.version}` : "Write the letter once with placeholders. They're filled in from the employee's profile each time."} back={{ href: "/documents?tab=templates", label: "Templates" }} />
      <TemplateEditor
        types={Object.entries(DOCUMENT_TYPES).map(([value, label]) => ({ value, label }))}
        placeholders={placeholders}
        initial={{
          id: t?.id ?? null,
          type: t?.type ?? "general_letter",
          name: t?.name ?? "",
          subject: t?.subject ?? "",
          body: t?.body ?? "",
          useLetterhead: t?.useLetterhead ?? true,
          allowStamp: t?.allowStamp ?? true,
          allowSignature: t?.allowSignature ?? true,
          signatoryName: t?.signatoryName ?? "",
          signatoryTitle: t?.signatoryTitle ?? "",
          archived: t?.archived ?? false,
        }}
        versions={(data?.versions ?? []).map((v) => ({ version: v.v.version, editor: v.editor, createdAt: v.v.createdAt.toISOString() }))}
        current={t?.version ?? 1}
      />
    </>
  );
}
