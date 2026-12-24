"use server";
import { z } from "zod";
import { and, ilike, ne, or } from "drizzle-orm";
import { employees } from "@/server/db/schema";
import { action } from "@/server/lib/action";
import { listNotifications, markRead } from "@/server/services/notifications";

export const searchPeople = action(z.object({ q: z.string().max(80) }), async (_ctx, { q }, db) => {
  const term = q.trim().replace(/[%_]/g, "");
  if (term.length < 2) return [];
  const rows = await db
    .select({ id: employees.id, fullName: employees.fullName, employeeCode: employees.employeeCode, email: employees.officialEmail, photoFileId: employees.photoFileId })
    .from(employees)
    .where(and(ne(employees.status, "exited"), or(ilike(employees.fullName, `%${term}%`), ilike(employees.employeeCode, `%${term}%`), ilike(employees.officialEmail, `%${term}%`))))
    .limit(8);
  return rows;
});

export const fetchNotifications = action(z.object({}), async (ctx, _i, db) => {
  const rows = await listNotifications(ctx, db, 30);
  return rows.map((r) => ({ id: r.id, title: r.title, body: r.body, link: r.link, type: r.type, readAt: r.readAt?.toISOString() ?? null, createdAt: r.createdAt.toISOString() }));
});

export const markNotificationsRead = action(z.object({ ids: z.array(z.string().uuid()).or(z.literal("all")) }), async (ctx, { ids }, db) => {
  await markRead(ctx, db, ids);
  return null;
});
