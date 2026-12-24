import "server-only";
import type { Tx } from "../db";
import type { tickets } from "../db/schema";
import { can, type Ctx } from "../auth/context";

export type TicketAccess = "raiser" | "handler" | null;

/**
 * Access rules for helpdesk tickets:
 * - The raiser always sees their own ticket (but never internal notes).
 * - Anyone named in the complaint (excludedUserIds) is denied, whatever permissions they hold,
 *   including a Superadmin.
 * - A ticket escalated to a designated reviewer is visible ONLY to that reviewer.
 * - Otherwise: general → grievances.manage; confidential → grievances.confidential;
 *   statutory (e.g. POSH) → grievances.statutory.
 */
export async function canAccessTicket(ctx: Ctx, _db: Tx, t: typeof tickets.$inferSelect): Promise<TicketAccess> {
  if (t.raisedByUserId === ctx.user.id) return "raiser";
  if (t.excludedUserIds.includes(ctx.user.id)) return null;
  if (t.designatedReviewerId) return t.designatedReviewerId === ctx.user.id ? "handler" : null;
  if (t.confidentiality === "statutory") return can(ctx, "grievances.statutory") ? "handler" : null;
  if (t.confidentiality === "confidential") return can(ctx, "grievances.confidential") ? "handler" : null;
  return can(ctx, "grievances.manage") ? "handler" : null;
}
