import "server-only";
import { randomInt } from "node:crypto";
import { and, desc, eq, gt, isNull } from "drizzle-orm";
import type { Tx } from "../db";
import { employees, otpChallenges, users } from "../db/schema";
import { checkAllowedEmail } from "@/lib/email-policy";
import { hmac, safeEqualHex } from "../lib/crypto";
import { countRecent, rateLimit } from "../lib/audit";
import { otpEmail } from "../mail/templates";
import { sendMailNow } from "../mail/mailer";
import { env, isProd, smtpConfigured } from "../env";

export const OTP_TTL_MINUTES = 10;
export const OTP_RESEND_COOLDOWN_SECONDS = 60;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_MAX_SENDS_PER_HOUR = 5;
export const OTP_MAX_SENDS_PER_IP_PER_HOUR = 30;
export const OTP_MAX_FAILURES_PER_15_MIN = 10;

export type Purpose = "login" | "stepup";

export type RequestResult =
  | { ok: true; cooldownSeconds: number }
  | { ok: false; error: string; retryAfterSeconds?: number };

export type VerifyResult = { ok: true; userId: string } | { ok: false; error: string };

const hashCode = (challengeId: string, code: string) => hmac(`otp:${challengeId}:${code}`);

/** Loads an account that is allowed to sign in, or null. */
export async function findSignInAccount(db: Tx, email: string) {
  const user = await db.query.users.findFirst({ where: eq(users.email, email) });
  if (!user || user.status !== "active") return null;
  if (user.employeeId) {
    const emp = await db.query.employees.findFirst({ where: eq(employees.id, user.employeeId) });
    if (!emp || emp.status === "exited") return null;
  }
  return user;
}

/**
 * Issue a one-time code. To avoid revealing which addresses have accounts, unknown or inactive
 * accounts get the same response as valid ones, but no email is sent.
 */
export async function requestOtp(
  db: Tx,
  rawEmail: string,
  purpose: Purpose,
  ip: string | null,
  deliver: (to: string, mail: ReturnType<typeof otpEmail>) => Promise<unknown> = (to, m) =>
    sendMailNow({ to, ...m }),
): Promise<RequestResult> {
  const check = checkAllowedEmail(rawEmail);
  if (!check.ok) return { ok: false, error: check.reason };
  const email = check.email;

  const last = await db.query.otpChallenges.findFirst({
    where: and(eq(otpChallenges.email, email), eq(otpChallenges.purpose, purpose)),
    orderBy: desc(otpChallenges.createdAt),
  });
  if (last) {
    const elapsed = (Date.now() - last.createdAt.getTime()) / 1000;
    if (elapsed < OTP_RESEND_COOLDOWN_SECONDS) {
      const wait = Math.ceil(OTP_RESEND_COOLDOWN_SECONDS - elapsed);
      return { ok: false, error: `Please wait ${wait} seconds before requesting another code.`, retryAfterSeconds: wait };
    }
  }
  if (ip && !(await rateLimit(db, "otp_send_ip", ip, OTP_MAX_SENDS_PER_IP_PER_HOUR, 3600))) {
    return { ok: false, error: "Too many sign-in attempts from this network. Try again in an hour.", retryAfterSeconds: 3600 };
  }
  if (!(await rateLimit(db, "otp_send_email", email, OTP_MAX_SENDS_PER_HOUR, 3600))) {
    return { ok: false, error: "Too many codes requested for this address. Try again in an hour.", retryAfterSeconds: 3600 };
  }

  const user = await findSignInAccount(db, email);
  if (!user) {
    // Same response shape; nothing is sent and no challenge is stored.
    return { ok: true, cooldownSeconds: OTP_RESEND_COOLDOWN_SECONDS };
  }

  // Invalidate any earlier open challenges for this purpose.
  await db
    .update(otpChallenges)
    .set({ consumedAt: new Date() })
    .where(and(eq(otpChallenges.email, email), eq(otpChallenges.purpose, purpose), isNull(otpChallenges.consumedAt)));

  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const [challenge] = await db
    .insert(otpChallenges)
    .values({
      email,
      purpose,
      codeHash: "pending",
      expiresAt: new Date(Date.now() + OTP_TTL_MINUTES * 60_000),
      ip,
    })
    .returning();
  await db.update(otpChallenges).set({ codeHash: hashCode(challenge.id, code) }).where(eq(otpChallenges.id, challenge.id));

  if (!isProd() && !smtpConfigured() && env().DEV_LOG_OTP) {
    // Development convenience only: never active in production builds.
    console.info(`[otp:dev] ${purpose} code for ${email}: ${code}`);
  }

  try {
    await deliver(email, otpEmail({ code, name: user.displayName, purpose, minutes: OTP_TTL_MINUTES }));
  } catch (err) {
    console.error("[otp] delivery failed:", (err as Error).message);
    await db.update(otpChallenges).set({ consumedAt: new Date() }).where(eq(otpChallenges.id, challenge.id));
    return { ok: false, error: "We couldn't send the code right now. Try again in a minute." };
  }
  return { ok: true, cooldownSeconds: OTP_RESEND_COOLDOWN_SECONDS };
}

export async function verifyOtp(db: Tx, rawEmail: string, rawCode: string, purpose: Purpose): Promise<VerifyResult> {
  const check = checkAllowedEmail(rawEmail);
  const generic = "That code isn't right or has expired. Check the latest email or request a new code.";
  if (!check.ok) return { ok: false, error: check.reason };
  const email = check.email;
  const code = rawCode.replace(/\D/g, "");
  if (code.length !== 6) return { ok: false, error: "Enter the 6-digit code from the email." };

  if ((await countRecent(db, "otp_fail_email", email, 900)) >= OTP_MAX_FAILURES_PER_15_MIN) {
    return { ok: false, error: "Too many incorrect codes. Wait 15 minutes, then request a new code." };
  }

  const challenge = await db.query.otpChallenges.findFirst({
    where: and(
      eq(otpChallenges.email, email),
      eq(otpChallenges.purpose, purpose),
      isNull(otpChallenges.consumedAt),
      gt(otpChallenges.expiresAt, new Date()),
    ),
    orderBy: desc(otpChallenges.createdAt),
  });
  if (!challenge) {
    await rateLimit(db, "otp_fail_email", email, 1_000_000, 900);
    return { ok: false, error: generic };
  }
  if (challenge.attempts >= OTP_MAX_ATTEMPTS) {
    await db.update(otpChallenges).set({ consumedAt: new Date() }).where(eq(otpChallenges.id, challenge.id));
    return { ok: false, error: "Too many incorrect attempts for this code. Request a new one." };
  }
  if (!safeEqualHex(hashCode(challenge.id, code), challenge.codeHash)) {
    const attempts = challenge.attempts + 1;
    await db
      .update(otpChallenges)
      .set({ attempts, consumedAt: attempts >= OTP_MAX_ATTEMPTS ? new Date() : null })
      .where(eq(otpChallenges.id, challenge.id));
    await rateLimit(db, "otp_fail_email", email, 1_000_000, 900);
    const left = OTP_MAX_ATTEMPTS - attempts;
    return {
      ok: false,
      error: left > 0 ? `That code isn't right. ${left} ${left === 1 ? "try" : "tries"} left.` : "Too many incorrect attempts. Request a new code.",
    };
  }

  // Single use: consume atomically (guards against a parallel replay of the same code).
  const consumed = await db
    .update(otpChallenges)
    .set({ consumedAt: new Date() })
    .where(and(eq(otpChallenges.id, challenge.id), isNull(otpChallenges.consumedAt)))
    .returning();
  if (!consumed.length) return { ok: false, error: generic };

  const user = await findSignInAccount(db, email);
  if (!user) return { ok: false, error: "This account isn't active. Contact HR." };
  return { ok: true, userId: user.id };
}
