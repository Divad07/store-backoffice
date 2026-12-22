/**
 * The conversation on a ticket. A staff reply is emailed to the customer with the "Support reply" template;
 * what the customer says back (by email, phone or chat) is written down by staff.
 */
import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { ORIGINALS } from "../marketing/defaults.js";
import { kickQueue } from "../marketing/emails.js";
import { escapeHtml, layoutHtml, publishedText, render, storeValues, SUPPORT_REPLY, withImages, type Values } from "../marketing/templates.js";
import { prisma } from "../prisma/prisma.js";
import { getStoreSettings, type StoreSettings } from "../store/store-settings.js";
import { findTicket, ticketName, type FullTicket } from "./tickets.js";

const text = z.string("Enter a message").trim().min(1, "Enter a message").max(5000, "Use 5,000 characters or fewer");

export const messageSchema = z.discriminatedUnion("from", [
  /** What the customer said somewhere else, written down by staff. */
  z.object({ from: z.literal("customer"), text }),
  z.object({
    from: z.literal("staff"),
    text,
    /** False = a reply given another way, such as on the phone: only written down. */
    send: z.boolean().default(true),
    /** Close the ticket in the same step. Needs the version the person was looking at. */
    close: z.boolean().default(false),
    updatedAt: z.iso.datetime().optional(),
  }).refine((m) => !m.close || m.updatedAt, { message: "updatedAt is needed to close the ticket", path: ["updatedAt"] }),
], "Say who the message is from");
export type MessageInput = z.infer<typeof messageSchema>;

/** A {{field}} of a canned reply that wasn't filled in, because the ticket has nothing for it. */
const LEFT_OVER = /\{\{\s*\w+\s*\}\}/;

// ---------- The email ----------

const LINK = /\bhttps?:\/\/[^\s<]+[^\s<.,:;!?)'"]/g;

/** Plain text as the HTML of the email: blank lines make paragraphs, addresses become links. */
export function replyHtml(reply: string): string {
  return reply
    .trim()
    .split(/\n\s*\n/)
    .map((paragraph) => {
      const html = escapeHtml(paragraph.trim()).replace(LINK, (url) => `<a href="${url}" style="color:#1d6b57;">${url}</a>`).replace(/\n/g, "<br>");
      return `<p style="margin:0 0 16px;">${html}</p>`;
    })
    .join("\n");
}

interface ReplyParts { customerName: string; number: number; subject: string; staffName: string; reply: string }
const replyValues = (r: ReplyParts, store: StoreSettings): Values => ({
  ...storeValues(store),
  reply: replyHtml(r.reply),
  customer_name: r.customerName,
  ticket_number: ticketName(r.number),
  ticket_subject: r.subject,
  staff_name: r.staffName,
});

/** A made-up reply, for the template's preview and test emails. */
export const sampleReplyValues = (store: StoreSettings): Values =>
  replyValues(
    {
      customerName: "Ana Reyes",
      number: 101,
      subject: "Wrong size",
      staffName: "Sam",
      reply: "Thank you for letting us know, and sorry about the mix-up. We are sending you the right size today, and you can keep the other one.\n\nYou can follow the parcel here: https://example.com/track/JD014600003828",
    },
    store,
  );

async function makeEmail(tx: Prisma.TransactionClient, parts: ReplyParts, store: StoreSettings) {
  const template = (await publishedText(tx, SUPPORT_REPLY)) ?? ORIGINALS.support_reply;
  try {
    const email = render(SUPPORT_REPLY, template, await layoutHtml(tx), replyValues(parts, store));
    return { ...email, html: await withImages(email.html) };
  } catch (err) {
    console.error(`[mail] could not make the reply to ticket ${ticketName(parts.number)}`, err);
    throw new ConflictException({ code: "EMAIL_NOT_MADE", message: "The reply can't be emailed. Check the Support reply template under Marketing." });
  }
}

// ---------- The conversation ----------

/** After a change to the conversation: who spoke last, and when. Leaves updatedAt alone, see the schema. */
async function settle(tx: Prisma.TransactionClient, ticketId: string) {
  // With no messages left, the question itself is what waits for an answer.
  await tx.$executeRaw`
    UPDATE ticket SET
      "needsReply" = COALESCE((SELECT "from" = 'CUSTOMER' FROM ticket_message WHERE "ticketId" = ${ticketId} ORDER BY "createdAt" DESC, id DESC LIMIT 1), TRUE),
      "lastMessageAt" = COALESCE((SELECT "createdAt" FROM ticket_message WHERE "ticketId" = ${ticketId} ORDER BY "createdAt" DESC, id DESC LIMIT 1), "createdAt")
    WHERE id = ${ticketId}`;
}

/** Add a message and return the ticket as it is now. `emailed` says whether a reply went into the email queue. */
export async function addMessage(ticket: FullTicket, input: MessageInput, by: { id: string; name: string }): Promise<{ ticket: FullTicket; emailed: boolean }> {
  if (input.from === "staff" && LEFT_OVER.test(input.text)) {
    const field = LEFT_OVER.exec(input.text)![0];
    throw new BadRequestException({ code: "UNFILLED_FIELD", message: `Replace ${field} with the right words before sending.` });
  }
  const store = await getStoreSettings();
  const emailed = await prisma.$transaction(async (tx) => {
    // One at a time per ticket, so pressing the button twice sends one reply.
    const [row] = await tx.$queryRaw<{ status: string }[]>`SELECT status FROM ticket WHERE id = ${ticket.id} FOR UPDATE`;
    if (!row) throw new NotFoundException({ code: "TICKET_NOT_FOUND", message: "This ticket doesn't exist any more." });
    const recent = await tx.ticketMessage.count({ where: { ticketId: ticket.id, from: input.from === "staff" ? "STAFF" : "CUSTOMER", text: input.text, createdAt: { gt: new Date(Date.now() - 60_000) } } });
    if (recent) throw new ConflictException({ code: "MESSAGE_JUST_ADDED", message: "This message was added a moment ago. Reload the page to see it." });

    if (input.from === "customer") {
      await tx.ticketMessage.create({ data: { ticketId: ticket.id, from: "CUSTOMER", text: input.text, authorId: by.id } });
      await settle(tx, ticket.id);
      // The customer wrote again, so it isn't sorted out after all.
      if (row.status === "CLOSED") await tx.ticket.update({ where: { id: ticket.id }, data: { status: "OPEN", closedAt: null } });
      return false;
    }

    let emailId: string | null = null;
    if (input.send) {
      const customer = await tx.customer.findUniqueOrThrow({ where: { id: ticket.customer.id }, select: { name: true, email: true } });
      if (!customer.email) throw new ConflictException({ code: "NO_ADDRESS", message: `${customer.name} has no email address. Save the reply without sending it, and give it to them another way.` });
      const email = await makeEmail(tx, { customerName: customer.name, number: ticket.number, subject: ticket.subject, staffName: by.name, reply: input.text }, store);
      emailId = (await tx.emailMessage.create({
        data: { kind: SUPPORT_REPLY, ticketId: ticket.id, customerId: ticket.customer.id, toEmail: customer.email, subject: email.subject, html: email.html, text: email.text },
        select: { id: true },
      })).id;
    }
    await tx.ticketMessage.create({ data: { ticketId: ticket.id, from: "STAFF", text: input.text, authorId: by.id, emailId } });
    await settle(tx, ticket.id);
    if (input.close) {
      // Refused, and the reply with it, if someone changed the ticket meanwhile.
      const { count } = await tx.ticket.updateMany({ where: { id: ticket.id, status: "OPEN", updatedAt: new Date(input.updatedAt!) }, data: { status: "CLOSED", closedAt: new Date() } });
      if (!count) throw new ConflictException({ code: "TICKET_CHANGED", message: `Someone else just changed ticket ${ticketName(ticket.number)}, so nothing was sent. Reload to see where it is now.` });
    }
    return emailId !== null;
  });
  if (emailed) kickQueue();
  return { ticket: await findTicket(ticket.id), emailed };
}

/** Only what was never emailed can be taken back: a reply the customer got stays. */
export async function removeMessage(ticket: FullTicket, messageId: string): Promise<FullTicket> {
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM ticket WHERE id = ${ticket.id} FOR UPDATE`;
    const message = await tx.ticketMessage.findFirst({ where: { id: messageId, ticketId: ticket.id }, select: { id: true, emailId: true, from: true } });
    if (!message) throw new NotFoundException({ code: "MESSAGE_NOT_FOUND", message: "This message was already deleted." });
    if (message.emailId) throw new ConflictException({ code: "MESSAGE_EMAILED", message: "This reply was emailed to the customer, so it stays. Add a note if it needs explaining." });
    await tx.ticketMessage.delete({ where: { id: message.id } });
    await settle(tx, ticket.id);
  });
  return findTicket(ticket.id);
}
