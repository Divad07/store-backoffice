import { config } from "../config.js";

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

/**
 * Minimal mailer. In development (MAIL_DRIVER=console) emails are printed to
 * the API logs so you can copy invite and reset links. Set MAIL_DRIVER=resend
 * and RESEND_API_KEY to send real email (Postmark or SendGrid can be added the same way).
 */
export async function sendMail(msg: MailMessage): Promise<void> {
  if (config.MAIL_DRIVER === "resend" && config.RESEND_API_KEY) {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${config.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: config.MAIL_FROM, to: msg.to, subject: msg.subject, text: msg.text }),
    });
    if (!res.ok) console.error(`[mail] Resend failed (${res.status}): ${await res.text()}`);
    return;
  }
  const line = "-".repeat(72);
  console.log(`\n${line}\n[mail] To: ${msg.to}\n[mail] Subject: ${msg.subject}\n\n${msg.text}\n${line}\n`);
}
