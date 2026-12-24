"use server";
import { z } from "zod";
import { action, zDate, zId, zOptText, zText } from "@/server/lib/action";
import * as L from "@/server/services/leave";

const session = z.enum(["full", "first_half", "second_half"]);
const range = { leaveTypeId: zId, startDate: zDate, endDate: zDate, startSession: session, endSession: session };

export const previewLeaveAction = action(z.object(range), async (ctx, input, db) => L.previewLeave(ctx, db, input));

export const applyLeaveAction = action(z.object({ ...range, reason: zText(1000, "Reason"), attachmentFileId: zId.nullish().transform((v) => v ?? null) }), async (ctx, input, db) => {
  await L.applyLeave(ctx, db, input);
  return { data: null, message: "Leave request sent." };
});

export const cancelLeaveAction = action(z.object({ id: zId }), async (ctx, { id }, db) => {
  await L.cancelLeave(ctx, db, id);
  return { data: null, message: "Leave cancelled." };
});

export const reviewLeaveAction = action(z.object({ id: zId, decision: z.enum(["approve", "reject", "clarify"]), note: zOptText(500) }), async (ctx, { id, decision, note }, db) => {
  await L.reviewLeave(ctx, db, id, decision, note);
  return { data: null, message: decision === "approve" ? "Leave approved." : decision === "reject" ? "Leave rejected." : "Question sent to the employee." };
});

export const replyClarificationAction = action(z.object({ id: zId, reply: zText(1000, "Reply") }), async (ctx, { id, reply }, db) => {
  await L.respondToClarification(ctx, db, id, reply);
  return { data: null, message: "Reply sent." };
});

const days = z
  .string()
  .regex(/^-?\d{1,3}(\.\d{1,2})?$/, "Use a number of days, like 1.5")
  .or(z.literal(""));

export const adjustBalanceAction = action(
  z.object({ employeeId: zId, leaveTypeId: zId, year: z.number().int().min(2000).max(2100), allocatedOverride: days.nullish().transform((v) => v || null), carriedForward: days, adjustment: days, reason: zText(300, "Reason") }),
  async (ctx, input, db) => {
    await L.adjustBalance(ctx, db, input);
    return { data: null, message: "Balance updated." };
  },
);
