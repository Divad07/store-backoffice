import { ApiError } from "./api";
import type { Address, Note } from "./customers";

export type Payment = "pending" | "paid" | "partially_refunded" | "refunded";
export type Fulfilment = "unfulfilled" | "shipped" | "delivered" | "returned" | "cancelled";
type Tone = "info" | "good" | "warn" | "attention" | "bad" | "neutral" | "subdued";

/** Payment and fulfilment always show as two separate badges. Settled states are grey. */
export const PAYMENTS: Record<Payment, { label: string; tone: Tone }> = {
  pending: { label: "Payment pending", tone: "warn" },
  paid: { label: "Paid", tone: "neutral" },
  partially_refunded: { label: "Partly refunded", tone: "subdued" },
  refunded: { label: "Refunded", tone: "subdued" },
};
export const FULFILMENTS: Record<Fulfilment, { label: string; tone: Tone }> = {
  unfulfilled: { label: "Unfulfilled", tone: "attention" },
  shipped: { label: "In transit", tone: "info" },
  delivered: { label: "Delivered", tone: "neutral" },
  returned: { label: "Returned", tone: "subdued" },
  cancelled: { label: "Cancelled", tone: "subdued" },
};

export type Channel = "online_store" | "instagram" | "phone" | "in_person";
/** Where an order came from. A fixed list; the first is the default. */
export const CHANNELS: Record<Channel, string> = {
  online_store: "Online store",
  instagram: "Instagram",
  phone: "Phone",
  in_person: "In person",
};

/** The same, as the end of "December 15, 2026 at 9:41 am …". */
export const FROM: Record<Channel, string> = { online_store: "from Online store", instagram: "from Instagram", phone: "by phone", in_person: "in person" };

export interface OrderSummary {
  id: string;
  number: number;
  customerName: string;
  email: string | null;
  phone: string | null;
  currency: string;
  total: string;
  payment: Payment;
  fulfilment: Fulfilment;
  createdAt: string;
  updatedAt: string;
  /** Units in the order, not lines. */
  itemCount: number;
  /** Collected in person, so there is nothing to ship. */
  pickup: boolean;
  channel: Channel;
  tags: string[];
  /** Set while the order is archived: out of the everyday list. */
  archivedAt: string | null;
  /** Set while the order is on hold: it can't be fulfilled until it is released. */
  heldAt: string | null;
}

export interface Order extends OrderSummary {
  customerId: string | null;
  /** Null = picked up. */
  shippingAddress: Address | null;
  /** Null = same as the shipping address. */
  billingAddress: Address | null;
  shippingMethod: string | null;
  holdReason: string | null;
  /** Already in the total. Null = the store had no tax set when the order was placed. */
  tax: { name: string; rate: string; amount: string } | null;
  subtotal: string;
  shippingCost: string;
  discount: string;
  refundedTotal: string;
  /** What can still be given back. */
  refundable: string;
  paymentMethod: string | null;
  paidAt: string | null;
  carrier: string | null;
  trackingNumber: string | null;
  shippedAt: string | null;
  deliveredAt: string | null;
  returnedAt: string | null;
  cancelledAt: string | null;
  updatedAt: string;
  /** One note for whoever handles the order; the timeline comments are in `notes`. */
  note: string | null;
  /** Whose code was used; `code` is null once that affiliate was deleted. */
  affiliate: { id: string; code: string | null } | null;
  /** The discount code used, and how much of `discount` came from it. */
  discountCode: { code: string; amount: string } | null;
  items: { id: string; productId: string | null; imageId: string | null; title: string; sku: string; optionValues: string[]; unitPrice: string; quantity: number; lineTotal: string }[];
  refunds: { id: string; amount: string; reason: string | null; by: string | null; createdAt: string }[];
  notes: Note[];
  /** Its returns (RMA), oldest first. */
  returns: ReturnLink[];
}

/** A return as other records show it. */
export interface ReturnLink { id: string; number: number; status: ReturnStatus }
/** Where a return stands. Kept here so orders and tickets can show it without the whole of returns. */
export type ReturnStatus = "requested" | "approved" | "received" | "closed" | "rejected" | "cancelled";

/** A variant that can be added to an order. */
export interface OrderProduct { variantId: string; title: string; optionValues: string[]; sku: string; price: string; stock: number }
/** An affiliate's code, and what the customer gets off in %. */
export interface AffiliateCode { code: string; name: string; discountRate: string }
/** A discount code that works now. Amounts are in the store's currency. */
export interface DiscountCode { code: string; type: "PERCENT" | "AMOUNT"; value: string; minSubtotal: string | null }
/** Where a customer stands by how recently, how often and for how much they order. The API has the rules. */
export type RfmGroup = "prospect" | "new" | "active" | "loyal" | "champion" | "at_risk" | "dormant";
export const RFM_GROUPS: Record<RfmGroup, string> = { prospect: "Prospect", new: "New", active: "Active", loyal: "Loyal", champion: "Champion", at_risk: "At risk", dormant: "Dormant" };
export interface CustomerOrders {
  count: number;
  /** Newest first, up to 10. */
  latest: OrderSummary[];
  /** The products in the newest order. */
  lastItems: { id: string; title: string; imageId: string | null }[];
  currency: string;
  lifetimeValue: string;
  rfm: RfmGroup;
}

/** Drop the field names from the API's "email: Enter …". */
export function orderError(err: unknown, fallback: string): string {
  if (!(err instanceof ApiError)) return fallback;
  if (err.code !== "VALIDATION_ERROR") return err.message;
  return err.message.split("; ").map((m) => m.replace(/^[\w.]+: /, "")).join(". ");
}
