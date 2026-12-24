"use client";
import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight, Pencil, TriangleAlert } from "lucide-react";
import { Card } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/menu";
import { MONTHS, WEEKDAYS_SHORT, daysInMonth, formatDate, isoDate, weekdayOf } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { HolidayDialog, type HolidayEdit } from "./holiday-manage";

type H = { id: string; date: string; name: string; type: string | null; description: string | null; reviewNote: string | null; branchIds: string[] };
type B = { id: string; name: string; code: string };

function typeTone(t: string | null) {
  const s = (t ?? "").toLowerCase();
  if (s.includes("restricted") || s.includes("optional")) return "restricted";
  return "gazetted";
}

export function HolidayCalendar({
  holidays,
  branches,
  branchId,
  ownBranchId,
  year,
  years,
  view,
  month,
  today,
  canManage,
}: {
  holidays: H[];
  branches: B[];
  branchId: string | null;
  ownBranchId: string | null;
  year: number;
  years: number[];
  view: "month" | "year" | "list";
  month: number;
  today: string;
  canManage: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [edit, setEdit] = React.useState<HolidayEdit | null>(null);
  const go = (patch: Record<string, string | null>) => {
    const q = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) q.delete(k);
      else q.set(k, v);
    }
    router.replace(`${pathname}?${q}`, { scroll: false });
  };
  const shown = branchId ? holidays.filter((h) => h.branchIds.includes(branchId)) : holidays;
  const byDate = new Map<string, H[]>();
  for (const h of shown) byDate.set(h.date, [...(byDate.get(h.date) ?? []), h]);
  const branchNames = (ids: string[]) => (ids.length >= branches.length ? "Both offices" : branches.filter((b) => ids.includes(b.id)).map((b) => b.name).join(", "));
  const openEdit = canManage
    ? (h: H) => setEdit({ id: h.id, date: h.date, name: h.name, type: h.type ?? "", description: h.description ?? "", branchIds: h.branchIds })
    : undefined;

  const branchTabs = [...branches.map((b) => ({ id: b.id, label: b.name })), { id: "all", label: "Both" }];
  const activeBranch = branchId ?? "all";

  return (
    <>
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="inline-flex w-fit gap-0.5 rounded-[12px] bg-ink-100 p-0.5" role="tablist" aria-label="Office">
          {branchTabs.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={activeBranch === t.id}
              onClick={() => go({ branch: t.id === ownBranchId ? null : t.id })}
              className={cn(
                "h-8 rounded-[10px] px-3.5 text-[13px] font-medium transition-colors",
                activeBranch === t.id ? "bg-white text-ink-900 shadow-[var(--shadow-card)]" : "text-ink-600 hover:text-ink-900",
              )}
            >
              {t.label}
              {t.id === ownBranchId && <span className="ml-1 text-ink-400">(yours)</span>}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex gap-0.5 rounded-[12px] bg-ink-100 p-0.5" role="tablist" aria-label="View">
            {(["month", "year", "list"] as const).map((v) => (
              <button
                key={v}
                role="tab"
                aria-selected={view === v}
                onClick={() => go({ view: v === "month" ? null : v })}
                className={cn("h-8 rounded-[10px] px-3 text-[13px] font-medium capitalize transition-colors", view === v ? "bg-white text-ink-900 shadow-[var(--shadow-card)]" : "text-ink-600 hover:text-ink-900")}
              >
                {v}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="icon-sm" aria-label="Previous" onClick={() => (view === "month" ? (month === 1 ? go({ year: String(year - 1), month: "12" }) : go({ month: String(month - 1) })) : go({ year: String(year - 1) }))}>
              <ChevronLeft />
            </Button>
            <select
              value={year}
              onChange={(e) => go({ year: e.target.value, month: null })}
              aria-label="Year"
              className="h-8 rounded-[8px] border border-ink-200 bg-white px-2 text-[13px] font-medium text-ink-800"
            >
              {[...new Set([...years, year - 1, year + 1])].sort().map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
            <Button variant="ghost" size="icon-sm" aria-label="Next" onClick={() => (view === "month" ? (month === 12 ? go({ year: String(year + 1), month: "1" }) : go({ month: String(month + 1) })) : go({ year: String(year + 1) }))}>
              <ChevronRight />
            </Button>
          </div>
        </div>
      </div>

      {shown.length === 0 && (
        <Card className="mb-4 px-5 py-4 text-[13.5px] text-ink-600">
          No holidays are listed for {year}
          {branchId ? ` at the ${branches.find((b) => b.id === branchId)?.name} office` : ""} yet.
          {canManage ? " Add them one by one or import the yearly list from Excel." : ""}
        </Card>
      )}

      {view === "month" && <MonthGrid year={year} month={month} byDate={byDate} today={today} onPick={openEdit} branchNames={branchNames} />}
      {view === "year" && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {MONTHS.map((_, i) => (
            <MiniMonth key={i} year={year} month={i + 1} byDate={byDate} today={today} onOpen={() => go({ view: null, month: String(i + 1) })} />
          ))}
        </div>
      )}
      {view === "list" && <ListView holidays={shown} today={today} branchNames={branchNames} onPick={openEdit} />}

      <Legend />
      {edit && <HolidayDialog branches={branches} initial={edit} open onOpenChange={(o) => !o && setEdit(null)} />}
    </>
  );
}

function Legend() {
  return (
    <div className="mt-4 flex flex-wrap gap-4 text-[12px] text-ink-500">
      <span className="inline-flex items-center gap-1.5">
        <span className="size-2.5 rounded-[3px] bg-red-500" aria-hidden />
        Gazetted holiday
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="size-2.5 rounded-[3px] border border-navy-400 bg-navy-50" aria-hidden />
        Restricted holiday
      </span>
    </div>
  );
}

function MonthGrid({
  year,
  month,
  byDate,
  today,
  onPick,
  branchNames,
}: {
  year: number;
  month: number;
  byDate: Map<string, H[]>;
  today: string;
  onPick?: (h: H) => void;
  branchNames: (ids: string[]) => string;
}) {
  const first = weekdayOf(isoDate(year, month, 1));
  const days = daysInMonth(year, month);
  const cells: (string | null)[] = [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => isoDate(year, month, i + 1))];
  while (cells.length % 7) cells.push(null);
  const monthHolidays = [...byDate.entries()].filter(([d]) => d.startsWith(`${year}-${String(month).padStart(2, "0")}`)).flatMap(([, hs]) => hs);
  return (
    <Card className="overflow-hidden">
      <div className="flex items-baseline justify-between border-b border-ink-100 px-5 py-3.5">
        <h2 className="text-[15px] font-semibold text-ink-900">
          {MONTHS[month - 1]} {year}
        </h2>
        <p className="text-[12.5px] text-ink-500">{monthHolidays.length ? `${monthHolidays.length} ${monthHolidays.length === 1 ? "holiday" : "holidays"}` : "No holidays"}</p>
      </div>
      <div className="grid grid-cols-7 border-b border-ink-100 bg-ink-25 text-center text-[11.5px] font-medium text-ink-500">
        {WEEKDAYS_SHORT.map((d) => (
          <div key={d} className="py-2">
            {d}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {cells.map((d, i) => {
          const hs = d ? (byDate.get(d) ?? []) : [];
          const weekend = i % 7 === 0;
          return (
            <div key={i} className={cn("min-h-[72px] border-b border-r border-ink-100 p-1.5 sm:min-h-[96px] sm:p-2 [&:nth-child(7n)]:border-r-0", !d && "bg-ink-25", weekend && d && "bg-ink-25/60")}>
              {d && (
                <>
                  <span className={cn("tnum inline-flex size-6 items-center justify-center rounded-full text-[12px]", d === today ? "bg-navy-900 font-semibold text-white" : "text-ink-600")}>{Number(d.slice(8))}</span>
                  <div className="mt-1 flex flex-col gap-1">
                    {hs.map((h) => {
                      const restricted = typeTone(h.type) === "restricted";
                      const chip = (
                        <button
                          type="button"
                          onClick={onPick ? () => onPick(h) : undefined}
                          className={cn(
                            "w-full truncate rounded-[6px] px-1.5 py-0.5 text-left text-[11px] font-medium leading-tight sm:text-[11.5px]",
                            restricted ? "border border-navy-200 bg-navy-50 text-navy-800" : "bg-red-500 text-white",
                            onPick ? "cursor-pointer" : "cursor-default",
                          )}
                        >
                          {h.name}
                        </button>
                      );
                      return (
                        <Tooltip key={h.id} content={`${h.name}. ${h.type ?? "Holiday"}, ${branchNames(h.branchIds)}${h.reviewNote ? `. ${h.reviewNote}` : ""}`}>
                          {chip}
                        </Tooltip>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function MiniMonth({ year, month, byDate, today, onOpen }: { year: number; month: number; byDate: Map<string, H[]>; today: string; onOpen: () => void }) {
  const first = weekdayOf(isoDate(year, month, 1));
  const days = daysInMonth(year, month);
  const list = [...byDate.entries()].filter(([d]) => d.startsWith(`${year}-${String(month).padStart(2, "0")}`));
  return (
    <Card className="p-4">
      <button type="button" onClick={onOpen} className="mb-2 text-[13.5px] font-semibold text-ink-900 hover:text-navy-700">
        {MONTHS[month - 1]}
      </button>
      <div className="grid grid-cols-7 gap-y-0.5 text-center text-[11px]">
        {WEEKDAYS_SHORT.map((d) => (
          <span key={d} className="pb-1 text-ink-400">
            {d[0]}
          </span>
        ))}
        {Array.from({ length: first }).map((_, i) => (
          <span key={`e${i}`} />
        ))}
        {Array.from({ length: days }, (_, i) => {
          const d = isoDate(year, month, i + 1);
          const hs = byDate.get(d);
          const restricted = hs && hs.every((h) => typeTone(h.type) === "restricted");
          return (
            <span
              key={d}
              title={hs?.map((h) => h.name).join(", ")}
              className={cn(
                "tnum mx-auto inline-flex size-6 items-center justify-center rounded-full",
                hs ? (restricted ? "border border-navy-300 bg-navy-50 font-semibold text-navy-800" : "bg-red-500 font-semibold text-white") : d === today ? "font-semibold text-navy-900 ring-1 ring-navy-900" : "text-ink-600",
              )}
            >
              {i + 1}
            </span>
          );
        })}
      </div>
      <ul className="mt-3 flex min-h-[20px] flex-col gap-1 border-t border-ink-100 pt-2 text-[12px]">
        {list.length === 0 ? (
          <li className="text-ink-400">No holidays</li>
        ) : (
          list.flatMap(([d, hs]) =>
            hs.map((h) => (
              <li key={h.id} className="flex gap-2">
                <span className="tnum w-5 shrink-0 text-right text-ink-500">{Number(d.slice(8))}</span>
                <span className="truncate text-ink-800">{h.name}</span>
              </li>
            )),
          )
        )}
      </ul>
    </Card>
  );
}

function ListView({ holidays, today, branchNames, onPick }: { holidays: H[]; today: string; branchNames: (ids: string[]) => string; onPick?: (h: H) => void }) {
  return (
    <Card className="overflow-hidden">
      <div className="overflow-x-auto scrollbar-thin">
        <table className="w-full text-[13.5px]">
          <thead>
            <tr className="border-b border-ink-100 text-left text-[12px] text-ink-500">
              <th className="px-5 py-2.5 font-medium">Date</th>
              <th className="px-5 py-2.5 font-medium">Day</th>
              <th className="px-5 py-2.5 font-medium">Holiday</th>
              <th className="hidden px-5 py-2.5 font-medium sm:table-cell">Type</th>
              <th className="hidden px-5 py-2.5 font-medium md:table-cell">Offices</th>
              {onPick && <th className="w-10" />}
            </tr>
          </thead>
          <tbody>
            {holidays.map((h) => (
              <tr key={h.id} className={cn("border-b border-ink-100 last:border-0", h.date < today && "text-ink-400")}>
                <td className="tnum whitespace-nowrap px-5 py-3">{formatDate(h.date)}</td>
                <td className="px-5 py-3">{WEEKDAYS_SHORT[weekdayOf(h.date)]}</td>
                <td className="px-5 py-3">
                  <span className={cn("font-medium", h.date < today ? "text-ink-500" : "text-ink-900")}>{h.name}</span>
                  {h.description && <p className="text-[12px] text-ink-500">{h.description}</p>}
                  {h.reviewNote && onPick && (
                    <p className="mt-0.5 flex items-start gap-1 text-[12px] text-warn-700">
                      <TriangleAlert className="mt-0.5 size-3 shrink-0" aria-hidden />
                      {h.reviewNote}
                    </p>
                  )}
                </td>
                <td className="hidden px-5 py-3 sm:table-cell">{h.type}</td>
                <td className="hidden px-5 py-3 md:table-cell">{branchNames(h.branchIds)}</td>
                {onPick && (
                  <td className="px-2 py-3">
                    <Button variant="ghost" size="icon-sm" aria-label={`Edit ${h.name}`} onClick={() => onPick(h)}>
                      <Pencil />
                    </Button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
