import type { Tag } from "./customers";
import { emailError, type TemplateField, type TemplateText } from "./emails";

type Tone = "info" | "good" | "warn" | "bad" | "neutral";

export type CampaignStatus = "draft" | "scheduled" | "sending" | "sent" | "stopped";
export const CAMPAIGN_STATUSES: Record<CampaignStatus, { label: string; tone: Tone }> = {
  draft: { label: "Draft", tone: "neutral" },
  scheduled: { label: "Scheduled", tone: "info" },
  sending: { label: "Sending", tone: "warn" },
  sent: { label: "Sent", tone: "good" },
  stopped: { label: "Stopped", tone: "bad" },
};

export type AudienceOrders = "any" | "ordered" | "never" | "recent" | "lapsed";
export const AUDIENCE_ORDERS: Record<AudienceOrders, string> = {
  any: "Whether they ordered or not",
  ordered: "Ordered at least once",
  never: "Never ordered",
  recent: "Ordered recently",
  lapsed: "Ordered before, but not recently",
};
export const needsDays = (orders: AudienceOrders) => orders === "recent" || orders === "lapsed";

/** Always within the customers who agreed to receive campaigns. */
export interface Audience {
  /** Customers with any of these. Empty = all of them. */
  tags: string[];
  orders: AudienceOrders;
  days: number | null;
}

export interface CampaignCounts { waiting: number; sent: number; delivered: number; opened: number; clicked: number; bounced: number; complained: number; failed: number; unsubscribed: number }
export interface CampaignSummary {
  id: string;
  /** Only staff see it. */
  name: string;
  subject: string;
  status: CampaignStatus;
  scheduledAt: string | null;
  startedAt: string | null;
  stoppedAt: string | null;
  recipients: number;
  counts: CampaignCounts;
  createdAt: string;
  by: string | null;
}
export interface Campaign extends CampaignSummary, TemplateText {
  audience: Audience;
  editedAt: string;
  fields: TemplateField[];
  /** Orders placed within `days` days after a click. */
  result: { orders: number; revenue: string; days: number };
}
export interface CampaignOptions {
  tags: Tag[];
  /** How many customers agreed to receive campaigns. */
  subscribed: number;
  /** Whether Store details has an address. */
  hasAddress: boolean;
  mail: { driver: "console" | "resend"; tracking: boolean };
}

/** "Send now" is a schedule for that moment, and the server starts it a second later. */
export const shownStatus = (c: CampaignSummary): CampaignStatus => (c.status === "scheduled" && new Date(c.scheduledAt!) <= new Date() ? "sending" : c.status);

export function describeAudience({ tags, orders, days }: Audience): string {
  const when = {
    any: "",
    ordered: " who ordered at least once",
    never: " who never ordered",
    recent: ` who ordered in the last ${days} days`,
    lapsed: ` who ordered before, but not in the last ${days} days`,
  }[orders];
  return `Subscribed customers${tags.length ? ` tagged ${tags.join(" or ")}` : ""}${when}`;
}

/** The same shape of errors as the rest of Marketing. */
export const campaignError = emailError;
