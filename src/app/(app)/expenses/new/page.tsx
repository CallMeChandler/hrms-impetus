import { notFound } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { categories } from "@/server/services/expenses";
import { getSetting } from "@/server/services/settings";
import { PageHeader } from "@/components/ui/primitives";
import { todayIn } from "@/lib/dates";
import { ClaimForm } from "../claim-form";

export const metadata = { title: "New expense claim" };

export default async function NewClaimPage() {
  const ctx = await requireContext();
  const db = await getDb();
  if (!(await getSetting(db, "modules")).expenses || !ctx.employee) notFound();
  const cats = await categories(db);
  const today = todayIn();
  return (
    <>
      <PageHeader title="New expense claim" back={{ href: "/expenses", label: "Expenses" }} />
      <ClaimForm
        id={null}
        status={null}
        clarification={null}
        today={today}
        categories={cats.map((c) => ({ id: c.id, name: c.name }))}
        files={[]}
        initial={{ title: "", categoryId: "", amount: "", transactionDate: "", merchant: "", purpose: "", projectRef: "", invoiceNumber: "", taxAmount: "", gstin: "" }}
      />
    </>
  );
}
