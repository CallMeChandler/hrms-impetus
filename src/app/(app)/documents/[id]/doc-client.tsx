"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { Ban, Download, FilePenLine, RefreshCw, Send, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, Notice } from "@/components/ui/primitives";
import { Dialog, DialogContent, useConfirm } from "@/components/ui/dialog";
import { Checkbox, Field, Input, Switch, Textarea } from "@/components/ui/form";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu";
import { useAction } from "@/components/ui/use-action";
import * as A from "../actions";

type Draft = { id: string; title: string; subject: string; body: string; issueDate: string; signatoryName: string; signatoryTitle: string };

export function DocDraftEditor({ initial, publish }: { initial: Draft; publish: React.ComponentProps<typeof DocPublishButton> | null }) {
  const router = useRouter();
  const confirm = useConfirm();
  const [d, setD] = React.useState(initial);
  const [dirty, setDirty] = React.useState(false);
  const [rev, setRev] = React.useState(0);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => {
    setD((s) => ({ ...s, [k]: v }));
    setDirty(true);
  };
  const save = useAction(A.updateDocAction, {
    onSuccess: () => {
      setDirty(false);
      setRev((r) => r + 1);
    },
  });
  const discard = useAction(A.discardDocAction, { refresh: false, onSuccess: () => router.push("/documents") });
  const unfilled = [...new Set((d.body + d.subject).match(/\[(employee|company|input|custom)\.[a-zA-Z0-9_]+\]|\[today\]/g) ?? [])];

  React.useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  return (
    <div className="grid items-start gap-5 xl:grid-cols-2">
      <div className="flex flex-col gap-4">
        {unfilled.length > 0 && (
          <Notice tone="warn" title="Some details are missing">
            Replace {unfilled.join(", ")} in the text. They weren&apos;t on the employee&apos;s profile. You can&apos;t issue the letter until they&apos;re filled in.
          </Notice>
        )}
        <Card className="flex flex-col gap-4 p-5">
          <div className="grid gap-4 sm:grid-cols-[1fr_180px]">
            <Field label="Title" htmlFor="dd-t" hint="Shown to the employee and used as the file name.">
              <Input id="dd-t" value={d.title} onChange={(e) => set("title", e.target.value)} />
            </Field>
            <Field label="Dated" htmlFor="dd-d">
              <Input id="dd-d" type="date" value={d.issueDate} onChange={(e) => set("issueDate", e.target.value)} />
            </Field>
          </div>
          <Field label="Subject line" htmlFor="dd-s">
            <Input id="dd-s" value={d.subject} onChange={(e) => set("subject", e.target.value)} placeholder="Optional" />
          </Field>
          <Field label="Letter" htmlFor="dd-b" hint="Wrap words in **double asterisks** for bold. Start a line with - for a bullet point.">
            <Textarea id="dd-b" value={d.body} onChange={(e) => set("body", e.target.value)} rows={18} className="font-[450] leading-relaxed" />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Signed by" htmlFor="dd-sn">
              <Input id="dd-sn" value={d.signatoryName} onChange={(e) => set("signatoryName", e.target.value)} />
            </Field>
            <Field label="Their title" htmlFor="dd-st">
              <Input id="dd-st" value={d.signatoryTitle} onChange={(e) => set("signatoryTitle", e.target.value)} />
            </Field>
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t border-ink-100 pt-4">
            <Button
              variant="ghost"
              className="mr-auto text-ink-500"
              onClick={async () => {
                const r = await confirm({ title: "Discard this draft?", confirmLabel: "Discard", tone: "danger" });
                if (r.ok) discard.run({ id: d.id });
              }}
            >
              Discard
            </Button>
            <Button
              variant={dirty ? "primary" : "secondary"}
              loading={save.pending}
              disabled={!dirty}
              onClick={() => save.run({ id: d.id, title: d.title, subject: d.subject, body: d.body, issueDate: d.issueDate, signatoryName: d.signatoryName, signatoryTitle: d.signatoryTitle })}
            >
              {dirty ? "Save changes" : "Saved"}
            </Button>
            {publish && <DocPublishButton {...publish} disabled={dirty || unfilled.length > 0} />}
          </div>
        </Card>
      </div>
      <Card className="overflow-hidden xl:sticky xl:top-[88px]">
        <div className="flex items-center justify-between border-b border-ink-100 px-4 py-2.5">
          <p className="text-[13px] font-medium text-ink-700">Preview{dirty ? ", save to update" : ""}</p>
          <Button variant="ghost" size="icon-sm" aria-label="Refresh preview" onClick={() => setRev((r) => r + 1)}>
            <RefreshCw />
          </Button>
        </div>
        <iframe key={rev} title="Letter preview" src={`/api/documents/${d.id}/preview?stamp=1&signature=1#toolbar=0&view=FitH`} className="h-[78vh] min-h-[520px] w-full" />
      </Card>
    </div>
  );
}

export function DocPublishButton({
  id,
  employeeName,
  canStamp,
  canSign,
  disabled,
}: {
  id: string;
  employeeName: string;
  /** Permission held AND allowed by the template AND an active asset exists. */
  canStamp: { allowed: boolean; reason: string | null };
  canSign: { allowed: boolean; reason: string | null };
  disabled?: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  const [stamp, setStamp] = React.useState(canStamp.allowed);
  const [sign, setSign] = React.useState(canSign.allowed);
  const [confirmed, setConfirmed] = React.useState(false);
  const [email, setEmail] = React.useState(true);
  const publish = useAction(A.publishDocAction, { onSuccess: () => setOpen(false) });
  const official = stamp || sign;
  return (
    <>
      <Button onClick={() => setOpen(true)} disabled={disabled}>
        <Send />
        Issue
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          title={`Issue to ${employeeName}`}
          description="They'll be notified and can download the PDF. Issued documents can't be edited, only replaced with a revision."
          footer={
            <>
              <Button variant="secondary" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button disabled={official && !confirmed} loading={publish.pending} onClick={() => publish.run({ id, applyStamp: stamp, applySignature: sign, confirmOfficial: confirmed, email })}>
                {official ? "Issue official document" : "Issue"}
              </Button>
            </>
          }
        >
          <fieldset className="flex flex-col gap-2.5">
            <legend className="mb-2 text-[13px] font-medium text-ink-800">Stamp and signature</legend>
            <Checkbox label={canStamp.allowed ? "Add the company stamp" : `Company stamp: ${canStamp.reason}`} checked={stamp} disabled={!canStamp.allowed} onChange={(e) => (setStamp(e.target.checked), setConfirmed(false))} />
            <Checkbox label={canSign.allowed ? "Add the authorised signature" : `Signature: ${canSign.reason}`} checked={sign} disabled={!canSign.allowed} onChange={(e) => (setSign(e.target.checked), setConfirmed(false))} />
          </fieldset>
          {official && (
            <div className="mt-4 rounded-[12px] border border-navy-100 bg-navy-50 p-3.5">
              <Checkbox
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
                label={
                  <span className="text-[13px] text-navy-900">
                    <ShieldCheck className="mr-1 inline size-4 align-[-3px]" aria-hidden />
                    I&apos;ve checked this letter and I&apos;m authorised to issue it as an official {stamp && sign ? "stamped and signed" : stamp ? "stamped" : "signed"} document. This is recorded with my name.
                  </span>
                }
              />
            </div>
          )}
          <div className="mt-5">
            <Switch checked={email} onCheckedChange={setEmail} label="Email the employee as well" description="A short email pointing them to the portal. The PDF stays in the portal." />
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function DocPublishedActions({ id, canRevise, canVoid, title, status }: { id: string; canRevise: boolean; canVoid: boolean; title: string; status: string }) {
  const router = useRouter();
  const confirm = useConfirm();
  const revise = useAction(A.reviseDocAction, { refresh: false, onSuccess: (d) => router.push(`/documents/${d.id}`) });
  const voidIt = useAction(A.voidDocAction);
  return (
    <div className="flex flex-wrap gap-2">
      {status !== "voided" && (
        <Button variant="secondary" asChild>
          <a href={`/api/documents/${id}/pdf?download=1`}>
            <Download />
            Download
          </a>
        </Button>
      )}
      {(canRevise || canVoid) && (
        <Menu>
          <MenuTrigger asChild>
            <Button variant="secondary">Correct</Button>
          </MenuTrigger>
          <MenuContent>
            {canRevise && (
              <MenuItem
                onSelect={async () => {
                  const r = await confirm({ title: "Correct this document?", description: "This starts a revision with the same text. The employee keeps the current version until you issue the revision.", confirmLabel: "Start revision", reason: { label: "What needs correcting?", required: true } });
                  if (r.ok && r.reason) revise.run({ id, reason: r.reason });
                }}
              >
                <FilePenLine />
                Start a revision
              </MenuItem>
            )}
            {canVoid && (
              <MenuItem
                tone="danger"
                onSelect={async () => {
                  const r = await confirm({ title: `Void ${title}?`, description: "The employee can no longer download it. It stays in the audit log.", confirmLabel: "Void", tone: "danger", reason: { label: "Reason", required: true } });
                  if (r.ok && r.reason) voidIt.run({ id, reason: r.reason });
                }}
              >
                <Ban />
                Void
              </MenuItem>
            )}
          </MenuContent>
        </Menu>
      )}
    </div>
  );
}
