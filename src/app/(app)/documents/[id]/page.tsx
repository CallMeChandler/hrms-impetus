import Link from "next/link";
import { notFound } from "next/navigation";
import { FileText } from "lucide-react";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { can } from "@/server/auth/context";
import { getDocument } from "@/server/services/documents";
import { activeAssetAvailability } from "@/server/services/official-assets";
import { getSetting } from "@/server/services/settings";
import { Badge, Card, CardHeader, PageHeader, StatusBadge } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { formatDate, formatDateTime } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { DocDraftEditor, DocPublishedActions } from "./doc-client";

export const metadata = { title: "Document" };

export default async function DocumentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const ctx = await requireContext();
  const db = await getDb();
  if (!(await getSetting(db, "modules")).documents) notFound();
  const data = await getDocument(ctx, db, id).catch(() => null);
  if (!data) notFound();
  const { doc, employee, history } = data;
  const header = (
    <span className="flex flex-wrap items-center gap-2">
      <StatusBadge status={doc.status} label={doc.status === "published" ? "Issued" : undefined} />
      {doc.revision > 1 && <Badge tone="outline">Revision {doc.revision}</Badge>}
      <span className="tnum">{doc.refNo}</span>
    </span>
  );

  if (doc.status === "draft" && data.can.edit) {
    const avail = await activeAssetAvailability(db);
    const mark = (perm: boolean, templateAllows: boolean, available: boolean) =>
      !templateAllows ? { allowed: false, reason: "not allowed for this template" } : !perm ? { allowed: false, reason: "you don't have permission" } : !available ? { allowed: false, reason: "none active" } : { allowed: true, reason: null };
    return (
      <>
        <PageHeader title={`${doc.title} for ${employee.fullName}`} description={header} back={{ href: "/documents", label: "Documents" }} />
        <DocDraftEditor
          initial={{ id: doc.id, title: doc.title, subject: doc.subject ?? "", body: doc.body, issueDate: doc.issueDate, signatoryName: doc.signatoryName ?? "", signatoryTitle: doc.signatoryTitle ?? "" }}
          publish={
            data.can.publish
              ? {
                  id: doc.id,
                  employeeName: employee.fullName,
                  canStamp: mark(can(ctx, "stamp.apply"), data.template?.allowStamp ?? false, avail.stamp),
                  canSign: mark(can(ctx, "signature.apply"), data.template?.allowSignature ?? false, avail.signature),
                }
              : null
          }
        />
      </>
    );
  }

  const staff = can(ctx, "documents.view", employee.branchId);
  return (
    <>
      <PageHeader
        title={staff ? `${doc.title} for ${employee.fullName}` : doc.title}
        description={header}
        back={{ href: "/documents", label: "Documents" }}
        actions={<DocPublishedActions id={doc.id} status={doc.status} title={doc.title} canRevise={data.can.revise} canVoid={data.can.void} />}
      />
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Card className="overflow-hidden">
          {doc.status === "draft" ? (
            <iframe title="Draft preview" src={`/api/documents/${doc.id}/preview#view=FitH`} className="h-[78vh] min-h-[520px] w-full" />
          ) : doc.status === "voided" ? (
            <p className="px-6 py-16 text-center text-[13.5px] text-ink-500">This document was voided{doc.voidReason ? `: ${doc.voidReason}` : "."}</p>
          ) : (
            <>
              <div className="flex flex-col items-center gap-3 px-6 py-10 text-center sm:hidden">
                <FileText className="size-8 text-navy-700" aria-hidden />
                <Button asChild>
                  <a href={`/api/documents/${doc.id}/pdf`} target="_blank" rel="noopener">
                    Open the PDF
                  </a>
                </Button>
              </div>
              <iframe title={doc.title} src={`/api/documents/${doc.id}/pdf#view=FitH`} className="hidden h-[78vh] min-h-[520px] w-full sm:block" />
            </>
          )}
        </Card>
        <aside className="flex flex-col gap-4">
          <Card className="p-5">
            <dl className="flex flex-col gap-2.5 text-[13px]">
              <div className="flex justify-between gap-4">
                <dt className="text-ink-500">Dated</dt>
                <dd>{formatDate(doc.issueDate, "long")}</dd>
              </div>
              {doc.publishedAt && (
                <div className="flex justify-between gap-4">
                  <dt className="text-ink-500">Issued</dt>
                  <dd className="text-right">{formatDateTime(doc.publishedAt)}</dd>
                </div>
              )}
              {staff && data.publishedByName && (
                <div className="flex justify-between gap-4">
                  <dt className="text-ink-500">Issued by</dt>
                  <dd>{data.publishedByName}</dd>
                </div>
              )}
              {staff && (
                <div className="flex justify-between gap-4">
                  <dt className="text-ink-500">Official marks</dt>
                  <dd>{[doc.applyStamp && "Stamp", doc.applySignature && "Signature"].filter(Boolean).join(", ") || "None"}</dd>
                </div>
              )}
            </dl>
            {(doc.applyStamp || doc.applySignature) && (
              <p className="mt-4 text-[12px] leading-relaxed text-ink-500">The stamp and signature are images placed on the PDF. They are not a cryptographic digital signature.</p>
            )}
          </Card>
          {history.length > 1 && (
            <Card className="overflow-hidden">
              <CardHeader title="Versions" />
              <ul className="border-t border-ink-100">
                {history.map((v) => (
                  <li key={v.id}>
                    <Link href={`/documents/${v.id}`} className={cn("flex items-center justify-between gap-3 px-5 py-2.5 text-[13px] hover:bg-ink-50", v.id === doc.id && "bg-navy-50/60")}>
                      Revision {v.revision}
                      <StatusBadge status={v.status} label={v.status === "published" ? "Issued" : undefined} />
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </aside>
      </div>
    </>
  );
}
