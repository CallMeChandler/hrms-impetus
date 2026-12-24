import "server-only";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Tx } from "../db";
import { mailQueue, notificationPrefs, notifications, users } from "../db/schema";
import { noticeEmail } from "../mail/templates";
import { getSetting } from "./settings";
import { env } from "../env";
import type { Ctx } from "../auth/context";

export const NOTIFICATION_TYPES: Record<string, { label: string; description: string; emailDefault: boolean }> = {
  leave: { label: "Leave", description: "Applications, approvals and rejections", emailDefault: true },
  attendance: { label: "Attendance", description: "Correction requests and decisions", emailDefault: true },
  expense: { label: "Expenses", description: "Claims, approvals and reimbursements", emailDefault: true },
  salary_slip: { label: "Salary slips", description: "Newly published salary slips", emailDefault: true },
  document: { label: "Documents", description: "Issued documents and request updates", emailDefault: true },
  helpdesk: { label: "Helpdesk", description: "Replies and status changes on your tickets", emailDefault: true },
  announcement: { label: "Announcements", description: "Company and branch announcements", emailDefault: false },
  holiday: { label: "Holidays", description: "Reminders about upcoming holidays", emailDefault: false },
  celebration: { label: "Birthdays and anniversaries", description: "Colleagues' birthdays and work anniversaries", emailDefault: false },
  onboarding: { label: "Onboarding", description: "Checklist tasks assigned to you", emailDefault: false },
};

export type NotifyInput = {
  userIds: string[];
  type: keyof typeof NOTIFICATION_TYPES;
  title: string;
  body?: string | null;
  link?: string | null;
  dedupeKey?: string | null;
  /** When set, an email is queued for users who allow email for this type. */
  email?: { subject: string; paragraphs: string[]; actionLabel?: string };
  createdBy?: string | null;
};

export async function notify(db: Tx, n: NotifyInput) {
  const ids = [...new Set(n.userIds)].filter(Boolean);
  if (!ids.length) return;
  const prefs = await db.select().from(notificationPrefs).where(and(inArray(notificationPrefs.userId, ids), eq(notificationPrefs.type, n.type)));
  const mailSettings = await getSetting(db, "mail");
  const recipients = await db.select().from(users).where(inArray(users.id, ids));
  for (const u of recipients) {
    if (u.status !== "active") continue;
    const p = prefs.find((x) => x.userId === u.id);
    const inApp = p ? p.inApp : true;
    const email = p ? p.email : NOTIFICATION_TYPES[n.type]?.emailDefault ?? false;
    if (inApp) {
      await db
        .insert(notifications)
        .values({ userId: u.id, type: n.type, title: n.title, body: n.body ?? null, link: n.link ?? null, dedupeKey: n.dedupeKey ?? null })
        .onConflictDoNothing();
    }
    if (n.email && email && mailSettings.emailNotifications) {
      if (n.dedupeKey) {
        const dup = await db.query.mailQueue.findFirst({ where: and(eq(mailQueue.refId, n.dedupeKey), eq(mailQueue.toEmail, u.email)) });
        if (dup) continue;
      }
      const mail = noticeEmail({
        title: n.title,
        greetingName: u.displayName,
        paragraphs: n.email.paragraphs,
        action: n.link ? { href: new URL(n.link, env().APP_URL).toString(), label: n.email.actionLabel ?? "Open in the portal" } : undefined,
        footerNote: "You can choose which emails you receive on the Notifications page in the portal.",
      });
      await db.insert(mailQueue).values({
        toEmail: u.email,
        subject: n.email.subject,
        html: mail.html,
        text: mail.text,
        kind: `notify.${n.type}`,
        refId: n.dedupeKey ?? null,
        createdBy: n.createdBy ?? null,
      });
    }
  }
}

export async function listNotifications(ctx: Ctx, db: Tx, limit = 30) {
  return db.select().from(notifications).where(eq(notifications.userId, ctx.user.id)).orderBy(desc(notifications.createdAt)).limit(limit);
}

export async function unreadCount(ctx: Ctx, db: Tx) {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(notifications)
    .where(and(eq(notifications.userId, ctx.user.id), isNull(notifications.readAt)));
  return r.n;
}

export async function markRead(ctx: Ctx, db: Tx, ids: string[] | "all") {
  const where =
    ids === "all"
      ? and(eq(notifications.userId, ctx.user.id), isNull(notifications.readAt))
      : and(eq(notifications.userId, ctx.user.id), inArray(notifications.id, ids));
  await db.update(notifications).set({ readAt: new Date() }).where(where);
}

export async function getPrefs(ctx: Ctx, db: Tx) {
  const rows = await db.select().from(notificationPrefs).where(eq(notificationPrefs.userId, ctx.user.id));
  return Object.entries(NOTIFICATION_TYPES).map(([type, def]) => {
    const r = rows.find((x) => x.type === type);
    return { type, ...def, inApp: r ? r.inApp : true, email: r ? r.email : def.emailDefault };
  });
}

export async function setPref(ctx: Ctx, db: Tx, type: string, inApp: boolean, email: boolean) {
  if (!(type in NOTIFICATION_TYPES)) return;
  await db
    .insert(notificationPrefs)
    .values({ userId: ctx.user.id, type, inApp, email })
    .onConflictDoUpdate({ target: [notificationPrefs.userId, notificationPrefs.type], set: { inApp, email } });
}
