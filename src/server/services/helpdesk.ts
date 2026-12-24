import "server-only";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import type { Tx } from "../db";
import { employees, files, ticketMessages, tickets, users } from "../db/schema";
import { AuthError, buildContext, can, usersWithPermission, type Ctx } from "../auth/context";
import { audit, nextRef } from "../lib/audit";
import { UserError } from "../lib/errors";
import { assertOwnUploads } from "./files";
import { notify } from "./notifications";
import { canAccessTicket } from "./helpdesk-access";
import { TICKET_CATEGORIES } from "../db/defaults";

export const TICKET_STATUSES = ["open", "in_progress", "awaiting_response", "resolved", "closed"] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

function permFor(conf: string) {
  return conf === "statutory" ? "grievances.statutory" : conf === "confidential" ? "grievances.confidential" : "grievances.manage";
}

/** People who can be chosen as the designated reviewer for a confidential/statutory matter. */
export async function eligibleReviewers(ctx: Ctx, db: Tx, confidentiality: "confidential" | "statutory") {
  const list = await usersWithPermission(db, confidentiality === "statutory" ? "grievances.statutory" : "grievances.confidential");
  return list.filter((u) => u.id !== ctx.user.id).map((u) => ({ id: u.id, name: u.displayName }));
}

/**
 * People a confidential complaint can name: anyone who could otherwise read grievances
 * (HR, admins, Superadmins). Naming them removes their access to this matter.
 */
export async function concernCandidates(ctx: Ctx, db: Tx) {
  const ids = new Map<string, string>();
  for (const p of ["grievances.manage", "grievances.confidential", "grievances.statutory"] as const) {
    for (const u of await usersWithPermission(db, p)) if (u.id !== ctx.user.id) ids.set(u.id, u.displayName);
  }
  return [...ids].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
}

export type TicketInput = {
  category: string;
  subject: string;
  description: string;
  priority: "low" | "normal" | "high" | "urgent";
  attachmentFileIds: string[];
  /** Users the complaint concerns; they are blocked from the ticket regardless of permissions. */
  concernsUserIds: string[];
  designatedReviewerId: string | null;
};

export async function createTicket(ctx: Ctx, db: Tx, input: TicketInput) {
  const cat = TICKET_CATEGORIES[input.category];
  if (!cat) throw new UserError("Choose a category.", { category: "Choose a category" });
  const confidentiality = cat.confidentiality;
  await assertOwnUploads(ctx, db, input.attachmentFileIds);
  const excluded = [...new Set(input.concernsUserIds)].filter((id) => id !== ctx.user.id);
  if (confidentiality === "general" && excluded.length) throw new UserError("Only confidential matters can name the people they concern. Pick a confidential category.");
  if (!input.designatedReviewerId) {
    const left = (await usersWithPermission(db, permFor(confidentiality) as never)).filter((u) => u.id !== ctx.user.id && !excluded.includes(u.id));
    if (!left.length) throw new UserError("Everyone who can review this is named in it. Choose a designated reviewer, or speak to a Superadmin directly.", { designatedReviewerId: "Choose a reviewer" });
  }
  if (input.designatedReviewerId) {
    if (confidentiality === "general") throw new UserError("A designated reviewer is only used for confidential matters.");
    if (excluded.includes(input.designatedReviewerId)) throw new UserError("The reviewer can't be someone the complaint is about.");
    const rc = await buildContext(db, input.designatedReviewerId);
    if (!rc || !can(rc, permFor(confidentiality) as never)) throw new UserError("Choose a reviewer from the list.");
  }
  return db.transaction(async (tx) => {
    const refNo = await nextRef(tx, confidentiality === "general" ? "HD" : "GRV");
    const [t] = await tx
      .insert(tickets)
      .values({
        refNo,
        raisedByEmployeeId: ctx.employee?.id ?? null,
        raisedByUserId: ctx.user.id,
        category: input.category,
        subject: input.subject,
        description: input.description,
        priority: input.priority,
        confidentiality,
        designatedReviewerId: input.designatedReviewerId,
        excludedUserIds: excluded,
      })
      .returning();
    if (input.attachmentFileIds.length) {
      await tx.insert(ticketMessages).values({ ticketId: t.id, authorUserId: ctx.user.id, body: "Attachments added with the request.", attachmentFileIds: input.attachmentFileIds });
    }
    // Confidential records are audited without their content.
    await audit(tx, ctx, { action: "ticket.create", entityType: "ticket", entityId: t.id, summary: confidentiality === "general" ? `Raised ticket ${refNo}: ${input.subject}` : `Raised ${confidentiality} matter ${refNo}` });

    let recipients: string[];
    if (t.designatedReviewerId) recipients = [t.designatedReviewerId];
    else recipients = (await usersWithPermission(tx, permFor(confidentiality) as never)).map((u) => u.id);
    recipients = recipients.filter((id) => id !== ctx.user.id && !excluded.includes(id));
    if (confidentiality === "general") {
      await notify(tx, {
        userIds: recipients,
        type: "helpdesk",
        title: `New ticket: ${input.subject}`,
        body: `${cat.label}, ${input.priority} priority`,
        link: `/helpdesk/${t.id}`,
        email: { subject: `New helpdesk ticket ${refNo}`, paragraphs: [`A new ${cat.label.toLowerCase()} was raised: "${input.subject}".`], actionLabel: "Open ticket" },
      });
    } else {
      // No subject, category or names in confidential notifications.
      await notify(tx, {
        userIds: recipients,
        type: "helpdesk",
        title: "A confidential matter needs your attention",
        body: `Reference ${refNo}`,
        link: `/helpdesk/${t.id}`,
        email: { subject: `Confidential matter ${refNo}`, paragraphs: ["A confidential matter has been routed to you in the HR portal. Open it in the portal to read the details."], actionLabel: "Open in the portal" },
      });
    }
    return t;
  });
}

export async function getTicket(ctx: Ctx, db: Tx, id: string) {
  const t = await db.query.tickets.findFirst({ where: eq(tickets.id, id) });
  if (!t) return null;
  const access = await canAccessTicket(ctx, db, t);
  if (!access) return null;
  const msgs = await db
    .select({ m: ticketMessages, author: users.displayName, authorEmail: users.email })
    .from(ticketMessages)
    .leftJoin(users, eq(users.id, ticketMessages.authorUserId))
    .where(eq(ticketMessages.ticketId, id))
    .orderBy(asc(ticketMessages.createdAt));
  const visible = msgs.filter((x) => access === "handler" || !x.m.internal);
  const fileIds = [...new Set(visible.flatMap((x) => x.m.attachmentFileIds))];
  const fileRows = fileIds.length ? await db.select({ id: files.id, name: files.originalName, size: files.size }).from(files).where(inArray(files.id, fileIds)) : [];
  const raiser = await db.query.users.findFirst({ where: eq(users.id, t.raisedByUserId) });
  const reviewer = t.designatedReviewerId ? await db.query.users.findFirst({ where: eq(users.id, t.designatedReviewerId) }) : null;
  const assignee = t.assigneeUserId ? await db.query.users.findFirst({ where: eq(users.id, t.assigneeUserId) }) : null;
  if (access === "handler" && t.confidentiality !== "general") {
    await audit(db, ctx, { action: "ticket.confidential_access", entityType: "ticket", entityId: t.id, summary: `Opened confidential matter ${t.refNo}` });
  }
  return {
    ticket: t,
    access,
    messages: visible.map((x) => ({ ...x.m, author: x.author, mine: x.m.authorUserId === ctx.user.id, attachments: fileRows.filter((f) => x.m.attachmentFileIds.includes(f.id)) })),
    raiserName: raiser?.displayName ?? "Employee",
    reviewerName: reviewer?.displayName ?? null,
    assigneeName: assignee?.displayName ?? null,
  };
}

export async function replyToTicket(ctx: Ctx, db: Tx, id: string, input: { body: string; internal: boolean; attachmentFileIds: string[] }) {
  const t = await db.query.tickets.findFirst({ where: eq(tickets.id, id) });
  if (!t) throw new UserError("This ticket no longer exists.");
  const access = await canAccessTicket(ctx, db, t);
  if (!access) throw new AuthError();
  if (input.internal && access !== "handler") throw new AuthError();
  if (t.status === "closed") throw new UserError("This ticket is closed. Raise a new one if you need more help.");
  await assertOwnUploads(ctx, db, input.attachmentFileIds);
  await db.transaction(async (tx) => {
    await tx.insert(ticketMessages).values({ ticketId: id, authorUserId: ctx.user.id, body: input.body, internal: input.internal, attachmentFileIds: input.attachmentFileIds });
    let status = t.status;
    if (!input.internal) status = access === "handler" ? "awaiting_response" : t.status === "resolved" || t.status === "awaiting_response" ? "in_progress" : t.status;
    await tx.update(tickets).set({ status, updatedAt: new Date(), resolvedAt: status === "resolved" ? t.resolvedAt : null }).where(eq(tickets.id, id));
    if (!input.internal) {
      const target = access === "handler" ? [t.raisedByUserId] : [t.designatedReviewerId ?? t.assigneeUserId].filter(Boolean) as string[];
      const generic = t.confidentiality !== "general";
      await notify(tx, {
        userIds: target,
        type: "helpdesk",
        title: generic ? `New reply on ${t.refNo}` : `New reply: ${t.subject}`,
        body: generic ? null : input.body.slice(0, 140),
        link: `/helpdesk/${id}`,
        email: { subject: `New reply on ${t.refNo}`, paragraphs: [generic ? "There's a new reply on your confidential matter. Open the portal to read it." : `There's a new reply on "${t.subject}".`] },
      });
    }
  });
}

export async function updateTicket(ctx: Ctx, db: Tx, id: string, input: { status?: TicketStatus; assigneeUserId?: string | null; priority?: TicketInput["priority"] }) {
  const t = await db.query.tickets.findFirst({ where: eq(tickets.id, id) });
  if (!t) throw new UserError("This ticket no longer exists.");
  const access = await canAccessTicket(ctx, db, t);
  if (!access) throw new AuthError();
  if (access === "raiser") {
    // Raisers can close their own ticket, or reopen a resolved one.
    const ok = input.status === "closed" || (input.status === "open" && t.status === "resolved");
    if (!ok || input.assigneeUserId !== undefined || input.priority) throw new AuthError();
  }
  if (input.assigneeUserId) {
    if (t.excludedUserIds.includes(input.assigneeUserId)) throw new UserError("That person can't be assigned to this matter.");
    const ac = await buildContext(db, input.assigneeUserId);
    if (!ac || !can(ac, permFor(t.confidentiality) as never)) throw new UserError("That person can't handle this kind of ticket.");
  }
  await db.transaction(async (tx) => {
    await tx
      .update(tickets)
      .set({
        status: input.status ?? t.status,
        assigneeUserId: input.assigneeUserId === undefined ? t.assigneeUserId : input.assigneeUserId,
        priority: input.priority ?? t.priority,
        resolvedAt: input.status === "resolved" ? new Date() : input.status ? null : t.resolvedAt,
        updatedAt: new Date(),
      })
      .where(eq(tickets.id, id));
    await audit(tx, ctx, { action: "ticket.update", entityType: "ticket", entityId: id, summary: `Updated ${t.refNo}${input.status ? `: status ${input.status}` : ""}` });
    if (input.status && input.status !== t.status && access === "handler") {
      await notify(tx, {
        userIds: [t.raisedByUserId],
        type: "helpdesk",
        title: `${t.refNo} is now ${input.status.replace(/_/g, " ")}`,
        link: `/helpdesk/${id}`,
      });
    }
  });
}

export async function listTickets(ctx: Ctx, db: Tx, view: "mine" | "queue" | "confidential", status?: string) {
  const where = [];
  if (view === "mine") where.push(eq(tickets.raisedByUserId, ctx.user.id));
  else if (view === "queue") {
    if (!can(ctx, "grievances.manage")) throw new AuthError();
    where.push(eq(tickets.confidentiality, "general"));
  } else where.push(inArray(tickets.confidentiality, ["confidential", "statutory"]));
  if (status) where.push(eq(tickets.status, status));
  const rows = await db
    .select({ t: tickets, raiser: users.displayName, employeeCode: employees.employeeCode })
    .from(tickets)
    .leftJoin(users, eq(users.id, tickets.raisedByUserId))
    .leftJoin(employees, eq(employees.id, tickets.raisedByEmployeeId))
    .where(and(...where))
    .orderBy(desc(tickets.updatedAt))
    .limit(500);
  const out = [];
  for (const r of rows) {
    const access = await canAccessTicket(ctx, db, r.t);
    if (!access) continue;
    if (view !== "mine" && access !== "handler") continue;
    out.push({ ...r.t, raiser: r.raiser, employeeCode: r.employeeCode });
  }
  return out;
}

export async function handlersFor(db: Tx, t: typeof tickets.$inferSelect) {
  const list = await usersWithPermission(db, permFor(t.confidentiality) as never);
  return list.filter((u) => !t.excludedUserIds.includes(u.id)).map((u) => ({ id: u.id, name: u.displayName }));
}
