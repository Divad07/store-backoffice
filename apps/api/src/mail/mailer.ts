import { randomUUID } from "node:crypto";
import { config } from "../config.js";

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
  /** Left out = MAIL_FROM. */
  from?: string;
  replyTo?: string;
  headers?: Record<string, string>;
  /** Our own id for the email. Resend won't send the same one twice, and repeats it in its webhooks. */
  id?: string;
}

/** `temporary` problems are worth trying again later. */
export class MailError extends Error {
  constructor(message: string, readonly temporary: boolean) {
    super(message);
  }
}

function print(msg: MailMessage) {
  const line = "-".repeat(72);
  console.log(`\n${line}\n[mail] To: ${msg.to}\n[mail] Subject: ${msg.subject}\n\n${msg.text}\n${line}\n`);
}

/**
 * Send one email and return the provider's id for it, or throw a MailError. In development
 * (MAIL_DRIVER=console) emails are printed to the API logs so you can copy invite and reset links.
 * Set MAIL_DRIVER=resend and RESEND_API_KEY to send real email (Postmark or SendGrid can be added the same way).
 */
export async function deliver(msg: MailMessage): Promise<string> {
  if (config.MAIL_DRIVER === "console") {
    print(msg);
    return `console-${randomUUID()}`;
  }
  if (!config.RESEND_API_KEY) throw new MailError("RESEND_API_KEY is not set.", true);
  let res: Response;
  try {
    res = await fetch(`${config.RESEND_API_URL}/emails`, {
      method: "POST",
      headers: { Authorization: `Bearer ${config.RESEND_API_KEY}`, "Content-Type": "application/json", ...(msg.id ? { "Idempotency-Key": msg.id } : {}) },
      body: JSON.stringify({
        from: msg.from ?? config.MAIL_FROM,
        to: msg.to,
        subject: msg.subject,
        text: msg.text,
        html: msg.html,
        reply_to: msg.replyTo,
        headers: msg.headers,
        tags: msg.id ? [{ name: "email_id", value: msg.id }] : undefined,
      }),
      signal: AbortSignal.timeout(20_000),
    });
  } catch (err) {
    throw new MailError(`Resend could not be reached: ${(err as Error).message}`, true);
  }
  const body = (await res.json().catch(() => null)) as { id?: string; message?: string } | null;
  // A wrong key or an unverified domain (401, 403) can be fixed while the email waits.
  if (!res.ok) throw new MailError(`Resend refused it (${res.status}): ${body?.message ?? "no reason given"}`, [401, 403, 409, 429].includes(res.status) || res.status >= 500);
  return body?.id ?? `unknown-${randomUUID()}`;
}

/** Staff emails: sign-in codes, invites, alerts. A problem is logged and doesn't stop what the person was doing. */
export async function sendMail(msg: MailMessage): Promise<void> {
  // Without a key nobody could sign in, so the code is printed instead.
  if (config.MAIL_DRIVER === "resend" && !config.RESEND_API_KEY) return print(msg);
  await deliver(msg).catch((err: unknown) => console.error("[mail]", err instanceof Error ? err.message : err));
}
