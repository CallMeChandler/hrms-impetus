import "server-only";
import path from "node:path";
import nodemailer, { type Transporter } from "nodemailer";
import { env, isProd, smtpConfigured } from "../env";

let transporter: Transporter | null = null;

function transport(): Transporter {
  if (transporter) return transporter;
  const e = env();
  transporter = nodemailer.createTransport({
    host: e.SMTP_HOST,
    port: e.SMTP_PORT,
    secure: e.SMTP_SECURE,
    auth: { user: e.SMTP_USER, pass: e.SMTP_PASSWORD },
    pool: true,
    maxConnections: 3,
  });
  return transporter;
}

export type OutgoingMail = {
  to: string;
  subject: string;
  html: string;
  text?: string;
  attachments?: { filename: string; content: Buffer; contentType: string }[];
};

export class MailNotConfigured extends Error {
  constructor() {
    super("Email delivery isn't configured yet. Add the SMTP settings to the server environment.");
  }
}

/** Sends immediately. Throws when SMTP is missing (except in development, where it logs a stub). */
export async function sendMailNow(mail: OutgoingMail) {
  if (!smtpConfigured()) {
    if (isProd()) throw new MailNotConfigured();
    console.info(`[mail:dev] SMTP not configured; not sending "${mail.subject.replace(/\d{6}/g, "******")}" to ${mail.to}`);
    return { messageId: "dev-not-sent" };
  }
  const info = await transport().sendMail({
    from: env().MAIL_FROM,
    to: mail.to,
    subject: mail.subject,
    html: mail.html,
    text: mail.text,
    attachments: [
      { filename: "logo.png", path: path.join(process.cwd(), "assets", "logo.png"), cid: "ir-logo" },
      ...(mail.attachments ?? []),
    ],
  });
  return { messageId: info.messageId };
}
