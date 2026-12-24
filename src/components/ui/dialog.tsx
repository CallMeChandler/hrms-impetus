"use client";
import * as React from "react";
import { Dialog as D, AlertDialog as AD } from "radix-ui";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "./button";

export const Dialog = D.Root;
export const DialogTrigger = D.Trigger;
export const DialogClose = D.Close;

export function DialogContent({
  title,
  description,
  children,
  className,
  size = "md",
  footer,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
  size?: "sm" | "md" | "lg" | "xl";
  footer?: React.ReactNode;
}) {
  const widths = { sm: "max-w-[420px]", md: "max-w-[560px]", lg: "max-w-[760px]", xl: "max-w-[1040px]" };
  return (
    <D.Portal>
      <D.Overlay className="backdrop-frost fixed inset-0 z-50 data-[state=open]:animate-fade-in" />
      <D.Content
        className={cn(
          "fixed left-1/2 top-1/2 z-50 flex max-h-[calc(100dvh-32px)] w-[calc(100vw-24px)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-[18px] border border-ink-200 bg-white shadow-[var(--shadow-pop)] focus:outline-none data-[state=open]:animate-pop-in",
          widths[size],
          className,
        )}
      >
        <div className="flex items-start justify-between gap-4 border-b border-ink-100 px-6 pb-4 pt-5">
          <div className="min-w-0">
            <D.Title className="text-[17px] font-semibold text-ink-900">{title}</D.Title>
            {description ? (
              <D.Description className="mt-1 text-[13px] text-ink-500">{description}</D.Description>
            ) : (
              <D.Description className="sr-only">{typeof title === "string" ? title : "Dialog"}</D.Description>
            )}
          </div>
          <D.Close asChild>
            <Button variant="ghost" size="icon-sm" aria-label="Close" className="-mr-2 -mt-1">
              <X />
            </Button>
          </D.Close>
        </div>
        <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto px-6 py-5">{children}</div>
        {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-ink-100 px-6 py-4">{footer}</div>}
      </D.Content>
    </D.Portal>
  );
}

type ConfirmOptions = {
  title: string;
  description?: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "default" | "danger";
  /** Ask for typed confirmation, e.g. the employee's name. */
  typeToConfirm?: string;
  /** Optional reason textbox; its value is passed to the resolver. */
  reason?: { label: string; required?: boolean; placeholder?: string };
};

type ConfirmState = ConfirmOptions & { resolve: (v: { ok: boolean; reason?: string }) => void };

const ConfirmContext = React.createContext<((o: ConfirmOptions) => Promise<{ ok: boolean; reason?: string }>) | null>(null);

export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = React.useState<ConfirmState | null>(null);
  const [typed, setTyped] = React.useState("");
  const [reason, setReason] = React.useState("");
  const confirm = React.useCallback(
    (o: ConfirmOptions) =>
      new Promise<{ ok: boolean; reason?: string }>((resolve) => {
        setTyped("");
        setReason("");
        setState({ ...o, resolve });
      }),
    [],
  );
  const close = (ok: boolean) => {
    state?.resolve({ ok, reason: reason.trim() || undefined });
    setState(null);
  };
  const blocked =
    (state?.typeToConfirm && typed.trim() !== state.typeToConfirm) || (state?.reason?.required && !reason.trim());
  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <AD.Root open={!!state} onOpenChange={(o) => !o && close(false)}>
        <AD.Portal>
          <AD.Overlay className="backdrop-frost fixed inset-0 z-[60] data-[state=open]:animate-fade-in" />
          <AD.Content className="fixed left-1/2 top-1/2 z-[60] w-[calc(100vw-24px)] max-w-[440px] -translate-x-1/2 -translate-y-1/2 rounded-[18px] border border-ink-200 bg-white p-6 shadow-[var(--shadow-pop)] data-[state=open]:animate-pop-in">
            <AD.Title className="text-[17px] font-semibold text-ink-900">{state?.title}</AD.Title>
            <AD.Description asChild>
              <div className="mt-2 text-[13.5px] leading-relaxed text-ink-600">{state?.description}</div>
            </AD.Description>
            {state?.reason && (
              <div className="mt-4 flex flex-col gap-1.5">
                <label className="text-[13px] font-medium text-ink-800" htmlFor="confirm-reason">
                  {state.reason.label}
                </label>
                <textarea
                  id="confirm-reason"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder={state.reason.placeholder}
                  className="min-h-[72px] w-full rounded-[10px] border border-ink-200 px-3 py-2 text-[13.5px] focus:border-navy-500 focus:outline-none focus:ring-[3px] focus:ring-navy-500/15"
                />
              </div>
            )}
            {state?.typeToConfirm && (
              <div className="mt-4 flex flex-col gap-1.5">
                <label className="text-[13px] text-ink-700" htmlFor="confirm-typed">
                  Type <span className="font-semibold text-ink-900">{state.typeToConfirm}</span> to confirm
                </label>
                <input
                  id="confirm-typed"
                  value={typed}
                  onChange={(e) => setTyped(e.target.value)}
                  autoComplete="off"
                  className="h-9 w-full rounded-[10px] border border-ink-200 px-3 text-[13.5px] focus:border-navy-500 focus:outline-none focus:ring-[3px] focus:ring-navy-500/15"
                />
              </div>
            )}
            <div className="mt-6 flex justify-end gap-2">
              <AD.Cancel asChild>
                <Button variant="secondary">{state?.cancelLabel ?? "Cancel"}</Button>
              </AD.Cancel>
              <Button variant={state?.tone === "danger" ? "danger" : "primary"} disabled={Boolean(blocked)} onClick={() => close(true)}>
                {state?.confirmLabel ?? "Confirm"}
              </Button>
            </div>
          </AD.Content>
        </AD.Portal>
      </AD.Root>
    </ConfirmContext.Provider>
  );
}

export function useConfirm() {
  const c = React.useContext(ConfirmContext);
  if (!c) throw new Error("useConfirm must be used inside ConfirmProvider");
  return c;
}
