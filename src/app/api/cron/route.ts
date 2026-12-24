import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/server/env";
import { runJobs } from "@/server/jobs";

/** For external schedulers: `Authorization: Bearer <CRON_SECRET>`. Disabled when CRON_SECRET is empty. */
export async function GET(req: NextRequest) {
  const secret = env().CRON_SECRET;
  const given = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const ok = secret.length >= 16 && given.length === secret.length && timingSafeEqual(Buffer.from(given), Buffer.from(secret));
  if (!ok) return new NextResponse("Not found", { status: 404 });
  const result = await runJobs();
  return NextResponse.json({ ok: true, result }, { headers: { "Cache-Control": "no-store" } });
}
export const POST = GET;
export const dynamic = "force-dynamic";
export const maxDuration = 60;
