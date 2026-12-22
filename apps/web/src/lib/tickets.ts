import type { BadgeTone } from "@/components/ui/panel";
import type { Note } from "./customers";
import type { EmailStatus } from "./emails";
import type { ReturnLink } from "./orders";

export type TicketStatus = "open" | "closed";
export const TICKET_STATUSES: Record<TicketStatus, { label: string; tone: BadgeTone }> = {
  open: { label: "Open", tone: "attention" },
  closed: { label: "Closed", tone: "neutral" },
};

/** What people call it. */
export const ticketName = (t: { number: number }) => `T-${t.number}`;

export interface TicketSummary {
  id: string;
  number: number;
  subject: string;
  status: TicketStatus;
  customer: { id: string; name: string };
  order: { id: string; number: number } | null;
  /** The customer spoke last and nobody answered yet. */
  needsReply: boolean;
  lastMessageAt: string;
  /** The last thing said, shortened; the question when nothing was said since. */
  last: { from: MessageFrom; text: string };
  createdAt: string;
}
export type MessageFrom = "customer" | "staff";
export interface TicketMessage {
  id: string;
  from: MessageFrom;
  text: string;
  /** Who replied, or who wrote down what the customer said. Null when they left the staff. */
  author: string | null;
  /** Null when it wasn't emailed. */
  email: { to: string | null; status: EmailStatus; error: string | null } | null;
  createdAt: string;
}
export interface Ticket extends Omit<TicketSummary, "customer" | "last"> {
  /** What the customer asked. */
  message: string;
  customer: { id: string; name: string; email: string | null; phone: string | null };
  /** Null when that person isn't on the staff any more. */
  createdBy: string | null;
  notes: Note[];
  /** Returns (RMA) started from it, oldest first. */
  returns: ReturnLink[];
  /** Oldest first, after the question. */
  messages: TicketMessage[];
  closedAt: string | null;
  updatedAt: string;
}
/** The 7 days include today. */
export interface TicketStats { open: number; needsReply: number; last7Days: { opened: number; closed: number } }

export interface CannedReply { id: string; title: string; text: string; createdBy: string | null; updatedAt: string }

/** The fields a canned reply can use, filled in from the ticket when it is put in a reply. */
export const REPLY_FIELDS = [
  { key: "first_name", label: "Customer's first name" },
  { key: "customer_name", label: "Customer's full name" },
  { key: "ticket_number", label: "Ticket number" },
  { key: "order_number", label: "Order number" },
  { key: "my_name", label: "Your name" },
  { key: "store_name", label: "Store name" },
] as const;

/** Fields the ticket has nothing for stay as they are, so the person sees what is left to write. */
export function fillReply(text: string, t: { number: number; customer: { name: string }; order: { number: number } | null }, me: { name: string; storeName: string }): string {
  const values: Record<string, string | undefined> = {
    first_name: t.customer.name.trim().split(/\s+/)[0],
    customer_name: t.customer.name,
    ticket_number: ticketName(t),
    order_number: t.order ? `#${t.order.number}` : undefined,
    my_name: me.name,
    store_name: me.storeName,
  };
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (whole, key: string) => values[key] ?? whole);
}
/** The first field that is still to be filled in, like {{order_number}}. */
export const unfilledField = (text: string) => /\{\{\s*\w+\s*\}\}/.exec(text)?.[0] ?? null;
