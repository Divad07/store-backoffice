import { formatPrice } from "./catalog";
import { emailError } from "./emails";

export type DiscountType = "PERCENT" | "AMOUNT";
export type DiscountState = "active" | "scheduled" | "expired" | "used_up" | "paused";
export const DISCOUNT_STATES: Record<DiscountState, { label: string; tone: "good" | "info" | "neutral" | "subdued" | "warn" }> = {
  active: { label: "Active", tone: "good" },
  scheduled: { label: "Scheduled", tone: "info" },
  expired: { label: "Expired", tone: "subdued" },
  used_up: { label: "Used up", tone: "warn" },
  paused: { label: "Paused", tone: "neutral" },
};

export interface Discount {
  id: string;
  code: string;
  type: DiscountType;
  /** A percentage, or an amount in `currency`. */
  value: string;
  /** The store's currency when the code was last saved. */
  currency: string;
  minSubtotal: string | null;
  usageLimit: number | null;
  startsAt: string | null;
  endsAt: string | null;
  /** False = paused. `state` says whether it works right now. */
  active: boolean;
  state: DiscountState;
  used: number;
  /** What it took off so far, in the store's currency. */
  given: string;
  createdAt: string;
  updatedAt: string;
}

/** "10%" or "$5.00". */
export const discountValue = (d: { type: DiscountType; value: string }, currency: string) => (d.type === "PERCENT" ? `${d.value}%` : formatPrice(d.value, currency));

/** The same shape of errors as the rest of Marketing. */
export const discountError = emailError;
