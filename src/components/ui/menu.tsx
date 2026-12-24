"use client";
import * as React from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { DropdownMenu as DM, Tabs as T, Popover as P, Tooltip as TT } from "radix-ui";
import { cn } from "@/lib/utils";

export const Menu = DM.Root;
export const MenuTrigger = DM.Trigger;

export function MenuContent({ children, align = "end", className }: { children: React.ReactNode; align?: "start" | "end" | "center"; className?: string }) {
  return (
    <DM.Portal>
      <DM.Content
        align={align}
        sideOffset={6}
        className={cn(
          "z-50 min-w-[200px] origin-[var(--radix-dropdown-menu-content-transform-origin)] rounded-[12px] border border-ink-200 bg-white p-1 shadow-[var(--shadow-pop)] data-[state=open]:animate-pop-in",
          className,
        )}
      >
        {children}
      </DM.Content>
    </DM.Portal>
  );
}

export function MenuItem({
  children,
  onSelect,
  href,
  tone,
  disabled,
}: {
  children: React.ReactNode;
  onSelect?: () => void;
  href?: string;
  tone?: "danger";
  disabled?: boolean;
}) {
  const cls = cn(
    "flex cursor-pointer select-none items-center gap-2.5 rounded-[8px] px-2.5 py-2 text-[13px] outline-none transition-colors data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:size-4 [&_svg]:text-ink-500",
    tone === "danger" ? "text-red-600 data-[highlighted]:bg-red-50 [&_svg]:text-red-500" : "text-ink-800 data-[highlighted]:bg-ink-100",
  );
  if (href)
    return (
      <DM.Item asChild disabled={disabled} className={cls}>
        <Link href={href}>{children}</Link>
      </DM.Item>
    );
  return (
    <DM.Item disabled={disabled} className={cls} onSelect={onSelect}>
      {children}
    </DM.Item>
  );
}

export function MenuSeparator() {
  return <DM.Separator className="my-1 h-px bg-ink-100" />;
}

export function MenuLabel({ children }: { children: React.ReactNode }) {
  return <DM.Label className="px-2.5 pb-1 pt-1.5 text-[11.5px] font-medium text-ink-500">{children}</DM.Label>;
}

/** Tabs whose state lives in the URL (?tab=…), so views are linkable and survive refresh. */
export function LinkTabs({ tabs, param = "tab", className }: { tabs: { key: string; label: React.ReactNode; count?: number }[]; param?: string; className?: string }) {
  const pathname = usePathname();
  const sp = useSearchParams();
  const active = sp.get(param) ?? tabs[0]?.key;
  return (
    <nav className={cn("scrollbar-thin -mx-1 mb-5 flex gap-1 overflow-x-auto border-b border-ink-200 px-1", className)} aria-label="Sections">
      {tabs.map((t) => {
        const q = new URLSearchParams(sp.toString());
        if (t.key === tabs[0].key) q.delete(param);
        else q.set(param, t.key);
        const href = `${pathname}${q.toString() ? `?${q}` : ""}`;
        const on = active === t.key;
        return (
          <Link
            key={t.key}
            href={href}
            scroll={false}
            aria-current={on ? "page" : undefined}
            className={cn(
              "relative -mb-px flex h-10 shrink-0 items-center gap-2 border-b-2 px-3 text-[13.5px] font-medium transition-colors",
              on ? "border-navy-900 text-navy-900" : "border-transparent text-ink-500 hover:text-ink-800",
            )}
          >
            {t.label}
            {t.count !== undefined && t.count > 0 && (
              <span className={cn("tnum rounded-full px-1.5 text-[11px] leading-[18px]", on ? "bg-navy-900 text-white" : "bg-ink-100 text-ink-600")}>{t.count}</span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}

export const Tabs = T.Root;
export function TabsList({ children, className }: { children: React.ReactNode; className?: string }) {
  return <T.List className={cn("inline-flex gap-0.5 rounded-[10px] bg-ink-100 p-0.5", className)}>{children}</T.List>;
}
export function TabsTrigger({ value, children }: { value: string; children: React.ReactNode }) {
  return (
    <T.Trigger
      value={value}
      className="h-8 rounded-[8px] px-3 text-[13px] font-medium text-ink-600 transition-colors hover:text-ink-900 data-[state=active]:bg-white data-[state=active]:text-ink-900 data-[state=active]:shadow-[var(--shadow-card)]"
    >
      {children}
    </T.Trigger>
  );
}
export const TabsContent = T.Content;

export const Popover = P.Root;
export const PopoverTrigger = P.Trigger;
export function PopoverContent({ children, className, align = "end" }: { children: React.ReactNode; className?: string; align?: "start" | "end" | "center" }) {
  return (
    <P.Portal>
      <P.Content
        align={align}
        sideOffset={8}
        className={cn(
          "z-50 origin-[var(--radix-popover-content-transform-origin)] rounded-[14px] border border-ink-200 bg-white shadow-[var(--shadow-pop)] focus:outline-none data-[state=open]:animate-pop-in",
          className,
        )}
      >
        {children}
      </P.Content>
    </P.Portal>
  );
}

export function Tooltip({ content, children, side = "top" }: { content: React.ReactNode; children: React.ReactNode; side?: "top" | "right" | "bottom" | "left" }) {
  return (
    <TT.Provider delayDuration={250}>
      <TT.Root>
        <TT.Trigger asChild>{children}</TT.Trigger>
        <TT.Portal>
          <TT.Content side={side} sideOffset={6} className="z-[70] rounded-[8px] bg-ink-900 px-2.5 py-1.5 text-[12px] text-white shadow-lg data-[state=delayed-open]:animate-fade-in">
            {content}
          </TT.Content>
        </TT.Portal>
      </TT.Root>
    </TT.Provider>
  );
}
