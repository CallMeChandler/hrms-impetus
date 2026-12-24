import Link from "next/link";
import {
  UserPlus,
  FilePlus2,
  BadgeIndianRupee,
  CalendarDays,
  CalendarPlus,
  ChevronRight,
  FileText,
  LifeBuoy,
  Megaphone,
  Pin,
  ReceiptIndianRupee,
  Wallet,
  Cake,
  Award,
  Inbox,
  Plane,
} from "lucide-react";
import type { DashboardData } from "@/server/services/dashboard";
import { Avatar, Badge, Card, CardHeader, EmptyState, StatusBadge } from "@/components/ui/primitives";
import { Distribution, TrendChart, ColumnChart } from "@/components/charts";
import { formatDate, formatTime, MONTHS, relativeTime, daysBetween } from "@/lib/dates";
import { formatINR } from "@/lib/money";
import { cn, plural } from "@/lib/utils";
import { CheckInControls, WorkedSince } from "./dashboard-client";

const SPAN: Record<string, string> = {
  overview: "lg:col-span-12",
  trends: "lg:col-span-8",
  announcements: "lg:col-span-8",
};

const ADMIN_ICONS = { employee: UserPlus, salary: BadgeIndianRupee, document: FilePlus2, announcement: Megaphone } as const;

const photo = (id: string | null | undefined) => (id ? `/api/files/${id}` : null);

export function DashboardView({ data }: { data: DashboardData }) {
  const visible = data.layout.filter((w) => w.visible);
  if (!visible.length) {
    return (
      <Card>
        <EmptyState title="Your home page is empty" description="Use Customise to choose the cards you want to see here." />
      </Card>
    );
  }
  return (
    <div className="grid grid-flow-row-dense grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-12">
      {visible.map((w) => {
        const node = renderWidget(w.id, data);
        if (!node) return null;
        return (
          <section key={w.id} aria-label={w.title} className={cn("min-w-0 md:col-span-1 lg:col-span-4", SPAN[w.id], (w.id === "overview" || w.id === "trends" || w.id === "announcements") && "md:col-span-2")}>
            {node}
          </section>
        );
      })}
    </div>
  );
}

function renderWidget(id: string, d: DashboardData) {
  switch (id) {
    case "overview":
      return d.overview ? <Overview d={d} /> : null;
    case "approvals":
      return d.approvals ? <Approvals d={d} /> : null;
    case "quick":
      return <QuickActions d={d} />;
    case "attendance":
      return d.attendance ? <AttendanceCard d={d} /> : null;
    case "leave":
      return d.leave ? <LeaveCard d={d} /> : null;
    case "holidays":
      return <HolidaysCard d={d} />;
    case "payslip":
      return d.payslip !== undefined ? <PayslipCard d={d} /> : null;
    case "expenses":
      return d.expenses ? <ExpensesCard d={d} /> : null;
    case "requests":
      return d.requests ? <RequestsCard d={d} /> : null;
    case "announcements":
      return d.announcements ? <AnnouncementsCard d={d} /> : null;
    case "celebrations":
      return d.celebrations ? <CelebrationsCard d={d} /> : null;
    case "people":
      return d.people ? <PeopleCard d={d} /> : null;
    case "trends":
      return d.trends ? <TrendsCard d={d} /> : null;
    case "away":
      return d.away ? <AwayCard d={d} /> : null;
  }
  return null;
}

function CardLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="inline-flex items-center gap-0.5 rounded-[6px] text-[12.5px] font-medium text-navy-700 hover:text-navy-900">
      {children}
      <ChevronRight className="size-3.5" aria-hidden />
    </Link>
  );
}

function Overview({ d }: { d: DashboardData }) {
  const o = d.overview!;
  const items = [
    { label: "Active employees", value: o.active, sub: o.joinersThisMonth || o.leaversThisMonth ? `${o.joinersThisMonth} joined, ${o.leaversThisMonth} left this month` : "No changes this month", href: "/employees" },
    { label: "Checked in today", value: o.checkedIn, sub: o.wfh ? `${o.wfh} working from home` : `of ${o.active} employees`, href: "/attendance?view=team" },
    { label: "On leave today", value: o.onLeave, sub: o.onLeave ? "See who is away" : "Everyone is in", href: "/leave?view=calendar" },
    { label: "Unpaid reimbursements", value: formatINR(o.unpaidReimbursements, { symbol: true }), sub: o.unpaidCount ? `${plural(o.unpaidCount, "approved claim")} to pay` : "All approved claims are paid", href: "/expenses?view=review&status=approved", attention: o.unpaidCount > 0 },
    { label: `Salaries, ${o.salaryLastMonthLabel}`, value: formatINR(o.salaryLastMonth, { symbol: true }), sub: "Gross pay on published slips", href: "/payslips" },
  ];
  return (
    <Card className="overflow-hidden">
      <dl className="grid grid-cols-2 divide-ink-100 sm:grid-cols-3 lg:grid-cols-5 lg:divide-x">
        {items.map((it, i) => (
          <Link key={it.label} href={it.href} className={cn("group block border-b border-ink-100 px-5 py-4 transition-colors hover:bg-ink-25 lg:border-b-0", i === items.length - 1 && "col-span-2 sm:col-span-1")}>
            <dt className="text-[12.5px] font-medium text-ink-500">{it.label}</dt>
            <dd className={cn("tnum mt-1.5 text-[22px] font-semibold leading-none", it.attention ? "text-red-600" : "text-ink-900")}>{it.value}</dd>
            <dd className="mt-2 text-[12px] leading-snug text-ink-500 lg:truncate">{it.sub}</dd>
          </Link>
        ))}
      </dl>
    </Card>
  );
}

function Approvals({ d }: { d: DashboardData }) {
  const a = d.approvals!;
  const rows = [
    { key: "leave", label: "Leave applications", n: a.leave, href: "/approvals#leave" },
    { key: "attendance", label: "Attendance corrections", n: a.attendance, href: "/approvals#attendance" },
    { key: "expenses", label: "Expense claims", n: a.expenses, href: "/approvals#expenses" },
    { key: "reimbursements", label: "Reimbursements to pay", n: a.reimbursements, href: "/approvals#reimbursements" },
    { key: "documents", label: "Document requests", n: a.documents, href: "/approvals#documents" },
    { key: "helpdesk", label: "Helpdesk tickets", n: a.helpdesk, href: "/approvals#helpdesk" },
  ];
  return (
    <Card className="h-full">
      <CardHeader title="Waiting for you" description={a.total ? `${plural(a.total, "item")} across your queues` : "Nothing needs your attention"} action={<CardLink href="/approvals">Open inbox</CardLink>} />
      <ul className="px-2 pb-2">
        {rows.map((r) => (
          <li key={r.key}>
            <Link href={r.href} className="flex items-center justify-between rounded-[10px] px-3 py-2 text-[13.5px] transition-colors hover:bg-ink-50">
              <span className={r.n ? "text-ink-800" : "text-ink-400"}>{r.label}</span>
              <span className={cn("tnum min-w-6 rounded-full px-2 py-0.5 text-center text-[12px] font-semibold", r.n ? "bg-red-50 text-red-700" : "text-ink-400")}>{r.n}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function QuickActions({ d }: { d: DashboardData }) {
  const m = d.modules;
  const hasProfile = Boolean(d.profile?.code);
  const actions = [
    m.leave && hasProfile && { href: "/leave/apply", label: "Apply for leave", icon: CalendarPlus },
    m.expenses && hasProfile && { href: "/expenses/new", label: "Submit an expense", icon: ReceiptIndianRupee },
    m.salary && hasProfile && { href: "/payslips", label: "Download salary slip", icon: Wallet },
    m.helpdesk && { href: "/helpdesk/new", label: "Raise a ticket or grievance", icon: LifeBuoy },
    m.documents && hasProfile && { href: "/documents?request=1", label: "Request a document", icon: FileText },
    { href: "/holidays", label: "Holiday calendar", icon: CalendarDays },
    ...d.adminActions,
  ]
    .filter(Boolean)
    .map((a) => {
      const x = a as { href: string; label: string; icon: typeof Wallet | keyof typeof ADMIN_ICONS };
      return { ...x, icon: typeof x.icon === "string" ? ADMIN_ICONS[x.icon] : x.icon };
    });
  return (
    <Card className="h-full">
      <CardHeader title="Quick actions" />
      <ul className="px-2 pb-2">
        {actions.map((a) => (
          <li key={a.href}>
            <Link href={a.href} className="group flex items-center gap-3 rounded-[10px] px-3 py-2 text-[13.5px] text-ink-800 transition-colors hover:bg-ink-50">
              <a.icon className="size-4 text-navy-700" aria-hidden />
              <span className="flex-1">{a.label}</span>
              <ChevronRight className="size-4 text-ink-300 transition-transform group-hover:translate-x-0.5 group-hover:text-ink-500" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function AttendanceCard({ d }: { d: DashboardData }) {
  const a = d.attendance!;
  const r = a.record;
  let state: { title: string; detail: string; tone: "ok" | "navy" | "neutral" | "warn" };
  if (a.onLeave) state = { title: "You're on leave today", detail: "Enjoy your time off.", tone: "navy" };
  else if (a.isHoliday) state = { title: a.isHoliday, detail: "The office is closed today.", tone: "navy" };
  else if (a.isWeeklyOff && !r?.checkInAt) state = { title: "Weekly off", detail: "No attendance is expected today.", tone: "neutral" };
  else if (r?.checkOutAt) state = { title: "Done for the day", detail: `${formatTime(r.checkInAt)} to ${formatTime(r.checkOutAt)}`, tone: "ok" };
  else if (r?.checkInAt) state = { title: r.workMode === "wfh" ? "Working from home" : "Checked in", detail: `Since ${formatTime(r.checkInAt)}${r.isLate ? ", marked late" : ""}`, tone: "ok" };
  else state = { title: "Not checked in yet", detail: `Office hours ${a.officeStart} to ${a.officeEnd}`, tone: "warn" };
  const canAct = a.selfCheckIn && !a.onLeave && !a.isHoliday && !r?.checkOutAt;
  return (
    <Card className="flex h-full flex-col">
      <CardHeader title="Today" description={formatDate(d.today, "long")} action={<CardLink href="/attendance">History</CardLink>} />
      <div className="flex flex-1 flex-col justify-between gap-4 px-5 pb-5">
        <div className="flex items-start gap-3">
          <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", { ok: "bg-ok-600", navy: "bg-navy-500", neutral: "bg-ink-400", warn: "bg-warn-600" }[state.tone])} aria-hidden />
          <div className="min-w-0">
            <p className="text-[15px] font-semibold text-ink-900">{state.title}</p>
            <p className="mt-0.5 text-[13px] text-ink-500">{state.detail}</p>
          </div>
          {r?.checkInAt && !r.checkOutAt && (
            <p className="ml-auto text-right text-[20px] font-semibold text-ink-900">
              <WorkedSince since={r.checkInAt.toISOString()} />
            </p>
          )}
          {r?.checkOutAt && r.workedMinutes != null && (
            <p className="tnum ml-auto text-right text-[20px] font-semibold text-ink-900">
              {Math.floor(r.workedMinutes / 60)}h {String(r.workedMinutes % 60).padStart(2, "0")}m
            </p>
          )}
        </div>
        {canAct && !(a.isWeeklyOff && !r?.checkInAt) && <CheckInControls checkedIn={Boolean(r?.checkInAt)} checkedOut={Boolean(r?.checkOutAt)} allowWfh={a.allowWfh} />}
        {!a.selfCheckIn && <p className="text-[12.5px] text-ink-500">HR records attendance for you.</p>}
      </div>
    </Card>
  );
}

function LeaveCard({ d }: { d: DashboardData }) {
  const list = d.leave!;
  const anyAllocated = list.some((b) => b.allocated + b.carriedForward + b.adjustment > 0);
  return (
    <Card className="h-full">
      <CardHeader title="Leave balance" action={<CardLink href="/leave/apply">Apply</CardLink>} />
      {!anyAllocated ? (
        <p className="px-5 pb-5 text-[13px] text-ink-500">HR hasn&apos;t set up leave allowances yet. Balances will show here once they do.</p>
      ) : (
        <ul className="flex flex-col gap-3 px-5 pb-5">
          {list.map((b) => {
            const total = b.allocated + b.carriedForward + b.adjustment;
            const usedPct = total > 0 ? Math.min(100, ((b.used + b.pending) / total) * 100) : 0;
            return (
              <li key={b.leaveTypeId}>
                <div className="mb-1 flex items-baseline justify-between text-[13px]">
                  <span className="text-ink-700">{b.name}</span>
                  <span className="tnum text-ink-900">
                    <span className="font-semibold">{b.available}</span>
                    <span className="text-ink-400"> of {total}</span>
                  </span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-ink-100">
                  <div className="h-full rounded-full" style={{ width: `${usedPct}%`, background: b.color }} />
                </div>
                {b.pending > 0 && <p className="mt-1 text-[11.5px] text-ink-500">{b.pending} pending approval</p>}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function HolidaysCard({ d }: { d: DashboardData }) {
  const list = d.holidays ?? [];
  return (
    <Card className="h-full">
      <CardHeader title="Upcoming holidays" description={d.profile?.branch ? `${d.profile.branch} office` : undefined} action={<CardLink href="/holidays">Calendar</CardLink>} />
      {list.length === 0 ? (
        <p className="px-5 pb-5 text-[13px] text-ink-500">No holidays in the next four months.</p>
      ) : (
        <ul className="px-2 pb-2">
          {list.map((h) => {
            const inDays = daysBetween(d.today, h.date);
            const { m, day } = { m: Number(h.date.slice(5, 7)), day: Number(h.date.slice(8, 10)) };
            return (
              <li key={h.id} className="flex items-center gap-3 rounded-[10px] px-3 py-2">
                <div className="flex w-11 shrink-0 flex-col items-center rounded-[8px] border border-ink-200 py-1 leading-none">
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-red-600">{MONTHS[m - 1].slice(0, 3)}</span>
                  <span className="tnum mt-0.5 text-[16px] font-semibold text-ink-900">{day}</span>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13.5px] font-medium text-ink-900">{h.name}</p>
                  <p className="text-[12px] text-ink-500">
                    {formatDate(h.date, "day").split(",")[0]}
                    {h.type ? `, ${h.type}` : ""}
                    {h.branches ? `, ${h.branches}` : ""}
                  </p>
                </div>
                <span className="shrink-0 text-[12px] text-ink-500">{inDays === 0 ? "Today" : inDays === 1 ? "Tomorrow" : `In ${inDays} days`}</span>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function PayslipCard({ d }: { d: DashboardData }) {
  const s = d.payslip;
  return (
    <Card className="flex h-full flex-col">
      <CardHeader title="Latest salary slip" action={<CardLink href="/payslips">All slips</CardLink>} />
      {!s ? (
        <p className="px-5 pb-5 text-[13px] text-ink-500">Your salary slips will appear here once HR publishes them.</p>
      ) : (
        <div className="flex flex-1 flex-col justify-between gap-4 px-5 pb-5">
          <div>
            <p className="text-[13px] text-ink-500">
              {MONTHS[s.periodMonth - 1]} {s.periodYear}
            </p>
            <p className="tnum mt-1 text-[26px] font-semibold leading-none text-ink-900">{formatINR(s.netPay, { symbol: true })}</p>
            <p className="mt-1.5 text-[12px] text-ink-500">Net pay</p>
          </div>
          <div className="flex gap-2">
            <Link href={`/payslips/${s.id}`} className="inline-flex h-8 items-center rounded-[8px] border border-ink-200 px-3 text-[13px] font-medium text-ink-800 hover:bg-ink-25">
              View
            </Link>
            <a href={`/api/payslips/${s.id}/pdf?download=1`} className="inline-flex h-8 items-center rounded-[8px] bg-navy-900 px-3 text-[13px] font-medium text-white hover:bg-navy-800">
              Download PDF
            </a>
          </div>
        </div>
      )}
    </Card>
  );
}

function ExpensesCard({ d }: { d: DashboardData }) {
  const list = d.expenses!;
  return (
    <Card className="h-full">
      <CardHeader title="My expense claims" action={<CardLink href="/expenses/new">New claim</CardLink>} />
      {list.length === 0 ? (
        <p className="px-5 pb-5 text-[13px] text-ink-500">No open claims. Submit a claim when you pay for something on the company&apos;s behalf.</p>
      ) : (
        <ul className="px-2 pb-2">
          {list.map((c) => (
            <li key={c.id}>
              <Link href={`/expenses/${c.id}`} className="flex items-center gap-3 rounded-[10px] px-3 py-2 hover:bg-ink-50">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13.5px] text-ink-900">{c.title}</p>
                  <p className="tnum text-[12px] text-ink-500">{formatINR(c.approvedAmount ?? c.amount, { symbol: true })}</p>
                </div>
                <StatusBadge status={c.status} label={c.status === "approved" ? "Approved, awaiting payment" : undefined} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function RequestsCard({ d }: { d: DashboardData }) {
  const list = d.requests!;
  const icons = { leave: Plane, attendance: CalendarDays, document: FileText, helpdesk: LifeBuoy } as Record<string, typeof Plane>;
  return (
    <Card className="h-full">
      <CardHeader title="My requests" description="Open requests you've made" />
      {list.length === 0 ? (
        <p className="px-5 pb-5 text-[13px] text-ink-500">You have no open requests.</p>
      ) : (
        <ul className="px-2 pb-2">
          {list.map((r, i) => {
            const Icon = icons[r.kind] ?? Inbox;
            return (
              <li key={i}>
                <Link href={r.href} className="flex items-center gap-3 rounded-[10px] px-3 py-2 hover:bg-ink-50">
                  <Icon className="size-4 shrink-0 text-ink-400" aria-hidden />
                  <span className="min-w-0 flex-1 truncate text-[13.5px] text-ink-900">{r.label}</span>
                  <StatusBadge status={r.status} />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function AnnouncementsCard({ d }: { d: DashboardData }) {
  const list = d.announcements!;
  return (
    <Card className="h-full">
      <CardHeader title="Announcements" action={<CardLink href="/announcements">See all</CardLink>} />
      {list.length === 0 ? (
        <EmptyState icon={<Megaphone />} title="No announcements right now" className="py-8" />
      ) : (
        <ul className="divide-y divide-ink-100 px-5 pb-2">
          {list.map((a) => (
            <li key={a.id} className="py-3">
              <Link href={`/announcements#${a.id}`} className="group block">
                <div className="flex items-center gap-2">
                  {a.pinned && <Pin className="size-3.5 shrink-0 text-red-600" aria-label="Pinned" />}
                  <p className="truncate text-[14px] font-medium text-ink-900 group-hover:text-navy-800">{a.title}</p>
                  {a.requiresAck && !a.acked && <Badge tone="warn">Please acknowledge</Badge>}
                </div>
                <p className="mt-1 line-clamp-2 text-[13px] leading-relaxed text-ink-600">{a.body.replace(/[*#_>`]/g, "")}</p>
                <p className="mt-1.5 text-[12px] text-ink-400">
                  {a.category}, {relativeTime(a.publishAt)}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function CelebrationsCard({ d }: { d: DashboardData }) {
  const list = d.celebrations!;
  return (
    <Card className="h-full">
      <CardHeader title="Birthdays and anniversaries" description="Next three weeks" />
      {list.length === 0 ? (
        <p className="px-5 pb-5 text-[13px] text-ink-500">Nothing coming up in the next three weeks.</p>
      ) : (
        <ul className="px-2 pb-2">
          {list.map((c) => {
            const inDays = daysBetween(d.today, c.date);
            return (
              <li key={`${c.employeeId}-${c.kind}`} className="flex items-center gap-3 rounded-[10px] px-3 py-2">
                <Avatar name={c.fullName} photoUrl={photo(c.photoFileId)} size={32} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13.5px] text-ink-900">{c.fullName}</p>
                  <p className="flex items-center gap-1 text-[12px] text-ink-500">
                    {c.kind === "birthday" ? <Cake className="size-3.5" aria-hidden /> : <Award className="size-3.5" aria-hidden />}
                    {c.kind === "birthday" ? "Birthday" : `${plural(c.years ?? 1, "year")} at Impetus`}
                  </p>
                </div>
                <span className="shrink-0 text-[12px] text-ink-500">{inDays === 0 ? "Today" : inDays === 1 ? "Tomorrow" : formatDate(c.date, "day")}</span>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function PeopleCard({ d }: { d: DashboardData }) {
  const p = d.people!;
  return (
    <Card className="h-full">
      <CardHeader title="People" description="Current employees" action={<CardLink href="/analytics">Analytics</CardLink>} />
      <div className="flex flex-col gap-5 px-5 pb-5">
        <div>
          <p className="mb-2 text-[12px] font-medium text-ink-500">By branch</p>
          <Distribution items={p.byBranch} />
        </div>
        <div>
          <p className="mb-2 text-[12px] font-medium text-ink-500">By department</p>
          <Distribution items={p.byDepartment} limit={5} color="#8ea5d3" />
        </div>
      </div>
    </Card>
  );
}

function TrendsCard({ d }: { d: DashboardData }) {
  const t = d.trends!;
  return (
    <Card className="h-full">
      <CardHeader title="Trends" description="Last 12 months" action={<CardLink href="/analytics">Full analytics</CardLink>} />
      <div className="grid gap-6 px-5 pb-5 md:grid-cols-2">
        <TrendChart title="Headcount" data={t.headcount} series={[{ key: "headcount", label: "Employees" }]} height={180} empty="Headcount appears once employees are added." />
        <ColumnChart
          title="Salary expenditure"
          description="Gross pay on published slips"
          data={t.salary}
          series={[{ key: "gross", label: "Gross pay" }]}
          unit="inr"
          height={180}
          empty="Appears once salary slips are published."
        />
      </div>
    </Card>
  );
}

function AwayCard({ d }: { d: DashboardData }) {
  const list = d.away!;
  return (
    <Card className="h-full">
      <CardHeader title="Away today" action={<CardLink href="/leave?view=calendar">Leave calendar</CardLink>} />
      {list.length === 0 ? (
        <p className="px-5 pb-5 text-[13px] text-ink-500">Nobody is on leave today.</p>
      ) : (
        <ul className="px-2 pb-2">
          {list.map((a) => (
            <li key={a.employeeId} className="flex items-center gap-3 rounded-[10px] px-3 py-2">
              <Avatar name={a.employeeName} photoUrl={photo(a.photoFileId)} size={30} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13.5px] text-ink-900">{a.employeeName}</p>
                <p className="text-[12px] text-ink-500">{a.typeName}</p>
              </div>
              <span className="shrink-0 text-[12px] text-ink-500">{a.endDate === d.today ? "Back tomorrow" : `Until ${formatDate(a.endDate, "day")}`}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
