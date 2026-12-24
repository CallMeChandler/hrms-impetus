"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, ChevronsUpDown, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";

export type Column<T> = {
  key: string;
  header: React.ReactNode;
  /** Value used for sorting and search. */
  value?: (row: T) => string | number | null | undefined;
  cell: (row: T) => React.ReactNode;
  sortable?: boolean;
  align?: "left" | "right";
  className?: string;
  /** Hide below this breakpoint. */
  hideBelow?: "sm" | "md" | "lg";
};

export type Filter<T> = {
  key: string;
  label: string;
  options: { value: string; label: string }[];
  match: (row: T, value: string) => boolean;
  /** Applied when nothing is selected (e.g. hide people who have left). */
  whenEmpty?: (row: T) => boolean;
};

const HIDE = { sm: "hidden sm:table-cell", md: "hidden md:table-cell", lg: "hidden lg:table-cell" };

export function DataTable<T>({
  rows,
  columns,
  rowKey,
  onRowClick,
  rowHref,
  searchPlaceholder = "Search",
  filters = [],
  empty,
  toolbar,
  initialSort,
  pageSize = 50,
  searchable = true,
}: {
  rows: T[];
  columns: Column<T>[];
  rowKey: (row: T) => string;
  onRowClick?: (row: T) => void;
  rowHref?: (row: T) => string;
  searchPlaceholder?: string;
  filters?: Filter<T>[];
  empty?: React.ReactNode;
  toolbar?: React.ReactNode;
  initialSort?: { key: string; dir: "asc" | "desc" };
  pageSize?: number;
  searchable?: boolean;
}) {
  const router = useRouter();
  const [q, setQ] = React.useState("");
  const [sort, setSort] = React.useState(initialSort ?? null);
  const [active, setActive] = React.useState<Record<string, string>>({});
  const [limit, setLimit] = React.useState(pageSize);

  const filtered = React.useMemo(() => {
    const term = q.trim().toLowerCase();
    let out = rows.filter((r) => filters.every((f) => (active[f.key] ? f.match(r, active[f.key]) : (f.whenEmpty?.(r) ?? true))));
    if (term) {
      out = out.filter((r) =>
        columns.some((c) => {
          const v = c.value?.(r);
          return v !== null && v !== undefined && String(v).toLowerCase().includes(term);
        }),
      );
    }
    if (sort) {
      const col = columns.find((c) => c.key === sort.key);
      if (col?.value) {
        out = [...out].sort((a, b) => {
          const va = col.value!(a);
          const vb = col.value!(b);
          if (va === vb) return 0;
          if (va === null || va === undefined || va === "") return 1;
          if (vb === null || vb === undefined || vb === "") return -1;
          const cmp = typeof va === "number" && typeof vb === "number" ? va - vb : String(va).localeCompare(String(vb), undefined, { numeric: true });
          return sort.dir === "asc" ? cmp : -cmp;
        });
      }
    }
    return out;
  }, [rows, q, sort, active, columns, filters]);

  const shown = filtered.slice(0, limit);
  const anyFilter = q || Object.values(active).some(Boolean);

  return (
    <div className="flex flex-col">
      {(searchable || filters.length > 0 || toolbar) && (
        <div className="flex flex-col gap-2 border-b border-ink-100 px-4 py-3 sm:flex-row sm:items-center">
          {searchable && (
            <label className="relative flex min-w-0 flex-1 items-center sm:max-w-xs">
              <Search className="pointer-events-none absolute left-2.5 size-4 text-ink-400" aria-hidden />
              <input
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setLimit(pageSize);
                }}
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder}
                className="h-9 w-full rounded-[var(--radius-control)] border border-ink-200 bg-white pl-8 pr-8 text-[13.5px] text-ink-900 placeholder:text-ink-400 focus:border-navy-400 focus:outline-none focus:ring-3 focus:ring-navy-100"
              />
              {q && (
                <button type="button" onClick={() => setQ("")} className="absolute right-2 rounded p-0.5 text-ink-400 hover:text-ink-700" aria-label="Clear search">
                  <X className="size-3.5" />
                </button>
              )}
            </label>
          )}
          {filters.map((f) => (
            <select
              key={f.key}
              value={active[f.key] ?? ""}
              onChange={(e) => setActive((a) => ({ ...a, [f.key]: e.target.value }))}
              aria-label={f.label}
              className={cn(
                "h-9 rounded-[var(--radius-control)] border bg-white pl-2.5 pr-7 text-[13px] focus:border-navy-400 focus:outline-none focus:ring-3 focus:ring-navy-100",
                active[f.key] ? "border-navy-300 text-navy-900" : "border-ink-200 text-ink-700",
              )}
            >
              <option value="">{f.label}</option>
              {f.options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          ))}
          {anyFilter && (
            <button
              type="button"
              onClick={() => {
                setQ("");
                setActive({});
              }}
              className="h-9 rounded-[8px] px-2 text-[12.5px] text-ink-500 hover:text-ink-800"
            >
              Clear
            </button>
          )}
          {toolbar && <div className="flex items-center gap-2 sm:ml-auto">{toolbar}</div>}
        </div>
      )}
      <div className="overflow-x-auto scrollbar-thin">
        <table className="w-full border-collapse text-left text-[13.5px]">
          <thead>
            <tr className="border-b border-ink-100">
              {columns.map((c) => {
                const sorted = sort?.key === c.key ? sort.dir : null;
                return (
                  <th
                    key={c.key}
                    scope="col"
                    aria-sort={sorted ? (sorted === "asc" ? "ascending" : "descending") : undefined}
                    className={cn("whitespace-nowrap px-4 py-2.5 text-[12px] font-medium text-ink-500", c.align === "right" && "text-right", c.hideBelow && HIDE[c.hideBelow], c.className)}
                  >
                    {c.sortable && c.value ? (
                      <button
                        type="button"
                        onClick={() => setSort((s) => (s?.key === c.key ? (s.dir === "asc" ? { key: c.key, dir: "desc" } : null) : { key: c.key, dir: "asc" }))}
                        className={cn("-mx-1 inline-flex items-center gap-1 rounded px-1 hover:text-ink-800", sorted && "text-ink-800")}
                      >
                        {c.header}
                        {sorted === "asc" ? <ArrowUp className="size-3" /> : sorted === "desc" ? <ArrowDown className="size-3" /> : <ChevronsUpDown className="size-3 opacity-40" />}
                      </button>
                    ) : (
                      c.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => {
              const href = rowHref?.(r);
              const clickable = Boolean(href || onRowClick);
              return (
                <tr
                  key={rowKey(r)}
                  onClick={clickable ? (e) => {
                    if ((e.target as HTMLElement).closest("a,button,input,select,label")) return;
                    if (href) router.push(href);
                    else onRowClick?.(r);
                  } : undefined}
                  className={cn("border-b border-ink-100 last:border-0", clickable && "cursor-pointer transition-colors hover:bg-ink-25")}
                >
                  {columns.map((c) => (
                    <td key={c.key} className={cn("px-4 py-2.5 align-middle text-ink-800", c.align === "right" && "text-right", c.hideBelow && HIDE[c.hideBelow], c.className)}>
                      {c.cell(r)}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
        {filtered.length === 0 && (
          <div className="px-6 py-12 text-center text-[13.5px] text-ink-500">{anyFilter ? "Nothing matches these filters." : (empty ?? "Nothing here yet.")}</div>
        )}
      </div>
      {filtered.length > shown.length && (
        <div className="flex items-center justify-center border-t border-ink-100 py-3">
          <button type="button" onClick={() => setLimit((l) => l + pageSize)} className="rounded-[8px] px-3 py-1.5 text-[13px] font-medium text-navy-700 hover:bg-navy-50">
            Show more ({filtered.length - shown.length} left)
          </button>
        </div>
      )}
      {filtered.length > 0 && <p className="sr-only" aria-live="polite">{`${filtered.length} results`}</p>}
    </div>
  );
}
