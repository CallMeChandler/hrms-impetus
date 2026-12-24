"use client";
import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Input, Select } from "@/components/ui/form";
import { Button } from "@/components/ui/button";

export function Filters({ range, from, to, branchId, departmentId, branches, departments }: { range: string; from: string; to: string; branchId: string | null; departmentId: string | null; branches: { id: string; name: string }[]; departments: { id: string; name: string }[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [cf, setCf] = React.useState(from);
  const [ct, setCt] = React.useState(to);
  const [custom, setCustom] = React.useState(range === "custom");
  const go = (patch: Record<string, string | null>) => {
    const q = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v) q.set(k, v);
      else q.delete(k);
    }
    router.push(`${pathname}?${q}`, { scroll: false });
  };
  return (
    <div className="mb-5 flex flex-wrap items-end gap-2">
      <Select
        aria-label="Period"
        className="h-9 w-[170px] text-[13px]"
        value={custom ? "custom" : range}
        onChange={(e) => {
          const v = e.target.value;
          if (v === "custom") setCustom(true);
          else {
            setCustom(false);
            go({ range: v === "12m" ? null : v, from: null, to: null });
          }
        }}
      >
        <option value="12m">Last 12 months</option>
        <option value="this-month">This month</option>
        <option value="this-year">This year</option>
        <option value="last-year">Last year</option>
        <option value="custom">Custom dates</option>
      </Select>
      {custom && (
        <>
          <Input type="date" aria-label="From" className="h-9 w-[150px] text-[13px]" value={cf} max={ct} onChange={(e) => setCf(e.target.value)} />
          <Input type="date" aria-label="To" className="h-9 w-[150px] text-[13px]" value={ct} min={cf} onChange={(e) => setCt(e.target.value)} />
          <Button size="sm" className="h-9" disabled={!cf || !ct || cf > ct} onClick={() => go({ range: "custom", from: cf, to: ct })}>
            Apply
          </Button>
        </>
      )}
      {branches.length > 1 && (
        <Select aria-label="Office" className="h-9 w-[150px] text-[13px]" value={branchId ?? ""} onChange={(e) => go({ branch: e.target.value || null })}>
          <option value="">All offices</option>
          {branches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </Select>
      )}
      {departments.length > 0 && (
        <Select aria-label="Department" className="h-9 w-[180px] text-[13px]" value={departmentId ?? ""} onChange={(e) => go({ department: e.target.value || null })}>
          <option value="">All departments</option>
          {departments.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </Select>
      )}
    </div>
  );
}
