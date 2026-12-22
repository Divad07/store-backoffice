import type { BadgeTone } from "@/components/ui/panel";
import type { Note } from "./customers";
import type { Fulfilment, Payment, ReturnStatus } from "./orders";

export type { ReturnStatus };
export type ReturnReason = "damaged" | "defective" | "wrong_item" | "wrong_size" | "not_as_described" | "changed_mind" | "other";
export type ReturnResolution = "refund" | "exchange" | "store_credit" | "none";

/** In the order they come. Waiting on the team is yellow, waiting on the customer blue, settled grey. */
export const RETURN_STATUSES: Record<ReturnStatus, { label: string; tone: BadgeTone }> = {
  requested: { label: "Requested", tone: "attention" },
  approved: { label: "Awaiting parcel", tone: "info" },
  received: { label: "Received", tone: "attention" },
  closed: { label: "Closed", tone: "neutral" },
  rejected: { label: "Rejected", tone: "subdued" },
  cancelled: { label: "Cancelled", tone: "subdued" },
};
/** Still being handled. */
export const isOpenReturn = (status: ReturnStatus) => status === "requested" || status === "approved" || status === "received";

export const RETURN_REASONS: Record<ReturnReason, string> = {
  damaged: "Arrived damaged",
  defective: "Doesn't work",
  wrong_item: "Wrong item sent",
  wrong_size: "Wrong size or fit",
  not_as_described: "Not as described",
  changed_mind: "Changed their mind",
  other: "Other",
};

export const RESOLUTIONS: Record<ReturnResolution, { label: string; hint: string }> = {
  refund: { label: "Refund", hint: "Records a refund on the order. Send the money back yourself." },
  exchange: { label: "Exchange", hint: "Create the replacement as a new order, and say which one below." },
  store_credit: { label: "Store credit", hint: "Give them a discount code, and say which one below." },
  none: { label: "Nothing more to do", hint: "For a return sorted out another way." },
};

/** What people call it. */
export const returnName = (r: { number: number }) => `RMA-${r.number}`;

export interface ReturnSummary {
  id: string;
  number: number;
  status: ReturnStatus;
  resolution: ReturnResolution | null;
  order: { id: string; number: number; customerName: string };
  /** Units, not lines: what arrived once it is known. */
  itemCount: number;
  reasons: ReturnReason[];
  createdAt: string;
  updatedAt: string;
}

export interface ReturnItem {
  id: string;
  orderItemId: string;
  productId: string | null;
  imageId: string | null;
  title: string;
  sku: string;
  optionValues: string[];
  unitPrice: string;
  /** How many were in the order. */
  ordered: number;
  quantity: number;
  reason: ReturnReason;
  /** Null until it arrives. */
  received: number | null;
  restocked: number | null;
}

export interface Return {
  id: string;
  number: number;
  status: ReturnStatus;
  order: { id: string; number: number; currency: string; payment: Payment; fulfilment: Fulfilment; refundable: string };
  /** As the order has them. `id` is null when they aren't in Customers. */
  customer: { id: string | null; name: string; email: string | null; phone: string | null };
  ticket: { id: string; number: number; subject: string } | null;
  createdBy: string | null;
  customerNote: string | null;
  /** What staff told the customer when they decided. */
  decisionNote: string | null;
  carrier: string | null;
  trackingNumber: string | null;
  resolution: ReturnResolution | null;
  resolutionNote: string | null;
  refund: { amount: string; createdAt: string } | null;
  items: ReturnItem[];
  /** What the products cost, but no more than can still be refunded. */
  suggestedRefund: string;
  notes: Note[];
  approvedAt: string | null;
  rejectedAt: string | null;
  receivedAt: string | null;
  closedAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** The 30 and 90 days include today. */
export interface ReturnStats {
  requested: number;
  approved: number;
  received: number;
  last30Days: { opened: number; closed: number };
  /** Most units first. */
  reasons90Days: { reason: ReturnReason; units: number }[];
}

/** An order's products and how many of each can still come back. */
export interface Returnable {
  order: { id: string; number: number; customerId: string | null; customerName: string; email: string | null; currency: string; fulfilment: Fulfilment; createdAt: string };
  /** Why nothing can come back. Null when something can. */
  closed: string | null;
  items: { id: string; title: string; sku: string; optionValues: string[]; imageId: string | null; unitPrice: string; quantity: number; returnable: number }[];
}
