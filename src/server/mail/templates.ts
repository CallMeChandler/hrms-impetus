import "server-only";

/**
 * Branded, table-based HTML emails (work in Gmail, Outlook and Apple Mail).
 * Colours come from the Impetus Research logo: navy #002060, red #ED1C24.
 */

const NAVY = "#002060";
const RED = "#ED1C24";
const INK = "#1B2437";
const MUTED = "#5B6478";
const LINE = "#E3E7EF";
const BG = "#F3F5F9";

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

type LayoutInput = { preheader: string; title: string; bodyHtml: string; footerNote?: string };

export function layout({ preheader, title, bodyHtml, footerNote }: LayoutInput): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:0;background:${BG};-webkit-font-smoothing:antialiased;">
<span style="display:none!important;opacity:0;color:transparent;height:0;width:0;overflow:hidden;">${escapeHtml(preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BG};padding:32px 12px;">
<tr><td align="center">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;">
    <tr><td style="padding:0 4px 20px 4px;">
      <img src="cid:ir-logo" width="128" alt="Impetus Research" style="display:block;border:0;height:auto;">
    </td></tr>
    <tr><td style="background:#FFFFFF;border:1px solid ${LINE};border-radius:16px;overflow:hidden;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
        <tr><td style="height:4px;background:${NAVY};font-size:0;line-height:0;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
            <td style="height:4px;background:${NAVY};font-size:0;">&nbsp;</td>
            <td width="72" style="height:4px;background:${RED};font-size:0;">&nbsp;</td>
          </tr></table>
        </td></tr>
        <tr><td style="padding:32px 32px 28px 32px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Roboto,Helvetica,Arial,sans-serif;color:${INK};">
          <h1 style="margin:0 0 12px 0;font-size:20px;line-height:28px;font-weight:650;color:${NAVY};">${escapeHtml(title)}</h1>
          ${bodyHtml}
        </td></tr>
      </table>
    </td></tr>
    <tr><td style="padding:20px 8px 0 8px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Roboto,Helvetica,Arial,sans-serif;font-size:12px;line-height:18px;color:${MUTED};">
      ${footerNote ? `${escapeHtml(footerNote)}<br><br>` : ""}
      Impetus Research Pvt Ltd, #340, 3rd Floor, Block B, Sector 19, Dwarka, New Delhi 110075.<br>
      This message was sent by the Impetus Research HR portal.
    </td></tr>
  </table>
</td></tr></table></body></html>`;
}

const p = (html: string) => `<p style="margin:0 0 16px 0;font-size:15px;line-height:23px;color:${INK};">${html}</p>`;
const muted = (html: string) => `<p style="margin:0 0 0 0;font-size:13px;line-height:20px;color:${MUTED};">${html}</p>`;

export function button(href: string, label: string) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 20px 0;"><tr>
  <td style="border-radius:10px;background:${NAVY};">
    <a href="${escapeHtml(href)}" style="display:inline-block;padding:12px 20px;font-size:14px;font-weight:600;color:#FFFFFF;text-decoration:none;border-radius:10px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Roboto,Helvetica,Arial,sans-serif;">${escapeHtml(label)}</a>
  </td></tr></table>`;
}

export function otpEmail(opts: { code: string; name?: string | null; purpose: "login" | "stepup"; minutes: number }) {
  const digits = opts.code
    .split("")
    .map(
      (d) =>
        `<td style="width:44px;height:54px;border:1px solid ${LINE};border-radius:10px;background:#F7F9FC;text-align:center;vertical-align:middle;font-family:'SF Mono',Menlo,Consolas,'Liberation Mono',monospace;font-size:26px;font-weight:700;color:${NAVY};">${d}</td><td style="width:8px;"></td>`,
    )
    .join("");
  const greeting = opts.name ? `Hi ${escapeHtml(opts.name.split(" ")[0])},` : "Hello,";
  const intro =
    opts.purpose === "login"
      ? "Use this code to sign in to the Impetus Research HR portal."
      : "Use this code to confirm a sensitive change in the HR portal.";
  const title = opts.purpose === "login" ? "Your sign-in code" : "Confirm it's you";
  const bodyHtml = `${p(greeting)}${p(intro)}
  <table role="presentation" cellpadding="0" cellspacing="0" style="margin:4px 0 24px 0;"><tr>${digits}</tr></table>
  ${p(`The code expires in ${opts.minutes} minutes and can be used once.`)}
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:8px;border-top:1px solid ${LINE};"><tr><td style="padding-top:16px;">
  ${muted("If you didn't try to sign in, you can ignore this email. Nobody from Impetus Research will ever ask you for this code.")}
  </td></tr></table>`;
  return {
    subject: opts.purpose === "login" ? `${opts.code} is your Impetus HR sign-in code` : `${opts.code} is your confirmation code`,
    html: layout({ preheader: `${intro} It expires in ${opts.minutes} minutes.`, title, bodyHtml }),
    text: `${greeting}\n\n${intro}\n\nCode: ${opts.code}\n\nIt expires in ${opts.minutes} minutes. If you didn't request it, ignore this email.`,
  };
}

export function noticeEmail(opts: {
  title: string;
  greetingName?: string | null;
  paragraphs: string[];
  action?: { href: string; label: string };
  footerNote?: string;
}) {
  const greeting = opts.greetingName ? p(`Hi ${escapeHtml(opts.greetingName.split(" ")[0])},`) : "";
  const body = opts.paragraphs.map((x) => p(escapeHtml(x))).join("");
  const action = opts.action ? button(opts.action.href, opts.action.label) : "";
  return {
    html: layout({ preheader: opts.paragraphs[0] ?? opts.title, title: opts.title, bodyHtml: greeting + body + action, footerNote: opts.footerNote }),
    text: [opts.greetingName ? `Hi ${opts.greetingName.split(" ")[0]},` : "", ...opts.paragraphs, opts.action ? `${opts.action.label}: ${opts.action.href}` : ""]
      .filter(Boolean)
      .join("\n\n"),
  };
}
