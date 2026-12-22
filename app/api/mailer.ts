import nodemailer from "nodemailer";
import type { Transporter } from "nodemailer";
import type { MailAttachment } from "./emailTemplates";

type GlobalWithMailer = typeof globalThis & {
  __ziachargerMailer?: Transporter;
};

const g = globalThis as GlobalWithMailer;

export function isMailConfigured(): boolean {
  return Boolean(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD);
}

/** Cached Gmail SMTP transporter (App Password from env; never returned to clients). */
export function getMailer(): Transporter | null {
  const user = process.env.GMAIL_USER;
  const pass = process.env.GMAIL_APP_PASSWORD;
  if (!user || !pass) return null;

  if (!g.__ziachargerMailer) {
    g.__ziachargerMailer = nodemailer.createTransport({
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      auth: { user, pass },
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
      from: `"ziacharger" <${user}>`,
      to: options.to,
      subject: options.subject,
      text: options.text,
      html: options.html,
      attachments: options.attachments,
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
