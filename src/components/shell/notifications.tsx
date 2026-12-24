"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell, CheckCheck } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/menu";
import { Skeleton } from "@/components/ui/primitives";
import { fetchNotifications, markNotificationsRead } from "@/app/(app)/shell-actions";
import { relativeTime } from "@/lib/dates";
import { cn } from "@/lib/utils";

type Item = { id: string; title: string; body: string | null; link: string | null; readAt: string | null; createdAt: string };

export function NotificationBell({ initialUnread }: { initialUnread: number }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [items, setItems] = React.useState<Item[] | null>(null);
  const [unread, setUnread] = React.useState(initialUnread);

  const [prevInitial, setPrevInitial] = React.useState(initialUnread);
  if (prevInitial !== initialUnread) {
    setPrevInitial(initialUnread);
    setUnread(initialUnread);
  }

  React.useEffect(() => {
    if (!open) return;
    let alive = true;
    fetchNotifications({}).then((res) => {
      if (alive && res.ok) setItems(res.data);
    });
    return () => {
      alive = false;
    };
  }, [open]);

  const markAll = async () => {
    await markNotificationsRead({ ids: "all" });
    setItems((xs) => xs?.map((x) => ({ ...x, readAt: x.readAt ?? new Date().toISOString() })) ?? null);
    setUnread(0);
    router.refresh();
  };

  const openItem = async (it: Item) => {
    if (!it.readAt) {
      await markNotificationsRead({ ids: [it.id] });
      setUnread((u) => Math.max(0, u - 1));
    }
    setOpen(false);
    if (it.link) router.push(it.link);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        className="relative flex size-9 items-center justify-center rounded-[10px] text-ink-600 transition-colors hover:bg-ink-100 hover:text-ink-900"
        aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
      >
        <Bell className="size-[18px]" />
        {unread > 0 && (
          <span className="tnum absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-semibold text-white ring-2 ring-white">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent className="w-[min(380px,calc(100vw-24px))] p-0">
        <div className="flex items-center justify-between border-b border-ink-100 px-4 py-3">
          <p className="text-[14px] font-semibold text-ink-900">Notifications</p>
          <button onClick={markAll} disabled={!unread} className="inline-flex items-center gap-1 text-[12.5px] font-medium text-navy-700 hover:underline disabled:text-ink-400 disabled:no-underline">
            <CheckCheck className="size-3.5" /> Mark all read
          </button>
        </div>
        <div className="scrollbar-thin max-h-[420px] overflow-y-auto">
          {items === null ? (
            <div className="flex flex-col gap-3 p-4">
              {[0, 1, 2].map((i) => (
                <div key={i} className="flex flex-col gap-1.5">
                  <Skeleton className="h-3.5 w-3/4" />
                  <Skeleton className="h-3 w-1/2" />
                </div>
              ))}
            </div>
          ) : items.length === 0 ? (
            <p className="px-4 py-10 text-center text-[13px] text-ink-500">You&apos;re all caught up.</p>
          ) : (
            <ul>
              {items.map((it) => (
                <li key={it.id}>
                  <button onClick={() => openItem(it)} className="flex w-full gap-3 border-b border-ink-100 px-4 py-3 text-left transition-colors last:border-0 hover:bg-ink-25">
                    <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", it.readAt ? "bg-transparent" : "bg-red-500")} aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className={cn("block text-[13px] leading-snug", it.readAt ? "text-ink-700" : "font-medium text-ink-900")}>{it.title}</span>
                      {it.body && <span className="mt-0.5 line-clamp-2 block text-[12.5px] text-ink-500">{it.body}</span>}
                      <span className="mt-1 block text-[11.5px] text-ink-400">{relativeTime(it.createdAt)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="border-t border-ink-100 px-4 py-2.5 text-center">
          <Link href="/notifications" onClick={() => setOpen(false)} className="text-[12.5px] font-medium text-navy-700 hover:underline">
            Notification settings
          </Link>
        </div>
      </PopoverContent>
    </Popover>
  );
}
