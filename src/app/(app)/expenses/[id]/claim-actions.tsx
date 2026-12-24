"use client";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/primitives";
import { Field, Input, RadioCards, Textarea } from "@/components/ui/form";
import { useConfirm } from "@/components/ui/dialog";
import { useAction } from "@/components/ui/use-action";
import { formatINR } from "@/lib/money";
import * as A from "../actions";

export function ReviewPanel({ id, amount, canApprove, canReject }: { id: string; amount: string; canApprove: boolean; canReject: boolean }) {
  const [decision, setDecision] = React.useState<"approve" | "reject" | "clarify">(canApprove ? "approve" : "reject");
  const [comment, setComment] = React.useState("");
  const [approved, setApproved] = React.useState(Number(amount).toFixed(2));
  const [reason, setReason] = React.useState("");
  const review = useAction(A.reviewClaimAction);
  const adjusted = decision === "approve" && Number(approved.replace(/,/g, "")) !== Number(amount);
  const options = [
    ...(canApprove ? [{ value: "approve" as const, label: "Approve" }] : []),
    ...(canApprove ? [{ value: "clarify" as const, label: "Ask a question" }] : []),
    ...(canReject ? [{ value: "reject" as const, label: "Reject" }] : []),
  ];
  return (
    <Card className="overflow-hidden">
      <CardHeader title="Your decision" />
      <div className="flex flex-col gap-4 px-5 pb-5">
        <RadioCards name="decision" value={decision} onChange={setDecision} options={options} />
        {decision === "approve" && (
          <Field label="Amount to approve (₹)" htmlFor="rv-amt" hint={`Claimed ₹${formatINR(amount)}. Lower it for a partial approval.`} error={review.fieldErrors.approvedAmount}>
            <Input id="rv-amt" inputMode="decimal" value={approved} onChange={(e) => setApproved(e.target.value.replace(/[^\d.,]/g, ""))} className="tnum" />
          </Field>
        )}
        {adjusted && (
          <Field label="Why a different amount?" htmlFor="rv-why" error={review.fieldErrors.adjustmentReason}>
            <Input id="rv-why" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Meals are capped at ₹500 a day" />
          </Field>
        )}
        <Field label={decision === "approve" ? "Comment (optional)" : decision === "clarify" ? "What do you need to know?" : "Reason"} htmlFor="rv-c" error={review.fieldErrors.comment}>
          <Textarea id="rv-c" value={comment} onChange={(e) => setComment(e.target.value)} rows={3} />
        </Field>
        <Button
          variant={decision === "reject" ? "danger" : "primary"}
          loading={review.pending}
          onClick={() => review.run({ id, decision, comment, approvedAmount: decision === "approve" ? approved : null, adjustmentReason: adjusted ? reason : null })}
        >
          {decision === "approve" ? `Approve ₹${formatINR(approved || "0")}` : decision === "clarify" ? "Send question" : "Reject claim"}
        </Button>
      </div>
    </Card>
  );
}

export function ReimbursePanel({ id, amount, today, employeeName }: { id: string; amount: string; today: string; employeeName: string }) {
  const [date, setDate] = React.useState(today);
  const [ref, setRef] = React.useState("");
  const confirm = useConfirm();
  const pay = useAction(A.reimburseClaimAction);
  return (
    <Card className="overflow-hidden">
      <CardHeader title="Record the payment" description="Do this after the money has actually been paid." />
      <div className="flex flex-col gap-4 px-5 pb-5">
        <Field label="Paid on" htmlFor="rb-d">
          <Input id="rb-d" type="date" max={today} value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Payment reference" htmlFor="rb-r" hint="UTR, cheque number or similar" error={pay.fieldErrors.paymentReference}>
          <Input id="rb-r" value={ref} onChange={(e) => setRef(e.target.value)} />
        </Field>
        <Button
          loading={pay.pending}
          disabled={!ref.trim()}
          onClick={async () => {
            const r = await confirm({ title: `Mark ₹${formatINR(amount)} as paid to ${employeeName}?`, description: "This can't be undone. The employee is notified.", confirmLabel: "Mark as reimbursed" });
            if (r.ok) pay.run({ id, paymentDate: date, paymentReference: ref });
          }}
        >
          Mark as reimbursed
        </Button>
      </div>
    </Card>
  );
}

export function CommentBox({ id }: { id: string }) {
  const [text, setText] = React.useState("");
  const add = useAction(A.commentClaimAction, { onSuccess: () => setText("") });
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim()) add.run({ id, comment: text });
      }}
    >
      <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} placeholder="Add a comment" aria-label="Comment" className="min-h-[60px]" />
      <Button type="submit" variant="secondary" size="sm" className="self-end" loading={add.pending} disabled={!text.trim()}>
        Comment
      </Button>
    </form>
  );
}
