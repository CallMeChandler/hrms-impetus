"use server";
import { z } from "zod";
import { action, zDate, zId, zOptText } from "@/server/lib/action";
import { checkIn, checkOut, manualUpdate, requestCorrection, reviewCorrection } from "@/server/services/attendance";
import { formatTime } from "@/lib/dates";

export const checkInAction = action(z.object({ workMode: z.enum(["office", "wfh"]) }), async (ctx, { workMode }, db) => {
  const r = await checkIn(ctx, db, workMode);
  return { data: null, message: `Checked in at ${formatTime(r.at)}${workMode === "wfh" ? ", working from home" : ""}.` };
});

export const checkOutAction = action(z.object({}), async (ctx, _i, db) => {
  const r = await checkOut(ctx, db);
  const h = Math.floor(r.worked / 60);
  const m = r.worked % 60;
  return { data: null, message: `Checked out at ${formatTime(r.at)}. You worked ${h}h ${m}m today.` };
});

const hhmm = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time like 09:30")
  .or(z.literal(""))
  .nullish()
  .transform((v) => v || null);

export const requestCorrectionAction = action(
  z.object({
    date: zDate,
    requestedCheckIn: hhmm,
    requestedCheckOut: hhmm,
    requestedStatus: z.enum(["present", "half_day", "absent"]).nullish().transform((v) => v ?? null),
    requestedWorkMode: z.enum(["office", "wfh"]).nullish().transform((v) => v ?? null),
    reason: z.string().trim().min(3, "Add a short reason").max(500),
  }),
  async (ctx, input, db) => {
    await requestCorrection(ctx, db, input);
    return { data: null, message: "Correction request sent to HR." };
  },
);

export const reviewCorrectionAction = action(z.object({ id: zId, approve: z.boolean(), note: zOptText(500) }), async (ctx, { id, approve, note }, db) => {
  await reviewCorrection(ctx, db, id, approve, note);
  return { data: null, message: approve ? "Correction approved and attendance updated." : "Correction declined." };
});

export const manualUpdateAction = action(
  z.object({
    employeeId: zId,
    date: zDate,
    checkIn: hhmm,
    checkOut: hhmm,
    status: z.enum(["present", "half_day", "absent", "leave", "holiday"]),
    workMode: z.enum(["office", "wfh"]),
    note: zOptText(300),
  }),
  async (ctx, input, db) => {
    await manualUpdate(ctx, db, input);
    return { data: null, message: "Attendance updated." };
  },
);
