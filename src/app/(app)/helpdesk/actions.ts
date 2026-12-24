"use server";
import { z } from "zod";
import { action, zId, zText } from "@/server/lib/action";
import * as H from "@/server/services/helpdesk";

const priority = z.enum(["low", "normal", "high", "urgent"]);

export const createTicketAction = action(
  z.object({
    category: z.string().min(1, "Choose a category"),
    subject: zText(200, "Subject"),
    description: zText(5000, "Description"),
    priority,
    attachmentFileIds: z.array(zId).max(10),
    concernsUserIds: z.array(zId).max(20),
    designatedReviewerId: zId.nullish().transform((v) => v ?? null),
  }),
  async (ctx, input, db) => {
    const t = await H.createTicket(ctx, db, input);
    return { data: { id: t.id }, message: `Sent. Your reference is ${t.refNo}.` };
  },
);

export const replyTicketAction = action(z.object({ id: zId, body: zText(5000, "Message"), internal: z.boolean(), attachmentFileIds: z.array(zId).max(10) }), async (ctx, { id, ...input }, db) => {
  await H.replyToTicket(ctx, db, id, input);
  return { data: null, message: input.internal ? "Note added." : "Reply sent." };
});

export const updateTicketAction = action(
  z.object({ id: zId, status: z.enum(H.TICKET_STATUSES).optional(), assigneeUserId: zId.nullish(), priority: priority.optional() }),
  async (ctx, { id, ...input }, db) => {
    await H.updateTicket(ctx, db, id, input);
    return { data: null, message: "Ticket updated." };
  },
);
