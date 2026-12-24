import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { PageHeader } from "@/components/ui/primitives";
import { DashboardView } from "./dashboard/dashboard-view";
import { CustomizeHome } from "./dashboard/dashboard-client";
import { loadDashboard } from "@/server/services/dashboard";

export const metadata = { title: "Home" };

export default async function HomePage() {
  const ctx = await requireContext();
  const db = await getDb();
  const data = await loadDashboard(ctx, db);
  const first = ctx.employee ? ctx.employee.fullName.split(" ")[0] : ctx.user.displayName;
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "numeric", hourCycle: "h23" }).format(new Date()));
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  return (
    <>
      <PageHeader title={`${greeting}, ${first}`} description={data.subtitle} actions={<CustomizeHome layout={data.layout} />} />
      <DashboardView data={data} />
    </>
  );
}
