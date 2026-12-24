import { and, eq, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";
import { getDb, type Tx } from "./db";
import { announcements, employees, mailQueue, otpChallenges, rateLimitEvents, sessions, users } from "./db/schema";
import { sendMailNow } from "./mail/mailer";
import { env, isProd, smtpConfigured } from "./env";
import { readStoredFile } from "./lib/storage";
import { fanOut } from "./services/announcements";
import { notify } from "./services/notifications";
import { upcomingCelebrations } from "./services/dashboard";
import { listHolidays } from "./services/holidays";
import { addDays, formatDate, todayIn } from "@/lib/dates";

/**
 * Background work for a single small deployment:
 * - send queued email (OTP mail is sent directly, never queued),
 * - fan out scheduled announcements once they go live,
 * - once a day: birthday/anniversary and upcoming-holiday notifications,
 * - tidy expired sign-in data.
 * Safe to run from several places at once: rows are claimed atomically and notifications are de-duplicated.
 */

const MAX_ATTEMPTS = 5;

export async function processMailQueue(db: Tx, batch = 20) {
  // Without SMTP the queue is left untouched, so nothing is lost before the mailbox is configured.
  if (!smtpConfigured()) return { sent: 0, failed: 0, skipped: true };
  // In development queued mail stays queued unless explicitly enabled, so test data never reaches real inboxes.
  if (!isProd() && !env().DEV_SEND_QUEUED_MAIL) return { sent: 0, failed: 0, skipped: true };
  const due = await db
    .select({ id: mailQueue.id })
    .from(mailQueue)
    .where(and(eq(mailQueue.status, "pending"), lte(mailQueue.scheduledAt, new Date())))
    .orderBy(mailQueue.scheduledAt)
    .limit(batch);
  let sent = 0;
  let failed = 0;
  for (const { id } of due) {
    // Claim the row; another worker may have taken it.
    const [m] = await db
      .update(mailQueue)
      .set({ status: "sending", attempts: sql`${mailQueue.attempts} + 1` })
      .where(and(eq(mailQueue.id, id), eq(mailQueue.status, "pending")))
      .returning();
    if (!m) continue;
    try {
      const attachments = [];
      for (const fid of m.attachmentFileIds) {
        const f = await readStoredFile(db, fid);
        if (!f) throw new Error("Attachment is missing");
        attachments.push({ filename: f.file.originalName, content: f.data, contentType: f.file.mimeType });
      }
      await sendMailNow({ to: m.toEmail, subject: m.subject, html: m.html, text: m.text ?? undefined, attachments });
      await db.update(mailQueue).set({ status: "sent", sentAt: new Date(), lastError: null }).where(eq(mailQueue.id, m.id));
      sent++;
    } catch (e) {
      failed++;
      const message = e instanceof Error ? e.message.slice(0, 500) : "Unknown error";
      const retry = m.attempts < MAX_ATTEMPTS;
      await db
        .update(mailQueue)
        .set({
          status: retry ? "pending" : "failed",
          lastError: message,
          // Back off: 2, 4, 8, 16 minutes.
          scheduledAt: retry ? new Date(Date.now() + 2 ** m.attempts * 60_000) : m.scheduledAt,
        })
        .where(eq(mailQueue.id, m.id));
      console.error(`[mail] ${m.kind} to ${m.toEmail.replace(/^(.).*(@.*)$/, "$1***$2")} failed (attempt ${m.attempts}): ${message}`);
    }
  }
  // Rows stuck in "sending" (process died mid-send) go back to the queue after 15 minutes.
  await db
    .update(mailQueue)
    .set({ status: "pending" })
    .where(and(eq(mailQueue.status, "sending"), lt(mailQueue.scheduledAt, new Date(Date.now() - 15 * 60_000)), lt(mailQueue.attempts, MAX_ATTEMPTS)));
  return { sent, failed, skipped: false };
}

export async function publishScheduledAnnouncements(db: Tx) {
  const due = await db
    .select()
    .from(announcements)
    .where(and(eq(announcements.status, "published"), lte(announcements.publishAt, new Date()), isNull(announcements.notifiedAt)));
  for (const a of due) await db.transaction((tx) => fanOut(tx, a));
  return due.length;
}

async function activeUsersByBranch(db: Tx) {
  return db
    .select({ id: users.id, employeeId: users.employeeId, branchId: employees.branchId })
    .from(users)
    .leftJoin(employees, eq(employees.id, users.employeeId))
    .where(eq(users.status, "active"));
}

/** Birthday and anniversary notices for today, sent to colleagues in the same office. */
export async function celebrationNotices(db: Tx, today = todayIn()) {
  const list = (await upcomingCelebrations(db, 0, today)).filter((c) => c.date === today);
  if (!list.length) return 0;
  const people = await activeUsersByBranch(db);
  const emps = await db.select({ id: employees.id, branchId: employees.branchId }).from(employees).where(inArray(employees.id, list.map((c) => c.employeeId)));
  for (const c of list) {
    const branchId = emps.find((e) => e.id === c.employeeId)?.branchId;
    const userIds = people.filter((p) => p.employeeId !== c.employeeId && (!p.branchId || p.branchId === branchId)).map((p) => p.id);
    await notify(db, {
      userIds,
      type: "celebration",
      title: c.kind === "birthday" ? `It's ${c.fullName}'s birthday today` : `${c.fullName} completes ${c.years} ${c.years === 1 ? "year" : "years"} with us today`,
      link: `/employees/${c.employeeId}`,
      dedupeKey: `celebration:${c.kind}:${c.employeeId}:${today}`,
    });
  }
  return list.length;
}

/** A reminder three days before each holiday, to the offices it applies to. */
export async function holidayReminders(db: Tx, today = todayIn()) {
  const target = addDays(today, 3);
  const list = await listHolidays(db, { from: target, to: target });
  if (!list.length) return 0;
  const people = await activeUsersByBranch(db);
  for (const h of list) {
    const userIds = people.filter((p) => !p.branchId || h.branchIds.includes(p.branchId)).map((p) => p.id);
    await notify(db, {
      userIds,
      type: "holiday",
      title: `${h.name} is on ${formatDate(h.date, "day")}`,
      body: "The office is closed that day.",
      link: "/holidays",
      dedupeKey: `holiday:${h.id}`,
      email: { subject: `Holiday reminder: ${h.name}`, paragraphs: [`${h.name} falls on ${formatDate(h.date, "long")}. The office is closed that day.`] },
    });
  }
  return list.length;
}

export async function tidyAuthData(db: Tx) {
  const dayAgo = new Date(Date.now() - 24 * 3600_000);
  await db.delete(otpChallenges).where(lt(otpChallenges.expiresAt, dayAgo));
  await db.delete(rateLimitEvents).where(lt(rateLimitEvents.createdAt, dayAgo));
  await db.delete(sessions).where(or(lt(sessions.expiresAt, new Date(Date.now() - 30 * 24 * 3600_000)), lt(sessions.revokedAt, new Date(Date.now() - 30 * 24 * 3600_000))));
}

let lastDaily = "";

/** One tick of the worker. Daily jobs run on the first tick of each day (IST). */
export async function runJobs() {
  const db = await getDb();
  const out: Record<string, unknown> = {};
  out.announcements = await publishScheduledAnnouncements(db);
  out.mail = await processMailQueue(db);
  const today = todayIn();
  if (lastDaily !== today) {
    out.celebrations = await celebrationNotices(db, today);
    out.holidays = await holidayReminders(db, today);
    await tidyAuthData(db);
    lastDaily = today;
  }
  return out;
}
