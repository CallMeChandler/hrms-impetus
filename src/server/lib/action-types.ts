/** Shared (client + server) shape returned by every server action. */
export type ActionResult<T = unknown> =
  | { ok: true; data: T; message?: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string>; stepUp?: boolean };
