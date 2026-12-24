/**
 * Starts the in-process background worker (queued email, scheduled announcements, daily notices)
 * when the Node.js server boots. Set DISABLE_BACKGROUND_WORKER=true on platforms where an external
 * scheduler calls /api/cron instead (for example serverless hosting).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.DISABLE_BACKGROUND_WORKER === "true") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const g = globalThis as unknown as { __irWorker?: NodeJS.Timeout };
  if (g.__irWorker) return;
  const { runJobs } = await import("./server/jobs");
  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      await runJobs();
    } catch (e) {
      console.error("[worker] tick failed:", e instanceof Error ? e.message : e);
    } finally {
      busy = false;
    }
  };
  g.__irWorker = setInterval(tick, 60_000);
  setTimeout(tick, 15_000);
}
