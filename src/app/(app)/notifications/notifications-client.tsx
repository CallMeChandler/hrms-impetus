"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { Bell, CheckCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, EmptyState, Notice } from "@/components/ui/primitives";
import { Switch } from "@/components/ui/form";
import { useAction } from "@/components/ui/use-action";
import { markNotificationsRead } from "../shell-actions";
import { formatDateTime, relativeTime } from "@/lib/dates";
import { cn } from "@/lib/utils";
import * as A from "./actions";

type Item = { id: string; title: string; body: string | null; link: string | null; type: string; readAt: string | null; createdAt: string };

export function NotificationList({ items }: { items: Item[] }) {
  const router = useRouter();
  const [unreadOnly, setUnreadOnly] = React.useState(false);
  const markAll = useAction(markNotificationsRead, { success: "All marked as read." });
  const unread = items.filter((i) => !i.readAt).length;
  const shown = unreadOnly ? items.filter((i) => !i.readAt) : items;
  const open = async (it: Item) => {
    if (!it.readAt) await markNotificationsRead({ ids: [it.id] });
    if (it.link) router.push(it.link);
    else router.refresh();
  };
  return (
    <Card className="max-w-[820px] overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
        <Switch checked={unreadOnly} onCheckedChange={setUnreadOnly} label={`Unread only${unread ? ` (${unread})` : ""}`} />
        <Button variant="ghost" size="sm" disabled={!unread} loading={markAll.pending} onClick={() => markAll.run({ ids: "all" })}>
          <CheckCheck />
          Mark all as read
        </Button>
      </div>
      {!shown.length ? (
        <EmptyState icon={<Bell />} title={unreadOnly ? "Nothing unread" : "No notifications yet"} className="border-t border-ink-100 py-12" />
      ) : (
        <ul className="divide-y divide-ink-100 border-t border-ink-100">
          {shown.map((it) => (
            <li key={it.id}>
              <button type="button" onClick={() => open(it)} className={cn("flex w-full gap-3 px-5 py-3.5 text-left transition-colors hover:bg-ink-50", !it.readAt && "bg-navy-50/40")}>
                <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", it.readAt ? "bg-transparent" : "bg-red-500")} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className={cn("block text-[14px] text-ink-900", !it.readAt && "font-semibold")}>{it.title}</span>
                  {it.body && <span className="mt-0.5 block line-clamp-2 text-[13px] text-ink-600">{it.body}</span>}
                </span>
                <time className="shrink-0 text-[12px] text-ink-500" dateTime={it.createdAt} title={formatDateTime(it.createdAt)}>
                  {relativeTime(it.createdAt)}
                </time>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

type Pref = { type: string; label: string; description: string; inApp: boolean; email: boolean };

export function Preferences({ prefs, emailOn, address }: { prefs: Pref[]; emailOn: boolean; address: string }) {
  const [state, setState] = React.useState(prefs);
  const save = useAction(A.setPrefAction, { refresh: false, success: null });
  const update = (type: string, patch: Partial<Pref>) => {
    const next = state.map((p) => (p.type === type ? { ...p, ...patch } : p));
    setState(next);
    const p = next.find((x) => x.type === type)!;
    save.run({ type, inApp: p.inApp, email: p.email });
  };
  return (
    <div className="flex max-w-[820px] flex-col gap-4">
      {!emailOn && <Notice tone="warn" title="Email notifications are switched off for the company">You&apos;ll still see notifications here. An administrator can turn email back on in Settings.</Notice>}
      <Card className="overflow-hidden">
        <div className="grid grid-cols-[minmax(0,1fr)_72px_72px] items-center gap-3 px-5 py-3 text-[12px] font-medium text-ink-500">
          <span>Emails go to {address}</span>
          <span className="text-center">In the portal</span>
          <span className="text-center">Email</span>
        </div>
        <ul className="divide-y divide-ink-100 border-t border-ink-100">
          {state.map((p) => (
            <li key={p.type} className="grid grid-cols-[minmax(0,1fr)_72px_72px] items-center gap-3 px-5 py-3">
              <span className="min-w-0">
                <span className="block text-[14px] font-medium text-ink-900">{p.label}</span>
                <span className="block text-[12.5px] text-ink-500">{p.description}</span>
              </span>
              <span className="flex justify-center">
                <Switch checked={p.inApp} onCheckedChange={(v) => update(p.type, { inApp: v })} aria-label={`${p.label} in the portal`} />
              </span>
              <span className="flex justify-center">
                <Switch checked={p.email} disabled={!emailOn} onCheckedChange={(v) => update(p.type, { email: v })} aria-label={`${p.label} by email`} />
              </span>
            </li>
          ))}
        </ul>
      </Card>
      <p className="text-[12.5px] text-ink-500">Sign-in codes and security emails are always sent.</p>
    </div>
  );
}
