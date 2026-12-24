"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { Command } from "cmdk";
import { Dialog as D } from "radix-ui";
import { CornerDownLeft, FileSearch, Search, UserRound } from "lucide-react";
import type { NavGroup } from "@/server/nav";
import { searchPeople } from "@/app/(app)/shell-actions";
import { Avatar } from "@/components/ui/primitives";

type Person = { id: string; fullName: string; employeeCode: string; email: string; photoFileId: string | null };

const QUICK_ACTIONS = [
  { label: "Apply for leave", href: "/leave?new=1", keywords: "leave vacation time off" },
  { label: "Submit an expense", href: "/expenses/new", keywords: "expense claim reimbursement bill receipt" },
  { label: "Raise a helpdesk ticket", href: "/helpdesk?new=1", keywords: "grievance complaint query ticket" },
  { label: "Request a document", href: "/documents?request=1", keywords: "letter certificate document" },
  { label: "View holiday calendar", href: "/holidays", keywords: "holiday calendar" },
];

export function GlobalSearch({ open, onOpenChange, groups }: { open: boolean; onOpenChange: (o: boolean) => void; groups: NavGroup[] }) {
  const router = useRouter();
  const [q, setQ] = React.useState("");
  const [result, setResult] = React.useState<{ term: string; people: Person[] }>({ term: "", people: [] });
  const [wasOpen, setWasOpen] = React.useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (!open) setQ("");
  }
  const term = q.trim();
  const people = term.length >= 2 && result.term === term ? result.people : [];
  const loading = term.length >= 2 && result.term !== term;

  React.useEffect(() => {
    if (term.length < 2) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      const res = await searchPeople({ q: term });
      if (!cancelled) setResult({ term, people: res.ok ? res.data : [] });
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [term]);

  const go = (href: string) => {
    onOpenChange(false);
    router.push(href);
  };

  const pages = groups.flatMap((g) => g.items);
  const itemCls =
    "flex h-10 cursor-pointer items-center gap-3 rounded-[10px] px-3 text-[13.5px] text-ink-800 data-[selected=true]:bg-ink-100 [&_svg]:size-4 [&_svg]:text-ink-500";

  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="backdrop-frost fixed inset-0 z-50 data-[state=open]:animate-fade-in" />
        <D.Content className="fixed left-1/2 top-[12vh] z-50 w-[calc(100vw-24px)] max-w-[600px] -translate-x-1/2 overflow-hidden rounded-[18px] border border-ink-200 bg-white shadow-[var(--shadow-pop)] data-[state=open]:animate-pop-in">
          <D.Title className="sr-only">Search</D.Title>
          <D.Description className="sr-only">Search people, pages and actions</D.Description>
          <Command shouldFilter={true} label="Global search" loop>
            <div className="flex items-center gap-3 border-b border-ink-100 px-4">
              <Search className="size-[18px] text-ink-400" />
              <Command.Input
                value={q}
                onValueChange={setQ}
                autoFocus
                placeholder="Search people, pages and actions"
                className="h-14 flex-1 bg-transparent text-[15px] text-ink-900 placeholder:text-ink-400 focus:outline-none"
              />
            </div>
            <Command.List className="scrollbar-thin max-h-[min(420px,60vh)] overflow-y-auto p-2">
              <Command.Empty className="px-4 py-10 text-center text-[13px] text-ink-500">
                {loading ? "Searching…" : "No matches. Try a name, employee ID or page."}
              </Command.Empty>
              {people.length > 0 && (
                <Command.Group heading="People" className="[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-2 [&_[cmdk-group-heading]]:text-[11.5px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-ink-400">
                  {people.map((p) => (
                    <Command.Item key={p.id} value={`${p.fullName} ${p.employeeCode} ${p.email}`} onSelect={() => go(`/employees/${p.id}`)} className={itemCls}>
                      <Avatar name={p.fullName} photoUrl={p.photoFileId ? `/api/files/${p.photoFileId}` : null} size={24} />
                      <span className="flex-1 truncate">{p.fullName}</span>
                      <span className="text-[12px] text-ink-400">{p.employeeCode}</span>
                    </Command.Item>
                  ))}
                </Command.Group>
              )}
              <Command.Group heading="Quick actions" className="[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-2 [&_[cmdk-group-heading]]:text-[11.5px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-ink-400">
                {QUICK_ACTIONS.filter((a) => pages.some((p) => a.href.startsWith(p.href) && p.href !== "/")).map((a) => (
                  <Command.Item key={a.href} value={`${a.label} ${a.keywords}`} onSelect={() => go(a.href)} className={itemCls}>
                    <CornerDownLeft />
                    {a.label}
                  </Command.Item>
                ))}
              </Command.Group>
              <Command.Group heading="Pages" className="[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-2 [&_[cmdk-group-heading]]:text-[11.5px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-ink-400">
                {pages.map((p) => (
                  <Command.Item key={p.href} value={`page ${p.label}`} onSelect={() => go(p.href)} className={itemCls}>
                    <FileSearch />
                    {p.label}
                  </Command.Item>
                ))}
              </Command.Group>
              {q.trim().length >= 2 && people.length === 0 && !loading && (
                <Command.Item value={`people ${q}`} onSelect={() => go(`/employees?q=${encodeURIComponent(q)}`)} className={itemCls}>
                  <UserRound />
                  Search the directory for &ldquo;{q}&rdquo;
                </Command.Item>
              )}
            </Command.List>
          </Command>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
