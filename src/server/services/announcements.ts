import "server-only";
import { and, desc, eq, gt, isNull, lte, or, sql } from "drizzle-orm";
import type { Tx } from "../db";
import { announcementAcks, announcements, employees, files, libraryDocuments, users } from "../db/schema";
import { assertCan, can, type Ctx } from "../auth/context";
import { audit } from "../lib/audit";
import { UserError } from "../lib/errors";
import { assertOwnUploads } from "./files";
import { notify } from "./notifications";

import { inAudience } from "@/lib/audience";
export { inAudience };

/** Published, started, unexpired announcements the user is in the audience for. */
export async function visibleAnnouncements(ctx: Ctx, db: Tx, limit = 50) {
  const now = new Date();
  const manage = can(ctx, "announcements.create") || can(ctx, "announcements.edit");
  const rows = await db
    .select({ a: announcements, author: users.displayName })
    .from(announcements)
    .leftJoin(users, eq(users.id, announcements.createdBy))
    .where(
      manage
        ? sql`${announcements.status} <> 'archived'`
        : and(eq(announcements.status, "published"), lte(announcements.publishAt, now), or(isNull(announcements.expiresAt), gt(announcements.expiresAt, now))),
    )
    .orderBy(desc(announcements.pinned), desc(announcements.publishAt))
    .limit(200);
  const acks = await db.select().from(announcementAcks).where(eq(announcementAcks.userId, ctx.user.id));
  return rows
    .filter((r) => manage || inAudience(r.a, ctx.employee))
    .slice(0, limit)
    .map((r) => ({
      ...r.a,
      author: r.author,
      acked: acks.some((x) => x.announcementId === r.a.id),
      live: r.a.status === "published" && r.a.publishAt <= now && (!r.a.expiresAt || r.a.expiresAt > now),
      inAudience: inAudience(r.a, ctx.employee),
    }));
}

export type AnnouncementInput = {
  id?: string | null;
  title: string;
  body: string;
  category: string;
  branchIds: string[];
  departmentIds: string[];
  pinned: boolean;
  requiresAck: boolean;
  publishAt: string | null;
  expiresAt: string | null;
  attachmentFileIds: string[];
  status: "draft" | "published";
};

export async function saveAnnouncement(ctx: Ctx, db: Tx, input: AnnouncementInput) {
  assertCan(ctx, input.id ? "announcements.edit" : "announcements.create");
  const publishAt = input.publishAt ? new Date(input.publishAt) : new Date();
  const expiresAt = input.expiresAt ? new Date(input.expiresAt) : null;
  if (expiresAt && expiresAt <= publishAt) throw new UserError("The expiry must be after the publish time.", { expiresAt: "Must be after publishing" });
  const existing = input.id ? await db.query.announcements.findFirst({ where: eq(announcements.id, input.id) }) : null;
  const newFiles = input.attachmentFileIds.filter((f) => !existing?.attachmentFileIds.includes(f));
  await assertOwnUploads(ctx, db, newFiles);
  const values = {
    title: input.title,
    body: input.body,
    category: input.category,
    branchIds: input.branchIds.length ? input.branchIds : null,
    departmentIds: input.departmentIds.length ? input.departmentIds : null,
    pinned: input.pinned,
    requiresAck: input.requiresAck,
    publishAt,
    expiresAt,
    attachmentFileIds: input.attachmentFileIds,
    status: input.status,
    updatedAt: new Date(),
  };
  return db.transaction(async (tx) => {
    let row;
    if (existing) [row] = await tx.update(announcements).set(values).where(eq(announcements.id, existing.id)).returning();
    else [row] = await tx.insert(announcements).values({ ...values, createdBy: ctx.user.id }).returning();
    await audit(tx, ctx, { action: existing ? "announcement.update" : "announcement.create", entityType: "announcement", entityId: row.id, summary: `${existing ? "Updated" : "Created"} announcement "${row.title}"` });
    if (row.status === "published" && row.publishAt <= new Date() && !row.notifiedAt) await fanOut(tx, row);
    return row;
  });
}

/** Sends the in-app notification once an announcement goes live (also called by the scheduler). */
export async function fanOut(tx: Tx, a: typeof announcements.$inferSelect) {
  const rows = await tx
    .select({ userId: users.id, branchId: employees.branchId, departmentId: employees.departmentId })
    .from(users)
    .leftJoin(employees, eq(employees.id, users.employeeId))
    .where(eq(users.status, "active"));
  const ids = rows.filter((r) => (r.branchId ? inAudience(a, { branchId: r.branchId, departmentId: r.departmentId }) : true)).map((r) => r.userId);
  await notify(tx, {
    userIds: ids,
    type: a.category === "holiday_update" ? "holiday" : "announcement",
    title: a.title,
    body: a.body.slice(0, 160),
    link: `/announcements#${a.id}`,
    dedupeKey: `announcement:${a.id}`,
    email: { subject: a.title, paragraphs: a.body.split(/\n{2,}/).slice(0, 6) },
  });
  await tx.update(announcements).set({ notifiedAt: new Date() }).where(eq(announcements.id, a.id));
}

export async function archiveAnnouncement(ctx: Ctx, db: Tx, id: string) {
  assertCan(ctx, "announcements.archive");
  const a = await db.query.announcements.findFirst({ where: eq(announcements.id, id) });
  if (!a) throw new UserError("This announcement no longer exists.");
  await db.update(announcements).set({ status: "archived", updatedAt: new Date() }).where(eq(announcements.id, id));
  await audit(db, ctx, { action: "announcement.archive", entityType: "announcement", entityId: id, summary: `Archived announcement "${a.title}"` });
}

export async function acknowledge(ctx: Ctx, db: Tx, id: string) {
  const a = await db.query.announcements.findFirst({ where: eq(announcements.id, id) });
  if (!a || !a.requiresAck) throw new UserError("This announcement doesn't need acknowledgment.");
  await db.insert(announcementAcks).values({ announcementId: id, userId: ctx.user.id }).onConflictDoNothing();
}

export async function ackReport(ctx: Ctx, db: Tx, id: string) {
  assertCan(ctx, "announcements.edit");
  const a = await db.query.announcements.findFirst({ where: eq(announcements.id, id) });
  if (!a) return null;
  const rows = await db
    .select({ userId: users.id, name: users.displayName, branchId: employees.branchId, departmentId: employees.departmentId, ackedAt: announcementAcks.ackedAt })
    .from(users)
    .leftJoin(employees, eq(employees.id, users.employeeId))
    .leftJoin(announcementAcks, and(eq(announcementAcks.userId, users.id), eq(announcementAcks.announcementId, id)))
    .where(eq(users.status, "active"));
  return rows.filter((r) => (r.branchId ? inAudience(a, { branchId: r.branchId, departmentId: r.departmentId }) : true));
}

/* ───── Library ───── */

export async function listLibrary(ctx: Ctx, db: Tx) {
  const rows = await db
    .select({ d: libraryDocuments, name: files.originalName, size: files.size, mimeType: files.mimeType })
    .from(libraryDocuments)
    .innerJoin(files, eq(files.id, libraryDocuments.fileId))
    .where(eq(libraryDocuments.archived, false))
    .orderBy(libraryDocuments.category, libraryDocuments.title);
  const manage = can(ctx, "announcements.create");
  return rows.filter((r) => manage || inAudience(r.d, ctx.employee));
}

export async function saveLibraryDoc(
  ctx: Ctx,
  db: Tx,
  input: { title: string; category: string; description: string | null; fileId: string; version: string | null; branchIds: string[]; departmentIds: string[] },
) {
  assertCan(ctx, "announcements.create");
  await assertOwnUploads(ctx, db, [input.fileId]);
  const [row] = await db
    .insert(libraryDocuments)
    .values({
      title: input.title,
      category: input.category,
      description: input.description,
      fileId: input.fileId,
      version: input.version,
      branchIds: input.branchIds.length ? input.branchIds : null,
      departmentIds: input.departmentIds.length ? input.departmentIds : null,
      createdBy: ctx.user.id,
    })
    .returning();
  await audit(db, ctx, { action: "library.add", entityType: "library_document", entityId: row.id, summary: `Added "${row.title}" to the policy library` });
  return row;
}

export async function archiveLibraryDoc(ctx: Ctx, db: Tx, id: string) {
  assertCan(ctx, "announcements.archive");
  await db.update(libraryDocuments).set({ archived: true }).where(eq(libraryDocuments.id, id));
  await audit(db, ctx, { action: "library.archive", entityType: "library_document", entityId: id, summary: "Removed a document from the policy library" });
}
