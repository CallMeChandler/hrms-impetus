import * as React from "react";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { cn, initials } from "@/lib/utils";

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("rounded-[var(--radius-card)] border border-ink-200 bg-white shadow-[var(--shadow-card)]", className)}
      {...props}
    />
  );
}

export function CardHeader({
  title,
  description,
  action,
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex items-start justify-between gap-4 px-5 pb-3 pt-4", className)}>
      <div className="min-w-0">
        <h2 className="text-[14.5px] font-semibold text-ink-900">{title}</h2>
        {description && <p className="mt-0.5 text-[12.5px] text-ink-500">{description}</p>}
      </div>
      {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
    </div>
  );
}

export function PageHeader({
  title,
  description,
  actions,
  back,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  back?: { href: string; label: string };
}) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {back && (
          <Link href={back.href} className="mb-2 inline-flex items-center gap-1 text-[12.5px] text-ink-500 hover:text-navy-700">
            <ChevronLeft className="size-3.5" aria-hidden />
            {back.label}
          </Link>
        )}
        <h1 className="text-[22px] font-semibold leading-tight text-ink-900">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-[13.5px] text-ink-500">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

const tones = {
  neutral: "bg-ink-100 text-ink-700",
  navy: "bg-navy-50 text-navy-800",
  ok: "bg-ok-50 text-ok-700",
  warn: "bg-warn-50 text-warn-700",
  red: "bg-red-50 text-red-700",
  outline: "border border-ink-200 text-ink-700 bg-white",
};

export type Tone = keyof typeof tones;

export function Badge({ tone = "neutral", className, children, dot }: { tone?: Tone; className?: string; children: React.ReactNode; dot?: boolean }) {
  return (
    <span className={cn("inline-flex h-[22px] items-center gap-1.5 whitespace-nowrap rounded-full px-2 text-[12px] font-medium", tones[tone], className)}>
      {dot && <span className="size-1.5 rounded-full bg-current opacity-80" aria-hidden />}
      {children}
    </span>
  );
}

const STATUS_TONES: Record<string, Tone> = {
  active: "ok",
  approved: "ok",
  published: "ok",
  reimbursed: "ok",
  resolved: "ok",
  fulfilled: "ok",
  completed: "ok",
  present: "ok",
  sent: "ok",
  pending: "warn",
  submitted: "warn",
  clarification: "warn",
  awaiting_response: "warn",
  in_progress: "navy",
  open: "navy",
  draft: "neutral",
  notice: "warn",
  superseded: "neutral",
  cancelled: "neutral",
  closed: "neutral",
  inactive: "neutral",
  retired: "neutral",
  rejected: "red",
  voided: "red",
  revoked: "red",
  exited: "red",
  failed: "red",
  absent: "red",
};

const STATUS_LABELS: Record<string, string> = {
  clarification: "Needs clarification",
  awaiting_response: "Awaiting response",
  in_progress: "In progress",
  notice: "Serving notice",
};

export function StatusBadge({ status, label }: { status: string; label?: string }) {
  const text = label ?? STATUS_LABELS[status] ?? status.charAt(0).toUpperCase() + status.slice(1).replace(/_/g, " ");
  return (
    <Badge tone={STATUS_TONES[status] ?? "neutral"} dot>
      {text}
    </Badge>
  );
}

export function Avatar({
  name,
  photoUrl,
  size = 32,
  className,
}: {
  name: string;
  photoUrl?: string | null;
  size?: number;
  className?: string;
}) {
  const palette = ["bg-navy-100 text-navy-800", "bg-red-50 text-red-700", "bg-ink-100 text-ink-700", "bg-navy-50 text-navy-700"];
  const idx = [...name].reduce((a, c) => a + c.charCodeAt(0), 0) % palette.length;
  return (
    <span
      className={cn("inline-flex shrink-0 select-none items-center justify-center overflow-hidden rounded-full font-semibold", palette[idx], className)}
      style={{ width: size, height: size, fontSize: Math.max(10, size * 0.38) }}
      aria-hidden
    >
      {photoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photoUrl} alt="" className="size-full object-cover" />
      ) : (
        initials(name)
      )}
    </span>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("skeleton rounded-[8px]", className)} aria-hidden />;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: React.ReactNode;
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center px-6 py-12 text-center", className)}>
      {icon && <div className="mb-3 flex size-11 items-center justify-center rounded-full bg-ink-100 text-ink-500 [&_svg]:size-5">{icon}</div>}
      <p className="text-[14px] font-medium text-ink-900">{title}</p>
      {description && <p className="mt-1 max-w-sm text-[13px] text-ink-500">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Stat({
  label,
  value,
  sub,
  href,
  tone,
}: {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  href?: string;
  tone?: "default" | "attention";
}) {
  const inner = (
    <>
      <p className="text-[12.5px] font-medium text-ink-500">{label}</p>
      <p className={cn("tnum mt-1.5 text-[24px] font-semibold leading-none", tone === "attention" ? "text-red-600" : "text-ink-900")}>{value}</p>
      {sub && <p className="mt-2 text-[12px] text-ink-500">{sub}</p>}
    </>
  );
  const cls = "block rounded-[var(--radius-card)] border border-ink-200 bg-white px-4 py-3.5 shadow-[var(--shadow-card)]";
  return href ? (
    <Link href={href} className={cn(cls, "transition-colors hover:border-ink-300")}>
      {inner}
    </Link>
  ) : (
    <div className={cls}>{inner}</div>
  );
}

export function DefinitionList({ items, columns = 2 }: { items: { label: string; value: React.ReactNode }[]; columns?: 1 | 2 | 3 }) {
  const cols = { 1: "", 2: "sm:grid-cols-2", 3: "sm:grid-cols-2 lg:grid-cols-3" };
  return (
    <dl className={cn("grid gap-x-8 gap-y-4", cols[columns])}>
      {items.map((it) => (
        <div key={it.label} className="min-w-0">
          <dt className="text-[12px] font-medium text-ink-500">{it.label}</dt>
          <dd className="mt-0.5 break-words text-[13.5px] text-ink-900">{it.value || <span className="text-ink-400">Not added</span>}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Notice({ tone = "navy", title, children, action }: { tone?: "navy" | "warn" | "red" | "ok"; title?: string; children: React.ReactNode; action?: React.ReactNode }) {
  const t = {
    navy: "border-navy-100 bg-navy-50 text-navy-900",
    warn: "border-[#fde5c4] bg-warn-50 text-warn-700",
    red: "border-red-100 bg-red-50 text-red-700",
    ok: "border-[#cfeedd] bg-ok-50 text-ok-700",
  };
  return (
    <div className={cn("flex flex-col gap-3 rounded-[12px] border px-4 py-3 text-[13px] sm:flex-row sm:items-center sm:justify-between", t[tone])} role="status">
      <div>
        {title && <p className="font-semibold">{title}</p>}
        <div className={cn(title && "mt-0.5", "leading-relaxed opacity-90")}>{children}</div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}
