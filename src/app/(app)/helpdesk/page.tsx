import Link from "next/link";
import { notFound } from "next/navigation";
import { Plus } from "lucide-react";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { can } from "@/server/auth/context";
import { listTickets } from "@/server/services/helpdesk";
import { getSetting } from "@/server/services/settings";
import { TICKET_CATEGORIES } from "@/server/db/defaults";
import { Card, PageHeader } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { LinkTabs } from "@/components/ui/menu";
import { TicketTable } from "./helpdesk-client";

export const metadata = { title: "Helpdesk" };

export default async function HelpdeskPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const sp = await searchParams;
  const ctx = await requireContext();
  const db = await getDb();
  if (!(await getSetting(db, "modules")).helpdesk) notFound();
  const tabs: { key: string; label: string; count?: number }[] = [{ key: "mine", label: "My requests" }];
  if (can(ctx, "grievances.manage")) tabs.push({ key: "queue", label: "HR queue" });
  const confidential = await listTickets(ctx, db, "confidential");
  if (confidential.length || can(ctx, "grievances.confidential") || can(ctx, "grievances.statutory")) tabs.push({ key: "confidential", label: "Confidential" });
  const tab = tabs.find((t) => t.key === sp.tab)?.key ?? tabs[0].key;
  const rows = tab === "confidential" ? confidential : await listTickets(ctx, db, tab as "mine" | "queue");
  const cats = Object.fromEntries(Object.entries(TICKET_CATEGORIES).map(([k, v]) => [k, v.label]));
  return (
    <>
      <PageHeader
        title="Helpdesk"
        description={tab === "mine" ? "Ask HR anything, or raise a concern in confidence." : tab === "confidential" ? "Opening a confidential matter is recorded in the audit log." : undefined}
        actions={
          <Button asChild>
            <Link href="/helpdesk/new">
              <Plus />
              New request
            </Link>
          </Button>
        }
      />
      {tabs.length > 1 && <LinkTabs tabs={tabs} />}
      <Card className="overflow-hidden">
        <TicketTable
          view={tab}
          categories={cats}
          rows={rows.map((t) => ({
            id: t.id,
            refNo: t.refNo,
            subject: t.confidentiality !== "general" && tab !== "mine" ? null : t.subject,
            category: t.category,
            priority: t.priority,
            status: t.status,
            confidentiality: t.confidentiality,
            raiser: t.raiser ?? "",
            updatedAt: t.updatedAt.toISOString(),
          }))}
        />
      </Card>
    </>
  );
}
