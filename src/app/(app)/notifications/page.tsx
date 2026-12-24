import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { getPrefs, listNotifications } from "@/server/services/notifications";
import { getSetting } from "@/server/services/settings";
import { PageHeader } from "@/components/ui/primitives";
import { LinkTabs } from "@/components/ui/menu";
import { NotificationList, Preferences } from "./notifications-client";

export const metadata = { title: "Notifications" };

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const sp = await searchParams;
  const ctx = await requireContext();
  const db = await getDb();
  const tab = sp.tab === "settings" ? "settings" : "all";
  let body: React.ReactNode;
  if (tab === "all") {
    const rows = await listNotifications(ctx, db, 200);
    body = <NotificationList items={rows.map((r) => ({ id: r.id, title: r.title, body: r.body, link: r.link, type: r.type, readAt: r.readAt?.toISOString() ?? null, createdAt: r.createdAt.toISOString() }))} />;
  } else {
    const [prefs, mail] = await Promise.all([getPrefs(ctx, db), getSetting(db, "mail")]);
    body = <Preferences prefs={prefs.map((p) => ({ type: p.type, label: p.label, description: p.description, inApp: p.inApp, email: p.email }))} emailOn={mail.emailNotifications} address={ctx.user.email} />;
  }
  return (
    <>
      <PageHeader title="Notifications" />
      <LinkTabs
        tabs={[
          { key: "all", label: "All" },
          { key: "settings", label: "Settings" },
        ]}
      />
      {body}
    </>
  );
}
