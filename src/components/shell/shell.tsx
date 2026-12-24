"use client";
import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Dialog as D } from "radix-ui";
import {
  BarChart3,
  Bell,
  CalendarDays,
  ClipboardCheck,
  Clock,
  FileText,
  History,
  Home,
  Inbox,
  LifeBuoy,
  LogOut,
  Megaphone,
  Menu as MenuIcon,
  PanelLeftClose,
  PanelLeftOpen,
  Plane,
  Receipt,
  Search,
  Settings,
  ShieldCheck,
  User,
  Users,
  Wallet,
  X,
} from "lucide-react";
import type { NavGroup, NavIcon } from "@/server/nav";
import { cn } from "@/lib/utils";
import { Avatar } from "@/components/ui/primitives";
import { Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger, Tooltip } from "@/components/ui/menu";
import { ConfirmProvider } from "@/components/ui/dialog";
import { StepUpProvider } from "./step-up";
import { GlobalSearch } from "./global-search";
import { NotificationBell } from "./notifications";
import { logout } from "@/app/(auth)/actions";

const ICONS: Record<NavIcon, React.ComponentType<{ className?: string }>> = {
  home: Home,
  inbox: Inbox,
  users: Users,
  clipboard: ClipboardCheck,
  clock: Clock,
  plane: Plane,
  calendar: CalendarDays,
  wallet: Wallet,
  receipt: Receipt,
  file: FileText,
  lifebuoy: LifeBuoy,
  megaphone: Megaphone,
  chart: BarChart3,
  shield: ShieldCheck,
  settings: Settings,
  history: History,
};

export type ShellUser = {
  name: string;
  email: string;
  photoUrl: string | null;
  roleLabel: string;
  employeeId: string | null;
};

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(href + "/");
}

function subscribeSidebar(cb: () => void) {
  window.addEventListener("ir-sidebar", cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener("ir-sidebar", cb);
    window.removeEventListener("storage", cb);
  };
}
const readSidebar = () => localStorage.getItem("ir.sidebar") === "collapsed";

function NavList({ groups, collapsed, onNavigate }: { groups: NavGroup[]; collapsed: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav className="flex flex-col gap-5" aria-label="Main">
      {groups.map((g, gi) => (
        <div key={gi} className="flex flex-col gap-0.5">
          {g.label && (
            <p className={cn("mb-1 px-3 text-[11.5px] font-medium text-ink-400 transition-opacity", collapsed && "lg:opacity-0")}>{g.label}</p>
          )}
          {g.items.map((it) => {
            const Icon = ICONS[it.icon];
            const active = isActive(pathname, it.href);
            const link = (
              <Link
                href={it.href}
                onClick={onNavigate}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "group relative flex h-9 items-center gap-3 rounded-[10px] px-3 text-[13.5px] font-medium transition-colors",
                  active ? "bg-navy-50 text-navy-900" : "text-ink-600 hover:bg-ink-100 hover:text-ink-900",
                )}
              >
                {active && <span className="absolute left-0 top-2 h-5 w-[3px] rounded-r-full bg-red-500" aria-hidden />}
                <Icon className={cn("size-[18px] shrink-0", active ? "text-navy-900" : "text-ink-500 group-hover:text-ink-700")} />
                <span className={cn("truncate transition-opacity", collapsed && "lg:pointer-events-none lg:opacity-0")}>{it.label}</span>
                {it.badge ? (
                  <span
                    className={cn(
                      "tnum ml-auto rounded-full bg-red-500 px-1.5 text-[11px] font-semibold leading-[18px] text-white",
                      collapsed && "lg:absolute lg:right-1 lg:top-1 lg:ml-0 lg:px-1 lg:text-[10px] lg:leading-[14px]",
                    )}
                  >
                    {it.badge > 99 ? "99+" : it.badge}
                  </span>
                ) : null}
              </Link>
            );
            return collapsed ? (
              <Tooltip key={it.href} content={it.label} side="right">
                {link}
              </Tooltip>
            ) : (
              <React.Fragment key={it.href}>{link}</React.Fragment>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

export function Shell({ groups, user, unread, children }: { groups: NavGroup[]; user: ShellUser; unread: number; children: React.ReactNode }) {
  const collapsed = React.useSyncExternalStore(subscribeSidebar, readSidebar, () => false);
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [searchOpen, setSearchOpen] = React.useState(false);
  const router = useRouter();

  const toggle = () => {
    localStorage.setItem("ir.sidebar", collapsed ? "open" : "collapsed");
    window.dispatchEvent(new Event("ir-sidebar"));
  };

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const signOut = async () => {
    await logout();
    router.replace("/login");
    router.refresh();
  };

  return (
    <ConfirmProvider>
      <StepUpProvider>
        <div className="flex min-h-dvh">
          {/* Desktop sidebar */}
          <aside
            className={cn(
              "sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-ink-200 bg-white transition-[width] duration-300 ease-[var(--ease-out-soft)] lg:flex",
              collapsed ? "w-[68px]" : "w-[248px]",
            )}
          >
            <div className="flex h-16 items-center gap-2 px-4">
              <Link href="/" className="relative flex h-9 min-w-0 flex-1 items-center" aria-label="Impetus Research home">
                <Image src="/brand/mark.png" alt="" width={26} height={34} className={cn("absolute left-1 h-[30px] w-auto transition-opacity duration-200", collapsed ? "opacity-100" : "opacity-0")} />
                <Image src="/brand/logo.png" alt="Impetus Research" width={124} height={45} className={cn("h-auto w-[112px] transition-opacity duration-200", collapsed ? "opacity-0" : "opacity-100")} priority />
              </Link>
            </div>
            <div className="scrollbar-thin flex-1 overflow-y-auto overflow-x-hidden px-3 pb-4 pt-2">
              <NavList groups={groups} collapsed={collapsed} />
            </div>
            <div className="border-t border-ink-100 p-3">
              <button
                onClick={toggle}
                className="flex h-9 w-full items-center gap-3 rounded-[10px] px-3 text-[13px] text-ink-500 transition-colors hover:bg-ink-100 hover:text-ink-800"
                aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              >
                {collapsed ? <PanelLeftOpen className="size-[18px] shrink-0" /> : <PanelLeftClose className="size-[18px] shrink-0" />}
                <span className={cn("transition-opacity", collapsed && "opacity-0")}>Collapse</span>
              </button>
            </div>
          </aside>

          {/* Mobile drawer */}
          <D.Root open={mobileOpen} onOpenChange={setMobileOpen}>
            <D.Portal>
              <D.Overlay className="backdrop-frost fixed inset-0 z-50 data-[state=open]:animate-fade-in lg:hidden" />
              <D.Content className="fixed inset-y-0 left-0 z-50 flex w-[284px] max-w-[86vw] flex-col bg-white shadow-[var(--shadow-pop)] data-[state=open]:animate-slide-in lg:hidden">
                <D.Title className="sr-only">Navigation</D.Title>
                <D.Description className="sr-only">Main navigation</D.Description>
                <div className="flex h-16 items-center justify-between px-4">
                  <Image src="/brand/logo.png" alt="Impetus Research" width={124} height={45} className="h-auto w-[112px]" />
                  <D.Close className="flex size-9 items-center justify-center rounded-[10px] text-ink-500 hover:bg-ink-100" aria-label="Close menu">
                    <X className="size-5" />
                  </D.Close>
                </div>
                <div className="scrollbar-thin flex-1 overflow-y-auto px-3 pb-6">
                  <NavList groups={groups} collapsed={false} onNavigate={() => setMobileOpen(false)} />
                </div>
              </D.Content>
            </D.Portal>
          </D.Root>

          <div className="flex min-w-0 flex-1 flex-col">
            <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-ink-200 bg-white/85 px-4 [-webkit-backdrop-filter:saturate(180%)_blur(16px)] [backdrop-filter:saturate(180%)_blur(16px)] sm:px-6">
              <button className="flex size-9 items-center justify-center rounded-[10px] text-ink-600 hover:bg-ink-100 lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Open menu">
                <MenuIcon className="size-5" />
              </button>
              <button
                onClick={() => setSearchOpen(true)}
                className="flex h-9 w-full max-w-[420px] items-center gap-2 rounded-[10px] border border-ink-200 bg-ink-25 px-3 text-[13px] text-ink-400 transition-colors hover:border-ink-300 hover:bg-white"
              >
                <Search className="size-4" />
                <span className="flex-1 text-left">Search people and pages</span>
                <kbd className="hidden rounded-[5px] border border-ink-200 bg-white px-1.5 font-sans text-[11px] text-ink-500 sm:inline">Ctrl K</kbd>
              </button>
              <div className="ml-auto flex items-center gap-1.5">
                <NotificationBell initialUnread={unread} />
                <Menu>
                  <MenuTrigger className="flex items-center gap-2.5 rounded-[12px] py-1 pl-1 pr-2 transition-colors hover:bg-ink-100" aria-label="Account menu">
                    <Avatar name={user.name} photoUrl={user.photoUrl} size={32} />
                    <span className="hidden text-left md:block">
                      <span className="block max-w-[160px] truncate text-[13px] font-medium leading-tight text-ink-900">{user.name}</span>
                      <span className="block text-[11.5px] leading-tight text-ink-500">{user.roleLabel}</span>
                    </span>
                  </MenuTrigger>
                  <MenuContent className="w-[240px]">
                    <MenuLabel>{user.email}</MenuLabel>
                    {user.employeeId && (
                      <MenuItem href={`/employees/${user.employeeId}`}>
                        <User /> My profile
                      </MenuItem>
                    )}
                    <MenuItem href="/notifications">
                      <Bell /> Notification settings
                    </MenuItem>
                    <MenuSeparator />
                    <MenuItem onSelect={signOut} tone="danger">
                      <LogOut /> Sign out
                    </MenuItem>
                  </MenuContent>
                </Menu>
              </div>
            </header>
            <main className="mx-auto w-full max-w-[1320px] flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</main>
          </div>
        </div>
        <GlobalSearch open={searchOpen} onOpenChange={setSearchOpen} groups={groups} />
      </StepUpProvider>
    </ConfirmProvider>
  );
}
