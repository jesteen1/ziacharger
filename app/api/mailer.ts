import nodemailer from "nodemailer";
import type { Transporter } from "nodemailer";
import type { MailAttachment } from "./emailTemplates";

type GlobalWithMailer = typeof globalThis & {
  __ziachargerMailer?: Transporter;
};

const g = globalThis as GlobalWithMailer;

export function isMailConfigured(): boolean {
  const user = process.env.GMAIL_USER;
  if (!user) return false;
  // Local SMTP relay (testing): no Gmail password needed when AUTH is off.
  if (process.env.SMTP_HOST && process.env.SMTP_AUTH === "off") return true;
  return Boolean(process.env.GMAIL_APP_PASSWORD);
}

/** Cached SMTP transporter (Gmail App Password from env by default; local relay via SMTP_*). */
export function getMailer(): Transporter | null {
  const user = process.env.GMAIL_USER;
  const pass = process.env.GMAIL_APP_PASSWORD;
  const host = process.env.SMTP_HOST || "smtp.gmail.com";
  const port = Number(process.env.SMTP_PORT || 465);
  const secure = process.env.SMTP_SECURE ? process.env.SMTP_SECURE === "true" : port === 465;
  const authOff = process.env.SMTP_AUTH === "off";
  if (!user || (!authOff && !pass)) return null;

  if (!g.__ziachargerMailer) {
    g.__ziachargerMailer = nodemailer.createTransport({
      host,
      port,
      secure,
      ...(authOff ? {} : { auth: { user, pass } }),
      ...(host !== "smtp.gmail.com" ? { tls: { rejectUnauthorized: false } } : {}),
    });
  }
  return g.__ziachargerMailer;
}

export async function sendMail(options: {
  to: string;
  subject: string;
  text: string;
  html?: string;
  attachments?: MailAttachment[];
}): Promise<{ sent: boolean; error?: string }> {
  const user = process.env.GMAIL_USER;
  const transporter = getMailer();
  if (!user || !transporter) {
    return { sent: false, error: "Email is not configured" };
  }

  try {
    await transporter.sendMail({
      from: `"${process.env.MAIL_FROM_NAME || "ziacharger"}" <${user}>`,
      replyTo: process.env.MAIL_REPLY_TO || user,
      to: options.to,
      subject: options.subject,
      text: options.text,
      html: options.html,
      attachments: options.attachments,
      headers: {
        "Auto-Submitted": "auto-generated",
        "X-Auto-Response-Suppress": "All",
      },
    });
    return { sent: true };
  } catch (error) {
    console.error(
      "Mail send failed:",
      error instanceof Error ? error.message : "unknown error"
    );
    return { sent: false, error: "Unable to send email. Please try again." };
  }
}
