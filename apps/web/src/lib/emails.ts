import { ApiError } from "./api";

/** What sends an email: a step of the order, staff from the order page, something about an affiliate, or a reply to a support ticket. */
export type Trigger = "order_placed" | "order_paid" | "order_shipped" | "order_delivered" | "order_returned" | "order_refunded" | "order_cancelled" | "return_approved" | "return_rejected" | "return_received" | "return_closed" | "manual" | "affiliate_welcome" | "affiliate_sale" | "affiliate_payout" | "support_reply";
export type EmailStatus = "queued" | "failed" | "sent" | "delivered" | "opened" | "clicked" | "bounced" | "complained";
type Tone = "info" | "good" | "warn" | "bad" | "neutral";

export const TRIGGERS: Record<Trigger, string> = {
  order_placed: "When an order is placed",
  order_paid: "When an order is marked as paid",
  order_shipped: "When an order is marked as shipped",
  order_delivered: "When a shipped order is marked as delivered",
  order_returned: "When an order is marked as returned",
  order_refunded: "When a refund is recorded",
  order_cancelled: "When an order is cancelled",
  return_approved: "When a return is approved",
  return_rejected: "When a return is rejected",
  return_received: "When a returned parcel is received",
  return_closed: "When a return is completed",
  manual: "When staff send it from the order page",
  affiliate_welcome: "When an affiliate is added",
  affiliate_sale: "When an order is placed with an affiliate's code",
  affiliate_payout: "When a payout to an affiliate is recorded",
  support_reply: "When staff reply to a support ticket",
};
/** Only one, always on: staff write each reply on the ticket. It can't be chosen for a new template. */
export const SUPPORT_REPLY = "support_reply";
/** These go to the affiliate, not to a customer. */
export const toAffiliate = (trigger: string) => trigger.startsWith("affiliate_");

export const STATUSES: Record<EmailStatus, { label: string; tone: Tone }> = {
  queued: { label: "Waiting", tone: "warn" },
  sent: { label: "Sent", tone: "info" },
  delivered: { label: "Delivered", tone: "good" },
  opened: { label: "Opened", tone: "good" },
  clicked: { label: "Clicked", tone: "good" },
  bounced: { label: "Bounced", tone: "bad" },
  complained: { label: "Marked as spam", tone: "bad" },
  failed: { label: "Failed", tone: "bad" },
};

export interface TemplateText { subject: string; html: string }
export interface TemplateSummary {
  key: string;
  name: string;
  trigger: Trigger | "layout";
  /** Comes with the back office, so it can't be deleted. */
  builtIn: boolean;
  enabled: boolean;
  hasDraft: boolean;
  /** Null = the original text, or not published yet if staff added it. */
  published: { number: number; by: string | null; createdAt: string } | null;
}
export interface TemplateField { key: string; label: string; html?: true }
export interface Template {
  key: string;
  name: string;
  trigger: Trigger | "layout";
  enabled: boolean;
  editedAt: string;
  draft: TemplateText | null;
  /** Null = staff added it and it was never published. */
  published: TemplateText | null;
  /** Null = staff added it. */
  original: TemplateText | null;
  fields: TemplateField[];
  versions: (TemplateText & { number: number; by: string | null; createdAt: string })[];
}
export interface Preview extends TemplateText { text: string; problems: string[]; removed: string[] }

export interface EmailSummary {
  id: string;
  /** The template's key and name. */
  kind: string;
  name: string;
  /** Null when the order can't be shown to this person. */
  orderId: string | null;
  /** Set when it went to an affiliate. */
  affiliateId: string | null;
  /** Set when it was part of a campaign. */
  campaignId: string | null;
  /** Set when it was a reply to a support ticket, and the person may see it. */
  ticketId: string | null;
  toEmail: string | null;
  subject: string;
  status: EmailStatus;
  resent: boolean;
  lastError: string | null;
  createdAt: string;
  sentAt: string | null;
  deliveredAt: string | null;
  openedAt: string | null;
  clickedAt: string | null;
  bouncedAt: string | null;
  complainedAt: string | null;
  unsubscribedAt: string | null;
}
export interface LoggedEmail extends EmailSummary { orderNumber: number | null }
export interface EmailDetail extends LoggedEmail { campaignName: string | null; html: string | null; contentHidden: boolean }

export interface EmailStats {
  mail: { driver: "console" | "resend"; tracking: boolean };
  byDay: { date: string; sent: number; delivered: number; problems: number }[];
  byKind: { kind: string; name: string; deleted: boolean; waiting: number; sent: number; delivered: number; opened: number; clicked: number; bounced: number; complained: number; failed: number }[];
}

/** Drop the field names from the API's "html: Use …". */
export function emailError(err: unknown, fallback: string): string {
  if (!(err instanceof ApiError)) return fallback;
  if (err.code !== "VALIDATION_ERROR") return err.message;
  return err.message.split("; ").map((m) => m.replace(/^[\w.]+: /, "")).join(". ");
}
