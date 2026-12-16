/**
 * The queue and log of emails to customers. An email is saved together with the order change it is about, then sent in
 * the background and tried again if that fails. Resend's webhooks report what happened to it afterwards.
 */
import { ConflictException, Injectable, NotFoundException, type OnApplicationBootstrap, type OnApplicationShutdown } from "@nestjs/common";
import type { EmailMessage, EmailStatus, Prisma } from "@prisma/client";
import { config } from "../config.js";
import { deliver, MailError } from "../mail/mailer.js";
import { prisma } from "../prisma/prisma.js";
import { getStoreSettings } from "../store/store-settings.js";

// ---------- Reading ----------

export const summaryFields = {
  id: true, kind: true, orderId: true, affiliateId: true, toEmail: true, subject: true, status: true, resent: true, lastError: true, template: { select: { name: true } },
  createdAt: true, sentAt: true, deliveredAt: true, openedAt: true, clickedAt: true, bouncedAt: true, complainedAt: true,
} satisfies Prisma.EmailMessageSelect;
type Summary = Prisma.EmailMessageGetPayload<{ select: typeof summaryFields }>;

/** Being sent takes a second, so on screen it is still waiting. */
const shownStatus = (s: EmailStatus) => (s === "SENDING" ? "queued" : (s.toLowerCase() as Lowercase<Exclude<EmailStatus, "SENDING">>));

export const emailSummary = (e: Summary) => ({
  id: e.id, kind: e.kind, name: e.template.name, orderId: e.orderId, affiliateId: e.affiliateId, toEmail: e.toEmail, subject: e.subject, status: shownStatus(e.status), resent: e.resent, lastError: e.lastError,
  createdAt: e.createdAt, sentAt: e.sentAt, deliveredAt: e.deliveredAt, openedAt: e.openedAt, clickedAt: e.clickedAt, bouncedAt: e.bouncedAt, complainedAt: e.complainedAt,
});

export async function emailsOfOrder(orderId: string) {
  return (await prisma.emailMessage.findMany({ where: { orderId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 100, select: summaryFields })).map(emailSummary);
}

export async function resendEmail(tx: Prisma.TransactionClient, orderId: string, id: string): Promise<Summary> {
  // Locked, and refused for a minute after the last time, so pressing the button twice sends one.
  await tx.$queryRaw`SELECT id FROM "order" WHERE id = ${orderId} FOR UPDATE`;
  const email = await tx.emailMessage.findFirst({ where: { id, orderId } });
  if (!email) throw new NotFoundException({ code: "EMAIL_NOT_FOUND", message: "This email doesn't exist any more." });
  const { kind, toEmail, subject, html, text } = email;
  if (!toEmail || !html) throw new ConflictException({ code: "EMAIL_ERASED", message: "The customer was deleted, so this email can't be sent again." });
  const waiting = await tx.emailMessage.count({ where: { orderId, kind, status: { in: ["QUEUED", "SENDING"] } } });
  if (waiting) throw new ConflictException({ code: "EMAIL_WAITING", message: "This email is already waiting to be sent." });
  const recent = await tx.emailMessage.count({ where: { orderId, kind, resent: true, createdAt: { gt: new Date(Date.now() - 60_000) } } });
  if (recent) throw new ConflictException({ code: "EMAIL_JUST_SENT", message: "This email was sent again a moment ago. Wait a minute before sending it once more." });
  return tx.emailMessage.create({ data: { kind, orderId, toEmail, subject, html, text, resent: true }, select: summaryFields });
}

// ---------- GDPR ----------

/** For a GDPR access request. */
export function emailsForExport(orders: Prisma.OrderWhereInput) {
  return prisma.emailMessage.findMany({
    where: { order: orders },
    orderBy: { createdAt: "asc" },
    select: { toEmail: true, subject: true, text: true, createdAt: true, sentAt: true, deliveredAt: true, openedAt: true, clickedAt: true, bouncedAt: true, complainedAt: true },
  });
}

/** GDPR erasure: the dates stay for the statistics; who got it and what it said goes. What wasn't sent yet never will be. */
export async function eraseEmails(tx: Prisma.TransactionClient, orderIds: string[]) {
  await tx.emailMessage.deleteMany({ where: { orderId: { in: orderIds }, status: "QUEUED" } });
  await tx.emailMessage.updateMany({
    where: { orderId: { in: orderIds } },
    data: { toEmail: null, subject: "", html: null, text: null, lastError: null, providerId: null },
  });
}

/** The same when an affiliate is deleted. */
export async function eraseAffiliateEmails(tx: Prisma.TransactionClient, affiliateId: string) {
  await tx.emailMessage.deleteMany({ where: { affiliateId, status: "QUEUED" } });
  await tx.emailMessage.updateMany({ where: { affiliateId }, data: { toEmail: null, subject: "", html: null, text: null, lastError: null, providerId: null } });
}

// ---------- Sending ----------

/** Minutes to wait before each new try. After the last one the email has failed. */
const RETRY_MINUTES = [1, 5, 30, 120, 480];
const POLL_MS = 10_000;
const BATCH = 10;

/** Take some emails that are due. Several API instances never take the same one. */
function claim() {
  // An email still "sending" after 5 minutes belonged to a server that stopped halfway; Resend ignores it if it did go out.
  return prisma.$queryRaw<EmailMessage[]>`
    UPDATE email_message SET status = 'SENDING', attempts = attempts + 1, "nextAttemptAt" = (now() AT TIME ZONE 'UTC') + interval '5 minutes'
    WHERE id IN (
      SELECT id FROM email_message WHERE status IN ('QUEUED', 'SENDING') AND "nextAttemptAt" <= (now() AT TIME ZONE 'UTC')
      ORDER BY "createdAt" LIMIT ${BATCH}::int FOR UPDATE SKIP LOCKED
    ) RETURNING *`;
}

/** "Formosa Goods" <no-reply@…>: the address we may send from, under the store's name. */
function sender(storeName: string): string {
  const address = /<([^>]+)>/.exec(config.MAIL_FROM)?.[1] ?? config.MAIL_FROM.trim();
  return `"${storeName.replace(/["\\<>\r\n]/g, "")}" <${address}>`;
}

async function sendOne(claimed: EmailMessage): Promise<void> {
  const { id, attempts } = claimed;
  // Read again: the customer may have been erased while earlier emails in the batch were sent.
  const email = await prisma.emailMessage.findUnique({ where: { id } });
  if (!email?.toEmail || !email.html || !email.text) return void (await prisma.emailMessage.deleteMany({ where: { id, status: "SENDING", toEmail: null } }));
  try {
    const store = await getStoreSettings();
    const providerId = await deliver({ id, to: email.toEmail, subject: email.subject, html: email.html, text: email.text, from: sender(store.name), replyTo: store.contactEmail ?? undefined });
    await prisma.emailMessage.updateMany({ where: { id, sentAt: null }, data: { sentAt: new Date() } });
    // An email erased meanwhile stays erased.
    await prisma.emailMessage.updateMany({ where: { id, toEmail: { not: null } }, data: { providerId, lastError: null } });
    // The webhook can be faster than we are, and then its status must stay.
    await prisma.emailMessage.updateMany({ where: { id, status: "SENDING" }, data: { status: "SENT" } });
  } catch (err) {
    const wait = err instanceof MailError && !err.temporary ? undefined : RETRY_MINUTES[attempts - 1];
    const message = (err instanceof Error ? err.message : String(err)).slice(0, 500);
    console.error(`[mail] email ${id}, try ${attempts}: ${message}`);
    await prisma.emailMessage.updateMany({
      where: { id, status: "SENDING" },
      data: wait === undefined ? { status: "FAILED", lastError: message } : { status: "QUEUED", lastError: message, nextAttemptAt: new Date(Date.now() + wait * 60_000) },
    });
  }
}

let running: Promise<void> | null = null;
let again = false;
let stopped = false;

async function run() {
  do {
    again = false;
    for (let batch = await claim(); batch.length; batch = stopped ? [] : await claim()) {
      // One after the other: Resend only accepts a few per second.
      for (const email of batch) await sendOne(email);
    }
  } while (again && !stopped);
}

/** Send what is waiting now, instead of at the next check. */
export function kickQueue(): void {
  if (stopped) return;
  if (running) {
    again = true;
    return;
  }
  running = run()
    .catch((err: unknown) => console.error("[mail] the queue stopped, it will try again", err))
    .finally(() => { running = null; });
}

@Injectable()
export class EmailQueue implements OnApplicationBootstrap, OnApplicationShutdown {
  private timer?: NodeJS.Timeout;

  onApplicationBootstrap() {
    this.timer = setInterval(kickQueue, POLL_MS);
    kickQueue();
  }

  async onApplicationShutdown() {
    stopped = true;
    clearInterval(this.timer);
    await running;
  }
}

// ---------- What happened to it afterwards ----------

const IN_ORDER: EmailStatus[] = ["QUEUED", "SENDING", "FAILED", "SENT", "DELIVERED", "OPENED", "CLICKED", "BOUNCED", "COMPLAINED"];
type DateField = "sentAt" | "deliveredAt" | "openedAt" | "clickedAt" | "bouncedAt" | "complainedAt";
const EVENTS = new Map<string, { status: EmailStatus; date?: DateField }>([
  ["email.sent", { status: "SENT", date: "sentAt" }],
  ["email.delivered", { status: "DELIVERED", date: "deliveredAt" }],
  ["email.opened", { status: "OPENED", date: "openedAt" }],
  ["email.clicked", { status: "CLICKED", date: "clickedAt" }],
  ["email.bounced", { status: "BOUNCED", date: "bouncedAt" }],
  ["email.suppressed", { status: "BOUNCED", date: "bouncedAt" }],
  ["email.complained", { status: "COMPLAINED", date: "complainedAt" }],
  ["email.failed", { status: "FAILED" }],
]);

/**
 * Record one webhook event. They can arrive twice or in the wrong order: the first date is kept, and the
 * status only moves forward. Emails we don't know, such as sign-in codes, are ignored.
 */
export async function recordEvent(event: { type: string; at: Date; emailId?: string; providerId?: string; reason?: string }): Promise<void> {
  const known = EVENTS.get(event.type);
  const ids = [...(event.emailId ? [{ id: event.emailId }] : []), ...(event.providerId ? [{ providerId: event.providerId }] : [])];
  if (!known || !ids.length) return;
  const { status, date } = known;
  // Once the customer is erased nothing more is recorded.
  const where: Prisma.EmailMessageWhereInput = { OR: ids, toEmail: { not: null } };
  if (date) await prisma.emailMessage.updateMany({ where: { AND: [where, { [date]: null }] }, data: { [date]: event.at } });
  // "Failed" comes after Resend accepted it, so it does replace "sent".
  const earlier = status === "FAILED" ? (["QUEUED", "SENDING", "SENT"] as const) : IN_ORDER.slice(0, IN_ORDER.indexOf(status));
  const bad = status === "BOUNCED" || status === "FAILED";
  await prisma.emailMessage.updateMany({
    where: { ...where, status: { in: [...earlier] } },
    data: { status, ...(bad ? { lastError: event.reason?.slice(0, 500) ?? null } : {}) },
  });
}
