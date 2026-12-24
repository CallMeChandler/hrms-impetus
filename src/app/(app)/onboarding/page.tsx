import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { branchFilter, can } from "@/server/auth/context";
import { checklistBoard, checklistsForEmployee, exitSettlement, listChecklistTemplates } from "@/server/services/onboarding";
import { getSetting } from "@/server/services/settings";
import { employees } from "@/server/db/schema";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, DefinitionList, Notice, PageHeader, StatusBadge } from "@/components/ui/primitives";
import { LinkTabs } from "@/components/ui/menu";
import { formatDate } from "@/lib/dates";
import { formatINR } from "@/lib/money";
import { Board, ChecklistCard, StartChecklistButton, Templates } from "./onboarding-client";

export const metadata = { title: "Onboarding" };

export default async function OnboardingPage({ searchParams }: { searchParams: Promise<{ tab?: string; employee?: string }> }) {
  const sp = await searchParams;
  const ctx = await requireContext();
  const db = await getDb();
  if (!(await getSetting(db, "modules")).onboarding || !can(ctx, "onboarding.manage")) notFound();
  const templates = await listChecklistTemplates(ctx, db);
  const tpl = templates.map((t) => ({ id: t.id, kind: t.kind as "onboarding" | "offboarding", name: t.name, items: t.items }));

  const scope = branchFilter(ctx, "onboarding.manage");
  const people = (await db.select({ id: employees.id, fullName: employees.fullName, employeeCode: employees.employeeCode, branchId: employees.branchId, status: employees.status }).from(employees))
    .filter((e) => !scope || scope.includes(e.branchId))
    .sort((a, b) => a.fullName.localeCompare(b.fullName))
    .map((e) => ({ id: e.id, label: `${e.fullName} (${e.employeeCode})`, status: e.status }));

  if (sp.employee && /^[0-9a-f-]{36}$/i.test(sp.employee)) {
    const emp = await db.query.employees.findFirst({ where: eq(employees.id, sp.employee) });
    if (!emp || !can(ctx, "onboarding.manage", emp.branchId)) notFound();
    const lists = await checklistsForEmployee(ctx, db, emp.id);
    const leaving = emp.status === "notice" || emp.status === "exited" || lists.some((l) => l.kind === "offboarding");
    const settlement = leaving ? await exitSettlement(ctx, db, emp.id) : null;
    return (
      <>
        <PageHeader
          back={{ href: "/onboarding", label: "Onboarding" }}
          title={emp.fullName}
          description={<span className="flex items-center gap-2">{emp.employeeCode} <StatusBadge status={emp.status} /></span>}
          actions={<StartChecklistButton templates={tpl} people={[{ id: emp.id, label: emp.fullName, status: emp.status }]} fixedEmployee={emp.id} defaultKind={leaving ? "offboarding" : "onboarding"} />}
        />
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="flex flex-col gap-5">
            {lists.length ? (
              lists.map((l) => (
                <ChecklistCard
                  key={l.id}
                  list={{ id: l.id, kind: l.kind, name: l.name, status: l.status, completedAt: l.completedAt?.toISOString() ?? null, items: l.items.map((i) => ({ id: i.id, title: i.title, description: i.description, done: i.done, doneAt: i.doneAt?.toISOString() ?? null })) }}
                />
              ))
            ) : (
              <Notice tone="navy" title="No checklists yet">Start an onboarding or exit checklist to track what needs doing.</Notice>
            )}
          </div>
          <div className="flex flex-col gap-4 lg:sticky lg:top-20 lg:self-start">
            <Card className="p-5">
              <DefinitionList
                items={[
                  { label: "Joined", value: formatDate(emp.joiningDate, "long") },
                  ...(emp.resignationDate ? [{ label: "Resigned", value: formatDate(emp.resignationDate, "long") }] : []),
                  ...(emp.lastWorkingDate ? [{ label: "Last working day", value: formatDate(emp.lastWorkingDate, "long") }] : []),
                ]}
              />
              <Button variant="secondary" size="sm" className="mt-4" asChild>
                <Link href={`/employees/${emp.id}`}>Open profile</Link>
              </Button>
            </Card>
            {settlement && (
              <Card className="overflow-hidden">
                <CardHeader title="Before they leave" />
                <div className="flex flex-col gap-3 border-t border-ink-100 px-5 py-4 text-[13px]">
                  <p className="text-ink-700">
                    {settlement.claims.length === 0
                      ? "No expense claims are waiting to be settled."
                      : `${formatINR(settlement.outstanding, { symbol: true })} approved but not yet reimbursed${settlement.pendingReview ? `, and ${settlement.pendingReview} ${settlement.pendingReview === 1 ? "claim" : "claims"} still under review` : ""}.`}
                  </p>
                  {settlement.claims.length > 0 && (
                    <ul className="flex flex-col gap-1">
                      {settlement.claims.map((c) => (
                        <li key={c.id}>
                          <Link href={`/expenses/${c.id}`} className="flex justify-between gap-2 text-navy-700 hover:underline">
                            <span className="truncate">{c.title}</span>
                            <span className="tnum shrink-0">{formatINR(c.approvedAmount ?? c.amount, { symbol: true })}</span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                  {can(ctx, "documents.generate", emp.branchId) && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      <Button size="sm" variant="secondary" asChild>
                        <Link href={`/documents/new?employee=${emp.id}&type=relieving_letter`}>Relieving letter</Link>
                      </Button>
                      <Button size="sm" variant="secondary" asChild>
                        <Link href={`/documents/new?employee=${emp.id}&type=experience_letter`}>Experience letter</Link>
                      </Button>
                    </div>
                  )}
                  <p className="text-[12.5px] text-ink-500">Record the exit and switch off their sign-in from the profile. Their records are kept.</p>
                </div>
              </Card>
            )}
          </div>
        </div>
      </>
    );
  }

  const tab = sp.tab === "templates" ? "templates" : "board";
  const board = tab === "board" ? await checklistBoard(ctx, db) : [];
  return (
    <>
      <PageHeader
        title="Onboarding"
        description={tab === "board" ? "Joiners and leavers with checklists still open." : undefined}
        actions={<StartChecklistButton templates={tpl} people={people.filter((p) => p.status !== "exited")} />}
      />
      <LinkTabs
        tabs={[
          { key: "board", label: "In progress", count: board.length || undefined },
          { key: "templates", label: "Checklist templates" },
        ]}
      />
      {tab === "board" ? (
        <Board
          rows={board.map((b) => ({
            id: b.cl.id,
            employeeId: b.cl.employeeId,
            kind: b.cl.kind,
            name: b.name,
            code: b.code,
            branch: b.branch ?? "",
            photoFileId: b.photoFileId,
            date: b.cl.kind === "offboarding" ? b.lastWorkingDate : b.joiningDate,
            total: b.total,
            done: b.done,
          }))}
        />
      ) : (
        <Templates templates={tpl} />
      )}
    </>
  );
}
