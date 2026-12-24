"use client";
import * as React from "react";
import { ArrowDown, ArrowUp, EyeOff, MoreHorizontal, Plus, Sigma, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/primitives";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui/menu";
import { formatINR, isValidMoney } from "@/lib/money";
import { cn } from "@/lib/utils";

export type Line = { label: string; amount: string; informational?: boolean };

/** Editable list of salary components. Amounts are strings so they are never rounded by the browser. */
export function LineEditor({
  title,
  lines,
  onChange,
  total,
  addLabel,
  disabled,
}: {
  title: string;
  lines: Line[];
  onChange: (lines: Line[]) => void;
  total: string;
  addLabel: string;
  disabled?: boolean;
}) {
  const set = (i: number, patch: Partial<Line>) => onChange(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= lines.length) return;
    const next = [...lines];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between">
        <h3 className="text-[13.5px] font-semibold text-ink-900">{title}</h3>
        <span className="tnum text-[13px] text-ink-500">
          Total <span className="font-semibold text-ink-900">₹{formatINR(total)}</span>
        </span>
      </div>
      <ul className="flex flex-col gap-1.5">
        {lines.map((l, i) => {
          const bad = l.amount.trim() !== "" && (!isValidMoney(l.amount) || l.amount.trim().startsWith("-"));
          return (
            <li key={i} className="group flex items-center gap-1.5">
              <input
                value={l.label}
                onChange={(e) => set(i, { label: e.target.value })}
                placeholder="Label, or leave blank for an empty row"
                aria-label={`${title} line ${i + 1} label`}
                disabled={disabled}
                maxLength={60}
                className="h-9 min-w-0 flex-1 rounded-[10px] border border-ink-200 bg-white px-3 text-[13px] uppercase placeholder:normal-case placeholder:text-ink-400 focus:border-navy-500 focus:outline-none focus:ring-[3px] focus:ring-navy-500/15 disabled:bg-ink-50"
              />
              <div className="relative w-[132px] shrink-0">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[13px] text-ink-400">₹</span>
                <input
                  value={l.amount}
                  onChange={(e) => set(i, { amount: e.target.value.replace(/[^\d.,]/g, "") })}
                  inputMode="decimal"
                  placeholder="Blank"
                  aria-label={`${l.label || `${title} line ${i + 1}`} amount`}
                  aria-invalid={bad || undefined}
                  disabled={disabled}
                  className={cn(
                    "tnum h-9 w-full rounded-[10px] border bg-white pl-7 pr-3 text-right text-[13px] placeholder:text-ink-300 focus:outline-none focus:ring-[3px] disabled:bg-ink-50",
                    bad ? "border-red-500 focus:ring-red-500/15" : "border-ink-200 focus:border-navy-500 focus:ring-navy-500/15",
                    l.informational && "text-ink-500",
                  )}
                />
              </div>
              {!disabled && (
                <Menu>
                  <MenuTrigger asChild>
                    <Button variant="ghost" size="icon-sm" aria-label={`More for ${l.label || "this line"}`}>
                      <MoreHorizontal />
                    </Button>
                  </MenuTrigger>
                  <MenuContent>
                    <MenuItem onSelect={() => set(i, { informational: !l.informational })}>
                      {l.informational ? <Sigma /> : <EyeOff />}
                      {l.informational ? "Count in the total" : "Show it, but leave out of the total"}
                    </MenuItem>
                    <MenuItem onSelect={() => move(i, -1)} disabled={i === 0}>
                      <ArrowUp />
                      Move up
                    </MenuItem>
                    <MenuItem onSelect={() => move(i, 1)} disabled={i === lines.length - 1}>
                      <ArrowDown />
                      Move down
                    </MenuItem>
                    <MenuSeparator />
                    <MenuItem tone="danger" onSelect={() => onChange(lines.filter((_, j) => j !== i))}>
                      <Trash2 />
                      Remove
                    </MenuItem>
                  </MenuContent>
                </Menu>
              )}
            </li>
          );
        })}
      </ul>
      {lines.some((l) => l.informational) && (
        <p className="mt-2 flex items-center gap-1.5 text-[12px] text-ink-500">
          <Badge tone="outline">Not totalled</Badge>
          Lines in grey are printed on the slip but not added up, like the employer&apos;s PF share on the reference slip.
        </p>
      )}
      {!disabled && lines.length < 30 && (
        <Button variant="ghost" size="sm" className="mt-2 -ml-2" onClick={() => onChange([...lines, { label: "", amount: "" }])}>
          <Plus />
          {addLabel}
        </Button>
      )}
    </div>
  );
}
