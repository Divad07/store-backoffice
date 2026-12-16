import { emailError } from "./emails";

type Tone = "info" | "good" | "warn" | "bad" | "neutral";

/** A row in the list. Amounts are in the store's currency. */
export interface AffiliateSummary {
  id: string;
  name: string;
  email: string;
  code: string;
  active: boolean;
  commissionRate: string;
  createdAt: string;
  orders: number;
  revenue: string;
  pending: string;
  /** Below 0 = orders were refunded after their commission was paid out. */
  due: string;
}

export type SaleStatus = "pending" | "due" | "paid" | "to_deduct" | "none";
export const SALE_STATUSES: Record<SaleStatus, { label: string; tone: Tone }> = {
  pending: { label: "Pending", tone: "warn" },
  due: { label: "To pay", tone: "info" },
  paid: { label: "Paid", tone: "good" },
  to_deduct: { label: "Refunded after payout", tone: "bad" },
  none: { label: "No commission", tone: "neutral" },
};

export interface Balance { currency: string; orders: number; revenue: string; pending: string; due: string; paid: string }
export interface Affiliate {
  id: string;
  name: string;
  email: string;
  code: string;
  active: boolean;
  commissionRate: string;
  /** What customers get off with the code, in %. */
  discountRate: string;
  createdAt: string;
  updatedAt: string;
  /** Days after delivery before a commission can be paid. */
  returnDays: number;
  /** The store's currency first. */
  balances: Balance[];
  /** Newest first, the latest 50. */
  sales: { orderId: string; number: number; currency: string; createdAt: string; rate: string; base: string; commission: string; settled: string; status: SaleStatus }[];
  payouts: { id: string; currency: string; amount: string; method: string | null; note: string | null; by: string | null; createdAt: string }[];
}
export interface AffiliateStats { orders: number; revenue: string; pending: string; due: string; paid: string; returnDays: number }

/** The same shape of errors as the rest of Marketing. */
export const affiliateError = emailError;
