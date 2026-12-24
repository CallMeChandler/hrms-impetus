"use client";
import * as React from "react";
import { Paperclip } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Avatar, Card } from "@/components/ui/primitives";
import { Field, Select, Switch, Textarea } from "@/components/ui/form";
import { FileUpload, type Uploaded } from "@/components/ui/file-upload";
import { useAction } from "@/components/ui/use-action";
import { useConfirm } from "@/components/ui/dialog";
import { formatDateTime } from "@/lib/dates";
import { cn } from "@/lib/utils";
import * as A from "../actions";

type Msg = { id: string; author: string; mine: boolean; body: string; internal: boolean; at: string; attachments: { id: string; name: string; size: number }[] };

export function Conversation({ ticketId, handler, closed, opening, messages }: { ticketId: string; handler: boolean; closed: boolean; opening: { author: string; body: string; at: string }; messages: Msg[] }) {
  const [body, setBody] = React.useState("");
  const [internal, setInternal] = React.useState(false);
  const [files, setFiles] = React.useState<Uploaded[]>([]);
  const reply = useAction(A.replyTicketAction, {
    onSuccess: () => {
      setBody("");
      setFiles([]);
      setInternal(false);
    },
  });
  return (
    <Card className="overflow-hidden">
      <ol className="flex flex-col">
        <Message author={opening.author} at={opening.at} body={opening.body} first />
        {messages.map((m) => (
          <Message key={m.id} author={m.author} at={m.at} body={m.body} internal={m.internal} attachments={m.attachments} />
        ))}
      </ol>
      {closed ? (
        <p className="border-t border-ink-100 px-5 py-4 text-[13px] text-ink-500">This request is closed. Raise a new one if you need more help.</p>
      ) : (
        <form
          className={cn("flex flex-col gap-3 border-t px-5 py-4", internal ? "border-warn-600/30 bg-warn-50/60" : "border-ink-100")}
          onSubmit={(e) => {
            e.preventDefault();
            reply.run({ id: ticketId, body, internal, attachmentFileIds: files.map((f) => f.id) });
          }}
        >
          <Field label={internal ? "Internal note" : handler ? "Reply to the employee" : "Add a reply"} htmlFor="rb" hint={internal ? "Only people handling this request can see notes." : undefined} error={reply.fieldErrors.body}>
            <Textarea id="rb" rows={3} value={body} onChange={(e) => setBody(e.target.value)} />
          </Field>
          <FileUpload category="attachment" value={files} onChange={setFiles} multiple max={5} />
          <div className="flex flex-wrap items-center justify-between gap-3">
            {handler ? <Switch checked={internal} onCheckedChange={setInternal} label="Internal note" /> : <span />}
            <Button type="submit" loading={reply.pending} disabled={!body.trim()}>
              {internal ? "Add note" : "Send reply"}
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}

function Message({ author, at, body, internal, attachments, first }: { author: string; at: string; body: string; internal?: boolean; attachments?: Msg["attachments"]; first?: boolean }) {
  return (
    <li className={cn("flex gap-3 px-5 py-4", !first && "border-t border-ink-100", internal && "bg-warn-50/60")}>
      <Avatar name={author} size={32} />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-baseline gap-x-2 text-[13px]">
          <span className="font-semibold text-ink-900">{author}</span>
          <span className="text-ink-500">{formatDateTime(at)}</span>
          {internal && <span className="text-[12px] font-medium text-warn-700">Internal note</span>}
        </p>
        <p className="mt-1 whitespace-pre-line break-words text-[14px] leading-relaxed text-ink-800">{body}</p>
        {!!attachments?.length && (
          <ul className="mt-2 flex flex-wrap gap-2">
            {attachments.map((f) => (
              <li key={f.id}>
                <a href={`/api/files/${f.id}?download=1`} className="inline-flex items-center gap-1.5 rounded-[8px] border border-ink-200 px-2.5 py-1 text-[12.5px] text-ink-700 hover:border-ink-300 hover:bg-ink-50">
                  <Paperclip className="size-3.5" />
                  {f.name}
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>
    </li>
  );
}

export function HandlerControls({ id, status, priority, assigneeId, handlers, designated }: { id: string; status: string; priority: string; assigneeId: string | null; handlers: { id: string; name: string }[]; designated: boolean }) {
  const update = useAction(A.updateTicketAction);
  return (
    <Card className="flex flex-col gap-4 p-5">
      <Field label="Status" htmlFor="hs">
        <Select id="hs" value={status} disabled={update.pending} onChange={(e) => update.run({ id, status: e.target.value as never })}>
          <option value="open">Open</option>
          <option value="in_progress">In progress</option>
          <option value="awaiting_response">Awaiting employee</option>
          <option value="resolved">Resolved</option>
          <option value="closed">Closed</option>
        </Select>
      </Field>
      <Field label="Priority" htmlFor="hp">
        <Select id="hp" value={priority} disabled={update.pending} onChange={(e) => update.run({ id, priority: e.target.value as never })}>
          <option value="low">Low</option>
          <option value="normal">Normal</option>
          <option value="high">High</option>
          <option value="urgent">Urgent</option>
        </Select>
      </Field>
      {!designated && (
        <Field label="Handled by" htmlFor="ha">
          <Select id="ha" value={assigneeId ?? ""} disabled={update.pending} onChange={(e) => update.run({ id, assigneeUserId: e.target.value || null })}>
            <option value="">Not assigned</option>
            {handlers.map((h) => (
              <option key={h.id} value={h.id}>
                {h.name}
              </option>
            ))}
          </Select>
        </Field>
      )}
    </Card>
  );
}

export function RaiserControls({ id, status }: { id: string; status: string }) {
  const confirm = useConfirm();
  const update = useAction(A.updateTicketAction);
  if (status === "closed") return null;
  return (
    <Card className="flex flex-col gap-2 p-5">
      {status === "resolved" ? (
        <>
          <p className="text-[13px] text-ink-600">HR marked this as resolved. If it isn&apos;t, reopen it.</p>
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" loading={update.pending} onClick={() => update.run({ id, status: "open" })}>
              Reopen
            </Button>
            <Button size="sm" onClick={() => update.run({ id, status: "closed" })}>
              Close
            </Button>
          </div>
        </>
      ) : (
        <Button
          variant="secondary"
          onClick={async () => {
            const c = await confirm({ title: "Close this request?", description: "Close it if you no longer need help. You can raise a new one any time.", confirmLabel: "Close request" });
            if (c.ok) update.run({ id, status: "closed" });
          }}
        >
          Close request
        </Button>
      )}
    </Card>
  );
}
