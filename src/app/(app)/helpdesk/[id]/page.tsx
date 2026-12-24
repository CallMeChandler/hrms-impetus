import { notFound } from "next/navigation";
import { Lock } from "lucide-react";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { getTicket, handlersFor } from "@/server/services/helpdesk";
import { TICKET_CATEGORIES } from "@/server/db/defaults";
import { Badge, Card, DefinitionList, PageHeader, StatusBadge } from "@/components/ui/primitives";
import { formatDateTime } from "@/lib/dates";
import { HANDLER_STATUS_LABELS, PRIORITY_LABELS, STATUS_LABELS } from "@/lib/helpdesk-labels";
import { Conversation, HandlerControls, RaiserControls } from "./ticket-client";

export const metadata = { title: "Request" };

export default async function TicketPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const ctx = await requireContext();
  const db = await getDb();
  const data = await getTicket(ctx, db, id);
  if (!data) notFound();
  const { ticket: t, access } = data;
  const handler = access === "handler";
  const secret = t.confidentiality !== "general";
  const handlers = handler ? await handlersFor(db, t) : [];
  const statusLabel = (handler ? HANDLER_STATUS_LABELS : STATUS_LABELS)[t.status];

  return (
    <>
      <PageHeader
        back={{ href: handler ? (secret ? "/helpdesk?tab=confidential" : "/helpdesk?tab=queue") : "/helpdesk", label: "Helpdesk" }}
        title={t.subject}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <span className="tnum">{t.refNo}</span>
            <StatusBadge status={t.status} label={statusLabel} />
            {secret && (
              <Badge tone="red">
                <Lock className="size-3" />
                {t.confidentiality === "statutory" ? "Statutory, restricted" : "Confidential"}
              </Badge>
            )}
          </span>
        }
      />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        <Conversation
          ticketId={t.id}
          handler={handler}
          closed={t.status === "closed"}
          opening={{ author: data.raiserName, body: t.description, at: t.createdAt.toISOString() }}
          messages={data.messages.map((m) => ({ id: m.id, author: m.author ?? "Former user", mine: m.mine, body: m.body, internal: m.internal, at: m.createdAt.toISOString(), attachments: m.attachments }))}
        />
        <div className="flex flex-col gap-4 lg:sticky lg:top-20 lg:self-start">
          <Card className="p-5">
            <DefinitionList
              items={[
                { label: "Category", value: TICKET_CATEGORIES[t.category]?.label ?? t.category },
                { label: "Priority", value: PRIORITY_LABELS[t.priority] },
                { label: "Raised by", value: data.raiserName },
                { label: "Raised on", value: formatDateTime(t.createdAt) },
                ...(data.reviewerName ? [{ label: "Sent only to", value: data.reviewerName }] : []),
                ...(!data.reviewerName ? [{ label: "Handled by", value: data.assigneeName ?? "Not assigned yet" }] : []),
              ]}
            />
          </Card>
          {handler ? (
            <HandlerControls id={t.id} status={t.status} priority={t.priority} assigneeId={t.assigneeUserId} handlers={handlers} designated={!!t.designatedReviewerId} />
          ) : (
            <RaiserControls id={t.id} status={t.status} />
          )}
        </div>
      </div>
    </>
  );
}
