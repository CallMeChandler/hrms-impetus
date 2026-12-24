import Link from "next/link";
import { notFound } from "next/navigation";
import { FilePlus2, Plus } from "lucide-react";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { can } from "@/server/auth/context";
import { REQUESTABLE_TYPES, listDocumentRequests, listDocuments, listTemplates, myDocuments } from "@/server/services/documents";
import { getSetting } from "@/server/services/settings";
import { DOCUMENT_TYPES } from "@/server/db/defaults";
import { Card, PageHeader } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { LinkTabs } from "@/components/ui/menu";
import { DocTable, MyDocuments, RequestButton, RequestQueue, TemplateList } from "./documents-client";

export const metadata = { title: "Documents" };

export default async function DocumentsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const sp = await searchParams;
  const ctx = await requireContext();
  const db = await getDb();
  if (!(await getSetting(db, "modules")).documents) notFound();

  const canView = can(ctx, "documents.view");
  const canGenerate = can(ctx, "documents.generate");
  const canManage = can(ctx, "documents.manage");
  const requestTypes = REQUESTABLE_TYPES.map((t) => ({ value: t, label: DOCUMENT_TYPES[t] }));

  const tabs: { key: string; label: string; count?: number }[] = [];
  let queue: Awaited<ReturnType<typeof listDocumentRequests>> = [];
  if (canView) tabs.push({ key: "issued", label: "Issued" });
  if (canGenerate) {
    queue = await listDocumentRequests(ctx, db, "queue");
    tabs.push({ key: "requests", label: "Requests", count: queue.filter((q) => q.r.status === "pending").length });
  }
  if (canManage) tabs.push({ key: "templates", label: "Templates" });
  if (ctx.employee) tabs.push({ key: "mine", label: tabs.length ? "My documents" : "Issued to me" });
  const tab = tabs.find((t) => t.key === sp.tab)?.key ?? tabs[0]?.key ?? "mine";
  const staff = canView || canGenerate || canManage;

  return (
    <>
      <PageHeader
        title="Documents"
        description={staff ? "Letters and certificates issued to employees, with every version kept." : "Letters and certificates HR has issued to you. Ask for a new one any time."}
        actions={
          <>
            {ctx.employee && (!staff || tab === "mine") && <RequestButton types={requestTypes} />}
            {canManage && tab === "templates" && (
              <Button variant="secondary" asChild>
                <Link href="/documents/templates/new">
                  <Plus />
                  New template
                </Link>
              </Button>
            )}
            {canGenerate && (
              <Button asChild>
                <Link href="/documents/new">
                  <FilePlus2 />
                  Issue a document
                </Link>
              </Button>
            )}
          </>
        }
      />
      {tabs.length > 1 && <LinkTabs tabs={tabs} />}
      {tab === "issued" && (
        <Card className="overflow-hidden">
          <DocTable
            rows={(await listDocuments(ctx, db)).map((r) => ({
              id: r.d.id,
              refNo: r.d.refNo,
              title: r.d.title,
              type: r.d.type,
              employeeName: r.employeeName,
              employeeCode: r.employeeCode,
              status: r.d.status,
              revision: r.d.revision,
              issueDate: r.d.issueDate,
              stamped: r.d.applyStamp,
              signed: r.d.applySignature,
            }))}
            types={Object.entries(DOCUMENT_TYPES).map(([value, label]) => ({ value, label }))}
            canGenerate={canGenerate}
          />
        </Card>
      )}
      {tab === "requests" && (
        <RequestQueue
          rows={queue.map((q) => ({
            id: q.r.id,
            employeeId: q.r.employeeId,
            employeeName: q.employeeName,
            employeeCode: q.employeeCode,
            type: q.r.type,
            typeLabel: DOCUMENT_TYPES[q.r.type] ?? q.r.type,
            purpose: q.r.purpose,
            status: q.r.status,
            createdAt: q.r.createdAt.toISOString(),
            issuedDocumentId: q.r.issuedDocumentId,
            responseNote: q.r.responseNote,
          }))}
        />
      )}
      {tab === "templates" && (
        <TemplateList
          rows={(await listTemplates(ctx, db, { includeArchived: true })).map((t) => ({
            id: t.id,
            name: t.name,
            typeLabel: DOCUMENT_TYPES[t.type] ?? t.type,
            version: t.version,
            archived: t.archived,
            allowStamp: t.allowStamp,
            allowSignature: t.allowSignature,
            updatedAt: t.updatedAt.toISOString(),
          }))}
        />
      )}
      {tab === "mine" && (
        <MyDocuments
          docs={(await myDocuments(ctx, db)).map((d) => ({ id: d.id, title: d.title, refNo: d.refNo, issueDate: d.issueDate, revision: d.revision }))}
          requests={(await listDocumentRequests(ctx, db, "mine")).map((q) => ({
            id: q.r.id,
            typeLabel: DOCUMENT_TYPES[q.r.type] ?? q.r.type,
            purpose: q.r.purpose,
            status: q.r.status,
            createdAt: q.r.createdAt.toISOString(),
            issuedDocumentId: q.r.issuedDocumentId,
            responseNote: q.r.responseNote,
          }))}
        />
      )}
    </>
  );
}
