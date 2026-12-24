"use client";
import * as React from "react";
import { ArrowDown, ArrowUp, Eye, EyeOff, LayoutGrid, LogIn, LogOut, House } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { useAction } from "@/components/ui/use-action";
import { cn } from "@/lib/utils";
import { checkInAction, checkOutAction } from "../attendance/actions";
import { resetDashboardLayout, saveDashboardLayout } from "./actions";

export function CheckInControls({
  checkedIn,
  checkedOut,
  allowWfh,
}: {
  checkedIn: boolean;
  checkedOut: boolean;
  allowWfh: boolean;
}) {
  const inA = useAction(checkInAction);
  const outA = useAction(checkOutAction);
  if (checkedOut) return null;
  if (checkedIn)
    return (
      <Button variant="secondary" onClick={() => outA.run({})} loading={outA.pending} className="w-full sm:w-auto">
        <LogOut />
        Check out
      </Button>
    );
  return (
    <div className="flex flex-wrap gap-2">
      <Button onClick={() => inA.run({ workMode: "office" })} loading={inA.pending} className="flex-1 sm:flex-none">
        <LogIn />
        Check in
      </Button>
      {allowWfh && (
        <Button variant="secondary" onClick={() => inA.run({ workMode: "wfh" })} disabled={inA.pending} className="flex-1 sm:flex-none">
          <House />
          Working from home
        </Button>
      )}
    </div>
  );
}

/** Live clock for the attendance card, so worked time doesn't look frozen. */
export function WorkedSince({ since }: { since: string }) {
  const [now, setNow] = React.useState<number | null>(null);
  React.useEffect(() => {
    // First tick deferred so server and client render the same markup.
    const first = setTimeout(() => setNow(Date.now()), 0);
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, []);
  if (now === null) return <span className="tnum">&nbsp;</span>;
  const mins = Math.max(0, Math.floor((now - new Date(since).getTime()) / 60000));
  return (
    <span className="tnum">
      {Math.floor(mins / 60)}h {String(mins % 60).padStart(2, "0")}m
    </span>
  );
}

type W = { id: string; title: string; visible: boolean };

export function CustomizeHome({ layout }: { layout: W[] }) {
  const [open, setOpen] = React.useState(false);
  const [items, setItems] = React.useState(layout);
  const [wasOpen, setWasOpen] = React.useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) setItems(layout);
  }
  const save = useAction(saveDashboardLayout, { success: "Home layout saved.", onSuccess: () => setOpen(false) });
  const reset = useAction(resetDashboardLayout, { onSuccess: () => setOpen(false) });
  const move = (i: number, d: -1 | 1) =>
    setItems((arr) => {
      const j = i + d;
      if (j < 0 || j >= arr.length) return arr;
      const next = [...arr];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="secondary" size="sm">
          <LayoutGrid />
          Customise
        </Button>
      </DialogTrigger>
      <DialogContent
        title="Customise your home page"
        description="Choose which cards you see and the order they appear in. Only cards you have access to are listed."
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => reset.run({})} loading={reset.pending} className="mr-auto">
              Reset
            </Button>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => save.run({ layout: items.map(({ id, visible }) => ({ id, visible })) })} loading={save.pending}>
              Save
            </Button>
          </>
        }
      >
        <ul className="-mx-2 flex flex-col">
          {items.map((w, i) => (
            <li key={w.id} className="flex items-center gap-2 rounded-[10px] px-2 py-1.5 hover:bg-ink-50">
              <button
                type="button"
                onClick={() => setItems((arr) => arr.map((x) => (x.id === w.id ? { ...x, visible: !x.visible } : x)))}
                className={cn("flex size-8 items-center justify-center rounded-[8px] transition-colors hover:bg-ink-100", w.visible ? "text-navy-800" : "text-ink-400")}
                aria-label={w.visible ? `Hide ${w.title}` : `Show ${w.title}`}
                aria-pressed={w.visible}
              >
                {w.visible ? <Eye className="size-4" /> : <EyeOff className="size-4" />}
              </button>
              <span className={cn("flex-1 text-[13.5px]", w.visible ? "text-ink-900" : "text-ink-400 line-through decoration-ink-300")}>{w.title}</span>
              <Button variant="ghost" size="icon-sm" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move ${w.title} up`}>
                <ArrowUp />
              </Button>
              <Button variant="ghost" size="icon-sm" onClick={() => move(i, 1)} disabled={i === items.length - 1} aria-label={`Move ${w.title} down`}>
                <ArrowDown />
              </Button>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
