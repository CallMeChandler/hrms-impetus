"use client";
import * as React from "react";
import { ShieldCheck } from "lucide-react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { OtpInput, useCountdown } from "@/components/ui/otp-input";
import { requestStepUpCode, verifyStepUpCode } from "@/app/(auth)/actions";

const StepUpContext = React.createContext<() => Promise<boolean>>(async () => false);

/** Prompts for a fresh email code before sensitive actions; resolves true once verified. */
export function StepUpProvider({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = React.useState(false);
  const [code, setCode] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const [cooldown, setCooldown] = useCountdown();
  const resolver = React.useRef<((v: boolean) => void) | null>(null);

  const send = React.useCallback(async () => {
    setError(null);
    const res = await requestStepUpCode();
    if (res.ok) {
      setEmail(res.data.email);
      setCooldown(res.data.cooldownSeconds);
    } else setError(res.error);
  }, [setCooldown]);

  const start = React.useCallback(() => {
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
      setCode("");
      setError(null);
      setOpen(true);
      void send();
    });
  }, [send]);

  const finish = (ok: boolean) => {
    resolver.current?.(ok);
    resolver.current = null;
    setOpen(false);
  };

  const verify = async (value = code) => {
    if (value.length !== 6) return;
    setPending(true);
    const res = await verifyStepUpCode({ code: value });
    setPending(false);
    if (res.ok) finish(true);
    else {
      setError(res.error);
      setCode("");
    }
  };

  return (
    <StepUpContext.Provider value={start}>
      {children}
      <Dialog open={open} onOpenChange={(o) => !o && finish(false)}>
        <DialogContent
          size="sm"
          title={
            <span className="inline-flex items-center gap-2">
              <ShieldCheck className="size-5 text-navy-700" /> Confirm it&apos;s you
            </span>
          }
          description={email ? `This change needs extra confirmation. We sent a code to ${email}.` : "This change needs extra confirmation."}
          footer={
            <>
              <Button variant="ghost" disabled={cooldown > 0} onClick={() => send()}>
                {cooldown > 0 ? `Resend in ${cooldown}s` : "Resend code"}
              </Button>
              <Button loading={pending} disabled={code.length !== 6} onClick={() => verify()}>
                Confirm
              </Button>
            </>
          }
        >
          <OtpInput value={code} onChange={setCode} onComplete={verify} invalid={Boolean(error)} autoFocus />
          {error && <p className="mt-3 text-[12.5px] text-red-600">{error}</p>}
          <p className="mt-3 text-[12.5px] text-ink-500">You won&apos;t be asked again for the next 10 minutes.</p>
        </DialogContent>
      </Dialog>
    </StepUpContext.Provider>
  );
}

export function useStepUp() {
  return React.useContext(StepUpContext);
}
