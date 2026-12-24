import { z } from "zod";
import { SUPERADMIN_EMAILS } from "./permissions";

/** Exact company domain. Subdomains and look-alikes (impetus-research.com.evil.io) are rejected. */
export const COMPANY_EMAIL_REGEX = /^[A-Za-z0-9._%+-]+@impetus-research\.com$/;

export function normalizeEmail(raw: string): string {
  return raw.normalize("NFKC").trim().toLowerCase();
}

export function isSuperadminEmail(email: string): boolean {
  return (SUPERADMIN_EMAILS as readonly string[]).includes(normalizeEmail(email));
}

export type EmailCheck = { ok: true; email: string } | { ok: false; email: string; reason: string };

/**
 * Every account must use an @impetus-research.com address. The only external exception is the
 * explicitly authorised Superadmin Gmail address.
 */
export function checkAllowedEmail(raw: string): EmailCheck {
  const email = normalizeEmail(raw);
  if (!z.email().safeParse(email).success) {
    return { ok: false, email, reason: "Enter a valid email address." };
  }
  if (isSuperadminEmail(email)) return { ok: true, email };
  if (!COMPANY_EMAIL_REGEX.test(email)) {
    return { ok: false, email, reason: "Use your @impetus-research.com email address." };
  }
  return { ok: true, email };
}
