/** Support tickets: what a customer asked, the order it is about, the conversation, and the notes staff add until it is closed. */
import { ConflictException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { Prisma, type TicketStatus } from "@prisma/client";
import { z } from "zod";
import { can } from "../common/rbac.js";
import { findCustomer, toNote } from "../customers/customers.js";
import { shownStatus } from "../marketing/emails.js";
import { ordersOf } from "../orders/orders.js";
import { prisma } from "../prisma/prisma.js";

const requiredText = (max: number, label: string) =>
  z.string(`Enter ${label}`).trim().min(1, `Enter ${label}`).max(max, `Use ${max} characters or fewer for ${label}`);

export const ticketSchema = z.object({
  subject: requiredText(200, "a subject"),
  message: requiredText(5000, "what the customer asked"),
  orderId: z.string().nullish().transform((v) => v || null),
});
export type TicketInput = z.infer<typeof ticketSchema>;
export const newTicketSchema = ticketSchema.extend({ customerId: z.string("Choose a customer").min(1, "Choose a customer") });
export const versionSchema = z.object({ updatedAt: z.iso.datetime() });

/** What people call it: T-101. */
export const ticketName = (number: number) => `T-${number}`;
/** "T-101", "#101" or "101". A longer number doesn't fit the column. */
export const ticketNumber = (q: string) => (/^(t-?|#)?\d{1,9}$/i.test(q) ? Number(q.replace(/\D/g, "")) : null);

export const summarySelect = {
  id: true, number: true, subject: true, status: true, needsReply: true, lastMessageAt: true, createdAt: true,
  customer: { select: { id: true, name: true } },
  order: { select: { id: true, number: true } },
  // For the line under the subject in the inbox: the last thing said, or the question when nothing was said since.
  message: true,
  messages: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1, select: { from: true, text: true } },
} satisfies Prisma.TicketSelect;
type Summary = Prisma.TicketGetPayload<{ select: typeof summarySelect }>;
const PREVIEW = 160;
export const toSummary = ({ message, messages, ...t }: Summary) => {
  const last = messages[0];
  const text = (last?.text ?? message).replace(/\s+/g, " ").trim();
  return { ...t, status: t.status.toLowerCase(), last: { from: last?.from.toLowerCase() ?? "customer", text: text.length > PREVIEW ? `${text.slice(0, PREVIEW - 1)}…` : text } };
};

const include = {
  customer: { select: { id: true, name: true, email: true, phone: true } },
  order: { select: { id: true, number: true } },
  createdBy: { select: { name: true } },
  returns: { orderBy: { number: "asc" }, select: { id: true, number: true, status: true } },
  notes: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], include: { author: { select: { name: true } } } },
  messages: {
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    include: { author: { select: { name: true } }, email: { select: { toEmail: true, status: true, lastError: true } } },
  },
} satisfies Prisma.TicketInclude;
export type FullTicket = Prisma.TicketGetPayload<{ include: typeof include }>;

export async function findTicket(id: string): Promise<FullTicket> {
  const ticket = await prisma.ticket.findUnique({ where: { id }, include });
  if (!ticket) throw new NotFoundException({ code: "TICKET_NOT_FOUND", message: "This ticket doesn't exist any more." });
  return ticket;
}

export const toDetail = (t: FullTicket) => ({
  id: t.id,
  number: t.number,
  subject: t.subject,
  message: t.message,
  status: t.status.toLowerCase(),
  customer: t.customer,
  order: t.order,
  createdBy: t.createdBy?.name ?? null,
  /** Returns (RMA) started from it, oldest first. */
  returns: t.returns.map((r) => ({ id: r.id, number: r.number, status: r.status.toLowerCase() })),
  notes: t.notes.map(toNote),
  /** Oldest first, after the question. */
  messages: t.messages.map((m) => ({
    id: m.id,
    from: m.from.toLowerCase(),
    text: m.text,
    author: m.author?.name ?? null,
    /** Null when it wasn't emailed. */
    email: m.email && { to: m.email.toEmail, status: shownStatus(m.email.status), error: m.email.lastError },
    createdAt: m.createdAt,
  })),
  needsReply: t.needsReply,
  lastMessageAt: t.lastMessageAt,
  closedAt: t.closedAt,
  createdAt: t.createdAt,
  updatedAt: t.updatedAt,
});

/** A ticket can only be about an order of the same customer, picked by someone who may see orders. */
async function checkOrder(orderId: string, customerId: string, role: string) {
  if (!(await can(role, "orders", "view"))) throw new ForbiddenException({ code: "FORBIDDEN", message: "Your role can't link orders." });
  const customer = await findCustomer(prisma, customerId);
  const order = await prisma.order.findFirst({ where: { AND: [{ id: orderId }, ordersOf(customer)] }, select: { id: true } });
  if (!order) throw new ConflictException({ code: "ORDER_NOT_THEIRS", message: `That order isn't one of ${customer.name}'s. Choose another one.` });
}

export async function createTicket({ customerId, ...input }: z.infer<typeof newTicketSchema>, by: { id: string; role: string }) {
  if (!(await can(by.role, "customers", "view"))) throw new ForbiddenException({ code: "FORBIDDEN", message: "Your role can't look up customers, so it can't add tickets." });
  await findCustomer(prisma, customerId);
  if (input.orderId) await checkOrder(input.orderId, customerId, by.role);
  return prisma.ticket.create({ data: { ...input, customerId, createdById: by.id }, include }).catch((err: unknown) => {
    // Erased between the check and the save.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2003") throw new ConflictException({ code: "CUSTOMER_NOT_FOUND", message: "This customer was just deleted. Choose another one." });
    throw err;
  });
}

/** Saves a change, unless someone else changed the ticket since `updatedAt`. */
async function change(ticket: FullTicket, updatedAt: string, data: Prisma.TicketUncheckedUpdateManyInput) {
  const { count } = await prisma.ticket.updateMany({ where: { id: ticket.id, updatedAt: new Date(updatedAt) }, data });
  if (!count) throw new ConflictException({ code: "TICKET_CHANGED", message: `Someone else just changed ticket ${ticketName(ticket.number)}. Reload to see where it is now.` });
  return findTicket(ticket.id);
}

export async function editTicket(ticket: FullTicket, updatedAt: string, input: TicketInput, role: string) {
  if (input.orderId && input.orderId !== ticket.order?.id) await checkOrder(input.orderId, ticket.customer.id, role);
  return change(ticket, updatedAt, input);
}

export async function setStatus(ticket: FullTicket, updatedAt: string, status: TicketStatus) {
  if (ticket.status === status) throw new ConflictException({ code: "NOT_POSSIBLE", message: `Ticket ${ticketName(ticket.number)} is already ${status.toLowerCase()}. Reload to see where it is now.` });
  return change(ticket, updatedAt, { status, closedAt: status === "CLOSED" ? new Date() : null });
}

/** For a GDPR access request. Who on the staff wrote what is left out. Deleting the customer deletes their tickets. */
export async function ticketsForExport(customerId: string) {
  const tickets = await prisma.ticket.findMany({ where: { customerId }, include, orderBy: { number: "asc" } });
  return tickets.map((t) => ({
    number: ticketName(t.number), subject: t.subject, message: t.message, status: t.status.toLowerCase(), order: t.order?.number ?? null,
    createdAt: t.createdAt, closedAt: t.closedAt, notes: t.notes.map(({ text, createdAt }) => ({ text, createdAt })),
    conversation: t.messages.map((m) => ({ from: m.from === "STAFF" ? "store" : "customer", text: m.text, createdAt: m.createdAt })),
  }));
}
