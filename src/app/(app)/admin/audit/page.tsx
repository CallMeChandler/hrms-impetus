import Link from "next/link";
import { notFound } from "next/navigation";
import { and, desc, gte, ilike, inArray, lt, or, sql } from "drizzle-orm";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { can } from "@/server/auth/context";
import { auditLogs } from "@/server/db/schema";
import { Card, EmptyState, PageHeader } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form";
import { addDays, formatDateTime, isValidISODate } from "@/lib/dates";
import { History } from "lucide-react";

export const metadata = { title: "Audit log" };

const PAGE = 100;

const AREAS: Record<string, { label: string; types: string[] }> = {
  access: { label: "Accounts, roles and sign-in", types: ["user", "role", "auth", "session"] },
  employees: { label: "Employees", types: ["employee", "custom_field", "custom_field_section", "checklist_template"] },
  salary: { label: "Salary slips", types: ["salary_slip", "salary_template"] },
  official: { label: "Stamp and signature", types: ["official_asset"] },
  documents: { label: "Documents", types: ["issued_document", "document_template", "document_request", "library_document"] },
  time: { label: "Leave, attendance and holidays", types: ["leave_request", "leave_type", "attendance", "attendance_correction", "holiday"] },
  expenses: { label: "Expenses", types: ["expense_claim", "expense_category"] },
  helpdesk: { label: "Helpdesk", types: ["ticket"] },
  company: { label: "Company settings", types: ["settings", "branch", "announcement"] },
};

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ q?: string; area?: string; from?: string; to?: string; page?: string }> }) {
  const sp = await searchParams;
  const ctx = await requireContext();
  if (!can(ctx, "audit.view")) notFound();
  const db = await getDb();
  const page = Math.max(1, Math.min(1000, Number(sp.page) || 1));
  const q = (sp.q ?? "").trim().slice(0, 80).replace(/[%_]/g, "");
  const where = and(
    q ? or(ilike(auditLogs.summary, `%${q}%`), ilike(auditLogs.actorEmail, `%${q}%`), ilike(auditLogs.action, `%${q}%`)) : undefined,
    sp.area && sp.area in AREAS ? inArray(auditLogs.entityType, AREAS[sp.area].types) : undefined,
    sp.from && isValidISODate(sp.from) ? gte(auditLogs.createdAt, new Date(`${sp.from}T00:00:00+05:30`)) : undefined,
    sp.to && isValidISODate(sp.to) ? lt(auditLogs.createdAt, new Date(`${addDays(sp.to, 1)}T00:00:00+05:30`)) : undefined,
  );
  const [rows, [{ n }]] = await Promise.all([
    db.select().from(auditLogs).where(where).orderBy(desc(auditLogs.createdAt)).limit(PAGE).offset((page - 1) * PAGE),
    db.select({ n: sql<number>`count(*)::int` }).from(auditLogs).where(where),
  ]);
  const pages = Math.max(1, Math.ceil(n / PAGE));
  const link = (p: number) => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) if (v && k !== "page") u.set(k, v);
    if (p > 1) u.set("page", String(p));
    return `/admin/audit${u.size ? `?${u}` : ""}`;
  };

  return (
    <>
      <PageHeader title="Audit log" description="Every sensitive change, who made it and when. Entries can't be edited or deleted from the portal." />
      <form className="mb-4 flex flex-wrap items-end gap-2" action="/admin/audit">
        <Input name="q" defaultValue={q} placeholder="Search by person, action or detail" aria-label="Search" className="h-9 w-full text-[13px] sm:w-[280px]" />
        <Select name="area" defaultValue={sp.area ?? ""} aria-label="Area" className="h-9 w-[200px] text-[13px]">
          <option value="">All areas</option>
          {Object.entries(AREAS).map(([k, v]) => (
            <option key={k} value={k}>
              {v.label}
            </option>
          ))}
        </Select>
        <Input type="date" name="from" defaultValue={sp.from} aria-label="From" className="h-9 w-[150px] text-[13px]" />
        <Input type="date" name="to" defaultValue={sp.to} aria-label="To" className="h-9 w-[150px] text-[13px]" />
        <Button type="submit" size="sm" variant="secondary" className="h-9">
          Filter
        </Button>
        {(q || sp.area || sp.from || sp.to) && (
          <Button size="sm" variant="ghost" className="h-9" asChild>
            <Link href="/admin/audit">Clear</Link>
          </Button>
        )}
      </form>
      <Card className="overflow-hidden">
        {!rows.length ? (
          <EmptyState icon={<History />} title="No entries match" className="py-12" />
        ) : (
          <div className="overflow-x-auto scrollbar-thin">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="border-b border-ink-100 text-left text-[12px] text-ink-500">
                  <th className="px-5 py-2.5 font-medium">When</th>
                  <th className="px-3 py-2.5 font-medium">Who</th>
                  <th className="px-3 py-2.5 font-medium">What happened</th>
                  <th className="hidden px-3 py-2.5 font-medium lg:table-cell">Action</th>
                  <th className="hidden px-5 py-2.5 font-medium xl:table-cell">IP address</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-b border-ink-100 align-top last:border-0">
                    <td className="tnum whitespace-nowrap px-5 py-2.5 text-ink-600">{formatDateTime(r.createdAt)}</td>
                    <td className="max-w-[220px] truncate px-3 py-2.5 text-ink-800" title={r.actorEmail ?? undefined}>
                      {r.actorEmail ?? "System"}
                    </td>
                    <td className="px-3 py-2.5 text-ink-900">{r.summary}</td>
                    <td className="hidden px-3 py-2.5 font-mono text-[12px] text-ink-500 lg:table-cell">{r.action}</td>
                    <td className="tnum hidden px-5 py-2.5 text-ink-500 xl:table-cell">{r.ip ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {pages > 1 && (
        <div className="mt-4 flex items-center justify-between text-[13px] text-ink-600">
          <span className="tnum">
            Page {page} of {pages}, {n} entries
          </span>
          <div className="flex gap-2">
            {page > 1 && (
              <Button variant="secondary" size="sm" asChild>
                <Link href={link(page - 1)}>Newer</Link>
              </Button>
            )}
            {page < pages && (
              <Button variant="secondary" size="sm" asChild>
                <Link href={link(page + 1)}>Older</Link>
              </Button>
            )}
          </div>
        </div>
      )}
    </>
  );
}
