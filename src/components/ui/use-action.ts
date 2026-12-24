"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import type { ActionResult } from "@/server/lib/action-types";
import { useStepUp } from "@/components/shell/step-up";

/**
 * Runs a server action with consistent feedback: loading state, toast, field errors, router
 * refresh on success and the step-up (OTP re-verification) prompt when the server asks for it.
 */
export function useAction<I, O>(
  fn: (input: I) => Promise<ActionResult<O>>,
  opts: { success?: string | ((data: O) => string | null) | null; refresh?: boolean; onSuccess?: (data: O) => void; /** No error toast: the caller shows errors inline. */ quiet?: boolean } = {},
) {
  const router = useRouter();
  const stepUp = useStepUp();
  const [pending, setPending] = React.useState(false);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({});
  const optsRef = React.useRef(opts);
  React.useEffect(() => {
    optsRef.current = opts;
  });

  const selfRef = React.useRef<((input: I, retried?: boolean) => Promise<ActionResult<O>>) | null>(null);
  const run = React.useCallback(
    async (input: I, retried = false): Promise<ActionResult<O>> => {
      setPending(true);
      setFieldErrors({});
      try {
        const res = await fn(input);
        if (res.ok) {
          const o = optsRef.current;
          const msg = res.message ?? (typeof o.success === "function" ? o.success(res.data) : o.success);
          if (msg) toast.success(msg);
          o.onSuccess?.(res.data);
          if (o.refresh !== false) router.refresh();
        } else if (res.stepUp && !retried) {
          setPending(false);
          const verified = await stepUp();
          if (verified && selfRef.current) return selfRef.current(input, true);
        } else {
          setFieldErrors(res.fieldErrors ?? {});
          if (!optsRef.current.quiet) toast.error(res.error);
        }
        return res;
      } catch {
        toast.error("The server couldn't be reached. Check your connection and try again.");
        return { ok: false, error: "Network error" };
      } finally {
        setPending(false);
      }
    },
    [fn, router, stepUp],
  );

  React.useEffect(() => {
    selfRef.current = run;
  }, [run]);
  const publicRun = React.useCallback((input: I) => run(input), [run]);
  return { run: publicRun, pending, fieldErrors, setFieldErrors };
}
