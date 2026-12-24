"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2, ScanText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, Notice } from "@/components/ui/primitives";
import { useConfirm } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { FileUpload, type Uploaded } from "@/components/ui/file-upload";
import { useAction } from "@/components/ui/use-action";
import { cn } from "@/lib/utils";
import * as A from "./actions";

export type ClaimValues = {
  title: string;
  categoryId: string;
  amount: string;
  transactionDate: string;
  merchant: string;
  purpose: string;
  projectRef: string;
  invoiceNumber: string;
  taxAmount: string;
  gstin: string;
};

type OcrKeys = "merchant" | "transactionDate" | "invoiceNumber" | "amount" | "taxAmount" | "gstin";

export function ClaimForm({
  id,
  initial,
  files: initialFiles,
  categories,
  today,
  status,
  clarification,
}: {
  id: string | null;
  initial: ClaimValues;
  files: Uploaded[];
  categories: { id: string; name: string }[];
  today: string;
  status: "draft" | "clarification" | null;
  clarification: string | null;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const [v, setV] = React.useState(initial);
  const [files, setFiles] = React.useState<Uploaded[]>(initialFiles);
  const vRef = React.useRef(v);
  React.useEffect(() => {
    vRef.current = v;
  }, [v]);
  const [fromReceipt, setFromReceipt] = React.useState<Set<OcrKeys>>(new Set());
  const [reading, setReading] = React.useState(false);
  const [ocrNote, setOcrNote] = React.useState<{ tone: "ok" | "warn"; text: string } | null>(null);
  const save = useAction(A.saveClaimAction, { refresh: false, onSuccess: (d) => router.push(`/expenses/${d.id}`) });
  const del = useAction(A.deleteClaimAction, { refresh: false, onSuccess: () => router.push("/expenses") });
  const read = useAction(A.readReceiptAction, { refresh: false });
  const set = (k: keyof ClaimValues, val: string) => {
    setV((s) => ({ ...s, [k]: val }));
    setFromReceipt((s) => {
      if (!s.has(k as OcrKeys)) return s;
      const n = new Set(s);
      n.delete(k as OcrKeys);
      return n;
    });
  };

  const ocrTried = React.useRef(initialFiles.length > 0);
  const onUploaded = async (f: Uploaded) => {
    // Only read the first receipt, and only fill fields that are still empty.
    if (ocrTried.current || !/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(f.mimeType)) return;
    ocrTried.current = true;
    setReading(true);
    setOcrNote(null);
    const res = await read.run({ fileId: f.id });
    setReading(false);
    if (!res.ok) return;
    const r = res.data;
    if (!r.ok) {
      setOcrNote({ tone: "warn", text: r.reason });
      return;
    }
    const found: Partial<Record<OcrKeys, string>> = {
      merchant: r.fields.merchant ?? undefined,
      transactionDate: r.fields.transactionDate && r.fields.transactionDate <= today ? r.fields.transactionDate : undefined,
      invoiceNumber: r.fields.invoiceNumber ?? undefined,
      amount: r.fields.totalAmount ?? undefined,
      taxAmount: r.fields.taxAmount ?? undefined,
      gstin: r.fields.gstin ?? undefined,
    };
    const filled = new Set<OcrKeys>();
    const cur = vRef.current;
    const next = { ...cur };
    for (const [k, val] of Object.entries(found) as [OcrKeys, string | undefined][]) {
      if (val && !cur[k].trim()) {
        next[k] = val;
        filled.add(k);
      }
    }
    if (!cur.title.trim() && found.merchant) next.title = found.merchant;
    setV(next);
    setFromReceipt(filled);
    setOcrNote(
      filled.size
        ? { tone: "ok", text: `Filled ${filled.size} ${filled.size === 1 ? "field" : "fields"} from the receipt. Check each one before submitting: automatic reading can make mistakes.` }
        : { tone: "warn", text: "Nothing could be read with confidence from the receipt. Enter the details yourself." },
    );
  };

  const payload = (submit: boolean) => ({
    id,
    submit,
    claim: { ...v, attachmentFileIds: files.map((f) => f.id) },
  });
  const mark = (k: OcrKeys) => (fromReceipt.has(k) ? "From the receipt, please check" : undefined);
  const ocrCls = (k: OcrKeys) => cn(fromReceipt.has(k) && "border-navy-300 bg-navy-50/50");

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
      <Card className="flex flex-col gap-5 p-5">
        {status === "clarification" && clarification && (
          <Notice tone="warn" title="The reviewer asked for more detail">
            {clarification}
          </Notice>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="What was it for?" htmlFor="ex-title" className="sm:col-span-2" error={save.fieldErrors["claim.title"]}>
            <Input id="ex-title" value={v.title} onChange={(e) => set("title", e.target.value)} placeholder="Cab to client office" />
          </Field>
          <Field label="Category" htmlFor="ex-cat" error={save.fieldErrors["claim.categoryId"] ?? save.fieldErrors.categoryId}>
            <Select id="ex-cat" value={v.categoryId} onChange={(e) => set("categoryId", e.target.value)}>
              <option value="">Choose a category</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Date of expense" htmlFor="ex-date" hint={mark("transactionDate")} error={save.fieldErrors.transactionDate}>
            <Input id="ex-date" type="date" max={today} value={v.transactionDate} onChange={(e) => set("transactionDate", e.target.value)} className={ocrCls("transactionDate")} />
          </Field>
          <Field label="Amount (₹)" htmlFor="ex-amt" hint={mark("amount")} error={save.fieldErrors.amount ?? save.fieldErrors["claim.amount"]}>
            <Input id="ex-amt" inputMode="decimal" value={v.amount} onChange={(e) => set("amount", e.target.value.replace(/[^\d.,]/g, ""))} placeholder="0.00" className={cn("tnum", ocrCls("amount"))} />
          </Field>
          <Field label="Merchant" htmlFor="ex-mer" hint={mark("merchant")}>
            <Input id="ex-mer" value={v.merchant} onChange={(e) => set("merchant", e.target.value)} className={ocrCls("merchant")} />
          </Field>
          <Field label="Business purpose" htmlFor="ex-pur" className="sm:col-span-2">
            <Textarea id="ex-pur" value={v.purpose} onChange={(e) => set("purpose", e.target.value)} rows={2} className="min-h-[60px]" placeholder="Meeting with the client's research team" />
          </Field>
          <Field label="Project or client" htmlFor="ex-proj">
            <Input id="ex-proj" value={v.projectRef} onChange={(e) => set("projectRef", e.target.value)} placeholder="Optional" />
          </Field>
          <Field label="Invoice number" htmlFor="ex-inv" hint={mark("invoiceNumber")}>
            <Input id="ex-inv" value={v.invoiceNumber} onChange={(e) => set("invoiceNumber", e.target.value)} className={ocrCls("invoiceNumber")} placeholder="Optional" />
          </Field>
          <Field label="GST amount (₹)" htmlFor="ex-tax" hint={mark("taxAmount")} error={save.fieldErrors.taxAmount}>
            <Input id="ex-tax" inputMode="decimal" value={v.taxAmount} onChange={(e) => set("taxAmount", e.target.value.replace(/[^\d.,]/g, ""))} className={cn("tnum", ocrCls("taxAmount"))} placeholder="Optional" />
          </Field>
          <Field label="Merchant GSTIN" htmlFor="ex-gst" hint={mark("gstin")} error={save.fieldErrors.gstin}>
            <Input id="ex-gst" value={v.gstin} onChange={(e) => set("gstin", e.target.value.toUpperCase())} maxLength={15} className={cn("uppercase", ocrCls("gstin"))} placeholder="Optional" />
          </Field>
        </div>
      </Card>

      <div className="flex flex-col gap-4 lg:sticky lg:top-[88px]">
        <Card className="p-5">
          <p className="mb-1 text-[13.5px] font-semibold text-ink-900">Bills and receipts</p>
          <p className="mb-3 text-[12.5px] text-ink-500">Add a photo or PDF of the bill. The first one is read on this server to fill in the form, and the image never leaves it.</p>
          <FileUpload category="receipt" value={files} onChange={setFiles} multiple max={10} camera onUploaded={onUploaded} accept="image/jpeg,image/png,image/webp,application/pdf" />
          {save.fieldErrors.attachments && <p className="mt-2 text-[12.5px] text-red-600">{save.fieldErrors.attachments}</p>}
          {reading && (
            <p className="mt-3 flex items-center gap-2 text-[13px] text-ink-600">
              <Loader2 className="size-4 animate-spin" aria-hidden />
              Reading the receipt. This can take up to half a minute.
            </p>
          )}
          {ocrNote && !reading && (
            <div className="mt-3">
              <Notice tone={ocrNote.tone === "ok" ? "navy" : "warn"}>
                <span className="inline-flex gap-2">
                  <ScanText className="mt-0.5 size-4 shrink-0" aria-hidden />
                  {ocrNote.text}
                </span>
              </Notice>
            </div>
          )}
        </Card>
        <Card className="flex flex-col gap-2 p-5">
          <Button loading={save.pending} onClick={() => save.run(payload(true))}>
            {status === "clarification" ? "Resubmit" : "Submit for approval"}
          </Button>
          {status !== "clarification" && (
            <Button variant="secondary" loading={save.pending} onClick={() => save.run(payload(false))}>
              Save as draft
            </Button>
          )}
          {id && status === "draft" && (
            <Button
              variant="ghost"
              className="text-ink-500"
              onClick={async () => {
                const r = await confirm({ title: "Delete this draft?", confirmLabel: "Delete", tone: "danger" });
                if (r.ok) del.run({ id });
              }}
            >
              Delete draft
            </Button>
          )}
        </Card>
      </div>
    </div>
  );
}
