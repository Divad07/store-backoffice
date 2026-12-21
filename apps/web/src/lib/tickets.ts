import type { BadgeTone } from "@/components/ui/panel";
import type { Note } from "./customers";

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
  createdAt: string;
}
export interface Ticket extends Omit<TicketSummary, "customer"> {
  /** What the customer asked. */
  message: string;
  customer: { id: string; name: string; email: string | null; phone: string | null };
  /** Null when that person isn't on the staff any more. */
  createdBy: string | null;
  notes: Note[];
  closedAt: string | null;
  updatedAt: string;
}
/** The 7 days include today. */
export interface TicketStats { open: number; last7Days: { opened: number; closed: number } }
