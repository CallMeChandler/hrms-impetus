import { notFound } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { concernCandidates, eligibleReviewers } from "@/server/services/helpdesk";
import { getSetting } from "@/server/services/settings";
import { TICKET_CATEGORIES } from "@/server/db/defaults";
import { PageHeader } from "@/components/ui/primitives";
import { NewTicketForm } from "./new-ticket";

export const metadata = { title: "New request" };

export default async function NewTicketPage({ searchParams }: { searchParams: Promise<{ category?: string }> }) {
  const sp = await searchParams;
  const ctx = await requireContext();
  const db = await getDb();
  if (!(await getSetting(db, "modules")).helpdesk) notFound();
  const [people, confidential, statutory] = await Promise.all([concernCandidates(ctx, db), eligibleReviewers(ctx, db, "confidential"), eligibleReviewers(ctx, db, "statutory")]);
  return (
    <>
      <PageHeader title="New request" back={{ href: "/helpdesk", label: "Helpdesk" }} />
      <NewTicketForm
        initialCategory={sp.category && TICKET_CATEGORIES[sp.category] ? sp.category : "general"}
        categories={Object.entries(TICKET_CATEGORIES).map(([key, v]) => ({ key, label: v.label, confidentiality: v.confidentiality }))}
        people={people}
        reviewers={{ confidential, statutory }}
      />
    </>
  );
}
