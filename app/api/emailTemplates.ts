import { EMAIL_LOGO_BASE64 } from "./emailLogo.ts";

export interface MailAttachment {
  filename: string;
  content: Buffer;
  cid: string;
  contentType?: string;
}

export interface BuiltEmail {
  subject: string;
  text: string;
  html: string;
  attachments: MailAttachment[];
}

const LOGO_CID = "ziacharger-logo";

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function getLogoAttachment(): MailAttachment {
  return {
    filename: "ziacharger-logo.png",
    content: Buffer.from(EMAIL_LOGO_BASE64, "base64"),
    cid: LOGO_CID,
    contentType: "image/png",
  };
}

/** Shared dark emerald ziacharger email shell (tables + inline CSS for Gmail). */
function renderShell(options: { preheader: string; contentHtml: string }): string {
  const preheader = escapeHtml(options.preheader);
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="dark">
  <meta name="supported-color-schemes" content="dark">
  <title>ziacharger</title>
</head>
<body style="margin:0;padding:0;background-color:#020617;color:#e2e8f0;">
  <div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;color:#020617;">${preheader}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#020617;">
    <tr>
      <td align="center" style="padding:28px 12px 36px 12px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background-color:#0b1220;border:1px solid #1e293b;border-radius:22px;overflow:hidden;">
          <tr>
            <td style="padding:22px 28px;background-color:#0f172a;border-bottom:1px solid #1e293b;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td align="left" style="vertical-align:middle;">
                    <img src="cid:${LOGO_CID}" width="210" height="44" alt="ziacharger" style="display:block;border:0;outline:none;text-decoration:none;width:210px;height:44px;">
                  </td>
                  <td align="right" style="vertical-align:middle;">
                    <span style="display:inline-block;padding:5px 10px;border-radius:999px;background-color:#022c22;border:1px solid #065f46;color:#6ee7b7;font-family:Arial,Helvetica,sans-serif;font-size:9px;font-weight:700;letter-spacing:1.5px;white-space:nowrap;">EV CHARGER STATION</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:30px 30px 4px 30px;">
              ${options.contentHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:8px 30px 26px 30px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#020617;border:1px solid #1e293b;border-radius:14px;">
                <tr>
                  <td style="padding:12px 15px;font-family:Arial,Helvetica,sans-serif;font-size:11px;color:#94a3b8;line-height:1.8;">
                    <span style="color:#34d399;font-weight:700;">✓</span> 1,526 chargers across 763 districts &nbsp;·&nbsp; <span style="color:#34d399;font-weight:700;">✓</span> Live charger status<br>
                    <span style="color:#34d399;font-weight:700;">✓</span> 50 m driver reports &nbsp;·&nbsp; <span style="color:#34d399;font-weight:700;">✓</span> Repairs within 3 hours
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:18px 30px 22px 30px;background-color:#0f172a;border-top:1px solid #1e293b;">
              <p style="margin:0 0 4px;font-family:Arial,Helvetica,sans-serif;font-size:11px;color:#94a3b8;line-height:1.6;">
                ziacharger — EV Charger Station Finder &amp; Zia Agent
              </p>
              <p style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:10px;color:#64748b;line-height:1.6;">
                Zoho Developer Community Hackathon 2026 · This is an automated email, please don't reply.
              </p>
            </td>
          </tr>
        </table>
        <p style="margin:16px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:10px;color:#334155;">© 2026 ziacharger</p>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function buildOtpEmail(options: {
  name: string;
  otp: string;
  ttlMinutes?: number;
}): BuiltEmail {
  const name = escapeHtml(options.name.trim() || "there");
  const otp = escapeHtml(options.otp);
  const ttl = options.ttlMinutes ?? 10;

  // Inbox-focused transactional layout: simple light HTML, no embedded image
  // and no promotional blocks (those are reserved for the thank-you email).
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>ziacharger verification code</title>
</head>
<body style="margin:0;padding:0;background-color:#ffffff;color:#0f172a;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#ffffff;">
    <tr>
      <td align="center" style="padding:24px 12px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;">
          <tr>
            <td style="padding:0 0 14px 2px;font-family:Arial,Helvetica,sans-serif;font-size:18px;font-weight:700;color:#059669;">ziacharger</td>
          </tr>
          <tr>
            <td style="padding:18px 20px;border:1px solid #e2e8f0;border-radius:12px;background-color:#f8fafc;">
              <p style="margin:0 0 14px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#0f172a;">Hi ${name},</p>
              <p style="margin:0 0 18px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#334155;">Use this 6-digit code to verify your email and finish creating your ziacharger account:</p>
              <p style="margin:0 0 18px;font-family:'Courier New',Consolas,monospace;font-size:34px;line-height:1.2;font-weight:700;letter-spacing:8px;color:#0f172a;">${otp}</p>
              <p style="margin:0 0 12px;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#334155;">This code expires in ${ttl} minutes.</p>
              <p style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.5;color:#64748b;">If you didn't request this code, you can ignore this email. Never share this code with anyone.</p>
            </td>
          </tr>
          <tr>
            <td style="padding:14px 2px 0;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.5;color:#64748b;">This is an automated message from ziacharger. Please don't reply to this email.</td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return {
    subject: `Your ziacharger verification code is ${otp}`,
    text: `Hi ${options.name.trim() || "there"},\n\nUse this code to verify your email and finish creating your ziacharger account:\n\n${otp}\n\nThis code expires in ${ttl} minutes.\nIf you didn't request this code, you can ignore this email. Never share this code with anyone.\n\n— ziacharger`,
    html,
    attachments: [],
  };
}

export function buildThankYouEmail(options: {
  name: string;
  stationName: string;
  ticketId: string;
}): BuiltEmail {
  const name = escapeHtml(options.name.trim() || "there");
  const station = escapeHtml(options.stationName);
  const ticket = escapeHtml(options.ticketId || "—");

  const contentHtml = `
    <p style="margin:0 0 8px;font-family:'Courier New',Consolas,monospace;font-size:11px;letter-spacing:2px;color:#34d399;font-weight:700;">TICKET RESOLVED</p>
    <h1 style="margin:0 0 12px;font-family:'Segoe UI',Arial,Helvetica,sans-serif;font-size:26px;line-height:1.25;color:#f8fafc;font-weight:700;">Thank you for your report 🙌</h1>
    <p style="margin:0 0 18px;font-family:'Segoe UI',Arial,Helvetica,sans-serif;font-size:14px;line-height:1.65;color:#94a3b8;">
      Hi ${name}, thanks to your report our maintenance team fixed the charger — it is back to <strong style="color:#34d399;">Available</strong>.
    </p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
      <tr>
        <td style="padding:16px 18px;background-color:#020617;border:1px solid #134e4a;border-radius:16px;">
          <p style="margin:0 0 4px;font-family:'Courier New',Consolas,monospace;font-size:10px;letter-spacing:1.5px;color:#34d399;">STATION FIXED</p>
          <p style="margin:0 0 8px;font-family:'Segoe UI',Arial,Helvetica,sans-serif;font-size:18px;line-height:1.3;color:#ffffff;font-weight:700;">${station}</p>
          <p style="margin:0;font-family:'Courier New',Consolas,monospace;font-size:11px;color:#94a3b8;">Ticket <strong style="color:#e2e8f0;">${ticket}</strong> is closed — the charger is back in service.</p>
        </td>
      </tr>
    </table>
    <p style="margin:18px 0 0;font-family:'Segoe UI',Arial,Helvetica,sans-serif;font-size:13px;line-height:1.65;color:#94a3b8;">
      Your report helped other drivers find a working charger. Drive safe! ⚡
    </p>`;

  return {
    subject: `Thank you for reporting the charger at ${options.stationName}`,
    text: `Hi ${options.name.trim() || "there"},\n\nThank you for reporting the problem at ${options.stationName}${options.ticketId ? ` (ticket ${options.ticketId})` : ""}.\nOur maintenance team has closed the ticket and the charger is back in service.\n\nYour report helped other drivers find a working charger.\n\n— ziacharger · EV Charger Station`,
    html: renderShell({
      preheader: `Your report fixed ${options.stationName} — the charger is back in service.`,
      contentHtml,
    }),
    attachments: [getLogoAttachment()],
  };
}
