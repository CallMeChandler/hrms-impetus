"use client";
import * as React from "react";
import { ArrowLeft, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";
import { OtpInput, useCountdown } from "@/components/ui/otp-input";
import { requestLoginCode, verifyLoginCode } from "../actions";
import { checkAllowedEmail } from "@/lib/email-policy";

export function LoginForm() {
  const [step, setStep] = React.useState<"email" | "code">("email");
  const [email, setEmail] = React.useState("");
  const [code, setCode] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const [cooldown, setCooldown] = useCountdown();
  // Blocks a second submit while one is in flight: typing the last digit submits on its own,
  // and a click on "Sign in" at the same moment must not send the code twice.
  const verifying = React.useRef(false);

  const send = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setError(null);
    const check = checkAllowedEmail(email);
    if (!check.ok) return setError(check.reason);
    setPending(true);
    try {
      const res = await requestLoginCode({ email: check.email });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setEmail(check.email);
      setCode("");
      setCooldown(res.data.cooldownSeconds);
      setStep("code");
    } catch {
      setError("The server couldn't be reached. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  };

  const verify = async (value = code) => {
    if (value.length !== 6 || verifying.current) return;
    verifying.current = true;
    setError(null);
    setPending(true);
    try {
      const res = await verifyLoginCode({ email, code: value });
      if (!res.ok) {
        setError(res.error);
        setCode("");
        verifying.current = false;
        setPending(false);
        return;
      }
      // A full page load picks up the new session cookie everywhere. The button keeps
      // its spinner until the portal opens.
      window.location.replace(res.data.redirectTo);
    } catch {
      setError("The server couldn't be reached. Check your connection and try again.");
      verifying.current = false;
      setPending(false);
    }
  };

  if (step === "email") {
    return (
      <form onSubmit={send} className="flex flex-col gap-5" noValidate key="email">
        <div className="animate-fade-in">
          <h1 className="text-[22px] font-semibold text-ink-900">Sign in</h1>
          <p className="mt-1 text-[13.5px] text-ink-500">Enter your work email and we&apos;ll send you a 6-digit code.</p>
        </div>
        <Field label="Work email" htmlFor="email" error={error}>
          <Input
            id="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            autoFocus
            placeholder="name@impetus-research.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-invalid={Boolean(error) || undefined}
            className="h-11 text-[15px]"
          />
        </Field>
        <Button type="submit" size="lg" loading={pending} className="w-full">
          Send code
        </Button>
      </form>
    );
  }

  return (
    <div className="flex animate-fade-in flex-col gap-5" key="code">
      <div>
        <div className="mb-3 flex size-10 items-center justify-center rounded-full bg-navy-50 text-navy-800">
          <Mail className="size-5" aria-hidden />
        </div>
        <h1 className="text-[22px] font-semibold text-ink-900">Check your email</h1>
        <p className="mt-1 text-[13.5px] text-ink-500">
          If <span className="font-medium text-ink-800">{email}</span> has portal access, a code is on its way. It expires in 10 minutes.
        </p>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          verify();
        }}
        className="flex flex-col gap-4"
      >
        <OtpInput value={code} onChange={setCode} onComplete={verify} invalid={Boolean(error)} disabled={pending} autoFocus />
        {error && (
          <p className="text-[12.5px] text-red-600" role="alert">
            {error}
          </p>
        )}
        <Button type="submit" size="lg" loading={pending} disabled={code.length !== 6} className="w-full">
          Sign in
        </Button>
      </form>
      <div className="flex items-center justify-between text-[13px]">
        <button
          type="button"
          className="inline-flex items-center gap-1 text-ink-500 hover:text-ink-800"
          onClick={() => {
            setStep("email");
            setError(null);
          }}
        >
          <ArrowLeft className="size-3.5" /> Use a different email
        </button>
        <button type="button" disabled={cooldown > 0 || pending} onClick={() => send()} className="font-medium text-navy-700 hover:underline disabled:text-ink-400 disabled:no-underline">
          {cooldown > 0 ? `Resend in ${cooldown}s` : "Resend code"}
        </button>
      </div>
    </div>
  );
}
