"use client";
import * as React from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from "recharts";
import { Table2, ChartColumn } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Chart palette, validated for colour-blind separation on white (scripts/validate_palette.js):
 * brand blue, brand red, aqua, amber. Amber is below 3:1 against white, so every chart has a
 * tooltip and a table view.
 */
export const SERIES = ["#2c5bc4", "#ed1c24", "#00a888", "#f2a600"] as const;
const GRID = "#e2e7ef";
const AXIS = "#6b7588";

export type Series = { key: string; label: string; color?: string };
type Row = Record<string, string | number>;

const compact = new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 1 });
const full = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });

export function formatValue(v: number, unit?: "inr" | "days" | "count" | "percent") {
  if (unit === "inr") return `₹${full.format(v)}`;
  if (unit === "percent") return `${v}%`;
  if (unit === "days") return `${full.format(v)} ${v === 1 ? "day" : "days"}`;
  return full.format(v);
}

function axisTick(unit?: "inr" | "days" | "count" | "percent") {
  return (v: number) => (unit === "inr" ? `₹${compact.format(v)}` : compact.format(v));
}

function ChartTooltip({ active, payload, label, unit, series }: TooltipContentProps<number, string> & { unit?: "inr" | "days" | "count" | "percent"; series: Series[] }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="min-w-[150px] rounded-[10px] border border-ink-200 bg-white px-3 py-2 text-[12.5px] shadow-[var(--shadow-pop)]">
      <p className="mb-1 font-medium text-ink-900">{label}</p>
      {series.map((s, i) => {
        const p = payload.find((x) => x.dataKey === s.key);
        if (!p) return null;
        return (
          <div key={s.key} className="flex items-center justify-between gap-4 py-0.5">
            <span className="flex items-center gap-1.5 text-ink-600">
              <span className="size-2 rounded-[2px]" style={{ background: s.color ?? SERIES[i % SERIES.length] }} aria-hidden />
              {s.label}
            </span>
            <span className="tnum font-medium text-ink-900">{formatValue(Number(p.value ?? 0), unit)}</span>
          </div>
        );
      })}
    </div>
  );
}

function Legend({ series }: { series: Series[] }) {
  if (series.length < 2) return null;
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-ink-600">
      {series.map((s, i) => (
        <span key={s.key} className="inline-flex items-center gap-1.5">
          <span className="size-2 rounded-[2px]" style={{ background: s.color ?? SERIES[i % SERIES.length] }} aria-hidden />
          {s.label}
        </span>
      ))}
    </div>
  );
}

function DataTable({ data, xKey, series, unit }: { data: Row[]; xKey: string; series: Series[]; unit?: "inr" | "days" | "count" | "percent" }) {
  return (
    <div className="max-h-[260px] overflow-auto scrollbar-thin">
      <table className="w-full text-[12.5px]">
        <thead className="sticky top-0 bg-white">
          <tr className="border-b border-ink-200 text-left text-ink-500">
            <th className="py-1.5 pr-3 font-medium">{xKey === "month" ? "Month" : "Item"}</th>
            {series.map((s) => (
              <th key={s.key} className="py-1.5 pl-3 text-right font-medium">
                {s.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.map((r) => (
            <tr key={String(r[xKey])} className="border-b border-ink-100 last:border-0">
              <td className="py-1.5 pr-3 text-ink-700">{r[xKey]}</td>
              {series.map((s) => (
                <td key={s.key} className="tnum py-1.5 pl-3 text-right text-ink-900">
                  {formatValue(Number(r[s.key] ?? 0), unit)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Wraps a chart with its legend and a chart/table switch. */
export function ChartFrame({
  title,
  description,
  data,
  xKey = "month",
  series,
  unit,
  height = 220,
  children,
  empty,
  className,
}: {
  title?: string;
  description?: string;
  data: Row[];
  xKey?: string;
  series: Series[];
  unit?: "inr" | "days" | "count" | "percent";
  height?: number;
  children: React.ReactNode;
  empty?: string;
  className?: string;
}) {
  const [table, setTable] = React.useState(false);
  const hasData = data.some((r) => series.some((s) => Number(r[s.key] ?? 0) !== 0));
  return (
    <div className={cn("flex flex-col gap-3", className)}>
      {(title || series.length > 1) && (
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            {title && <h3 className="text-[13.5px] font-semibold text-ink-900">{title}</h3>}
            {description && <p className="mt-0.5 text-[12px] text-ink-500">{description}</p>}
          </div>
          {hasData && (
            <button
              type="button"
              onClick={() => setTable((t) => !t)}
              className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-[8px] px-2 text-[12px] text-ink-500 transition-colors hover:bg-ink-100 hover:text-ink-800"
              aria-pressed={table}
            >
              {table ? <ChartColumn className="size-3.5" /> : <Table2 className="size-3.5" />}
              {table ? "Chart" : "Table"}
            </button>
          )}
        </div>
      )}
      {!hasData ? (
        <div className="flex items-center justify-center rounded-[10px] border border-dashed border-ink-200 text-center text-[12.5px] text-ink-500" style={{ height }}>
          <p className="max-w-[240px] px-4">{empty ?? "Nothing recorded for this period yet."}</p>
        </div>
      ) : table ? (
        <DataTable data={data} xKey={xKey} series={series} unit={unit} />
      ) : (
        <>
          <div style={{ height }} className="-ml-2">
            {children}
          </div>
          <Legend series={series} />
        </>
      )}
    </div>
  );
}

export function TrendChart({
  data,
  series,
  unit,
  height = 220,
  title,
  description,
  empty,
  stacked,
}: {
  data: Row[];
  series: Series[];
  unit?: "inr" | "days" | "count" | "percent";
  height?: number;
  title?: string;
  description?: string;
  empty?: string;
  stacked?: boolean;
}) {
  const id = React.useId().replace(/:/g, "");
  return (
    <ChartFrame title={title} description={description} data={data} series={series} unit={unit} height={height} empty={empty}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <defs>
            {series.map((s, i) => (
              <linearGradient key={s.key} id={`${id}-${i}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={s.color ?? SERIES[i]} stopOpacity={0.16} />
                <stop offset="100%" stopColor={s.color ?? SERIES[i]} stopOpacity={0} />
              </linearGradient>
            ))}
          </defs>
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis dataKey="month" tickLine={false} axisLine={false} tick={{ fill: AXIS, fontSize: 11.5 }} interval="preserveStartEnd" minTickGap={16} />
          <YAxis tickLine={false} axisLine={false} tick={{ fill: AXIS, fontSize: 11.5 }} width={52} tickFormatter={axisTick(unit)} allowDecimals={false} />
          <Tooltip cursor={{ stroke: "#9aa4b6", strokeWidth: 1 }} content={(p) => <ChartTooltip {...(p as TooltipContentProps<number, string>)} unit={unit} series={series} />} />
          {series.map((s, i) => (
            <Area
              key={s.key}
              type="monotone"
              dataKey={s.key}
              name={s.label}
              stackId={stacked ? "a" : undefined}
              stroke={s.color ?? SERIES[i]}
              strokeWidth={2}
              fill={`url(#${id}-${i})`}
              dot={false}
              activeDot={{ r: 4, strokeWidth: 2, stroke: "#fff" }}
              isAnimationActive={false}
            />
          ))}
        </AreaChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}

export function ColumnChart({
  data,
  series,
  unit,
  height = 220,
  title,
  description,
  empty,
  stacked,
}: {
  data: Row[];
  series: Series[];
  unit?: "inr" | "days" | "count" | "percent";
  height?: number;
  title?: string;
  description?: string;
  empty?: string;
  stacked?: boolean;
}) {
  return (
    <ChartFrame title={title} description={description} data={data} series={series} unit={unit} height={height} empty={empty}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barCategoryGap="28%" barGap={2}>
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis dataKey="month" tickLine={false} axisLine={false} tick={{ fill: AXIS, fontSize: 11.5 }} interval="preserveStartEnd" minTickGap={12} />
          <YAxis tickLine={false} axisLine={false} tick={{ fill: AXIS, fontSize: 11.5 }} width={52} tickFormatter={axisTick(unit)} allowDecimals={false} />
          <Tooltip cursor={{ fill: "#eef1f6", opacity: 0.6 }} content={(p) => <ChartTooltip {...(p as TooltipContentProps<number, string>)} unit={unit} series={series} />} />
          {series.map((s, i) => (
            <Bar
              key={s.key}
              dataKey={s.key}
              name={s.label}
              stackId={stacked ? "a" : undefined}
              fill={s.color ?? SERIES[i]}
              stroke="#fff"
              strokeWidth={stacked ? 1 : 0}
              radius={stacked ? (i === series.length - 1 ? [4, 4, 0, 0] : 0) : [4, 4, 0, 0]}
              maxBarSize={28}
              isAnimationActive={false}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}

/** Ranked horizontal bars for distributions (branches, departments, categories). Labelled directly. */
export function Distribution({
  items,
  unit,
  color = SERIES[0],
  limit = 8,
  empty,
}: {
  items: { name: string; value: number; color?: string }[];
  unit?: "inr" | "days" | "count" | "percent";
  color?: string;
  limit?: number;
  empty?: string;
}) {
  const sorted = [...items].sort((a, b) => b.value - a.value);
  const shown = sorted.slice(0, limit);
  const rest = sorted.slice(limit);
  if (rest.length) shown.push({ name: `Other (${rest.length})`, value: rest.reduce((a, r) => a + r.value, 0), color: "#9aa4b6" });
  const max = Math.max(1, ...shown.map((s) => s.value));
  const total = shown.reduce((a, s) => a + s.value, 0);
  if (!total) return <p className="py-6 text-center text-[12.5px] text-ink-500">{empty ?? "Nothing to show yet."}</p>;
  return (
    <ul className="flex flex-col gap-2.5">
      {shown.map((s) => (
        <li key={s.name} className="group" title={`${s.name}: ${formatValue(s.value, unit)}`}>
          <div className="mb-1 flex items-baseline justify-between gap-3 text-[12.5px]">
            <span className="truncate text-ink-700">{s.name}</span>
            <span className="tnum shrink-0 font-medium text-ink-900">
              {formatValue(s.value, unit)}
              <span className="ml-1.5 font-normal text-ink-400">{Math.round((s.value / total) * 100)}%</span>
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-ink-100">
            <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${(s.value / max) * 100}%`, background: s.color ?? color }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
