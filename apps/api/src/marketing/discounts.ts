/**
 * Discount codes customers mention when they order.
 *
 * A percentage or an amount off the products, never off the shipping. An affiliate's code comes off first, and a
 * discount code never takes more than what is left of the products. Every order that used a code counts towards its
 * limit, unless it was cancelled.
 */
import { ConflictException } from "@nestjs/common";
import { Prisma, type DiscountType } from "@prisma/client";
import { moneyText } from "../catalog/products.js";
import { percentOf } from "./commission.js";

export const DISCOUNT_STATES = ["active", "scheduled", "expired", "used_up", "paused"] as const;
export type DiscountState = (typeof DISCOUNT_STATES)[number];

export interface DiscountRow {
  id: string; code: string; type: DiscountType; value: Prisma.Decimal; currency: string; minSubtotal: Prisma.Decimal | null; usageLimit: number | null;
  startsAt: Date | null; endsAt: Date | null; active: boolean; createdAt: Date; updatedAt: Date;
  used: number;
  /** What it took off orders in the currency asked for. */
  given: Prisma.Decimal;
  state: DiscountState;
}

/** SQL: every code with how often it was used, what it gave in `currency`, and whether it works now. */
export const discountsWithUse = (currency: string) => Prisma.sql`
  SELECT d.*, COALESCE(u.used, 0) AS used, COALESCE(u.given, 0) AS given,
         CASE WHEN NOT d.active THEN 'paused'
              WHEN d."endsAt" <= (now() AT TIME ZONE 'UTC') THEN 'expired'
              WHEN d."usageLimit" <= COALESCE(u.used, 0) THEN 'used_up'
              WHEN d."startsAt" > (now() AT TIME ZONE 'UTC') THEN 'scheduled'
              ELSE 'active' END AS state
  FROM discount d LEFT JOIN (
    SELECT x."discountId", COUNT(*)::int AS used, COALESCE(SUM(x.amount) FILTER (WHERE o.currency = ${currency}), 0) AS given
    FROM order_discount x JOIN "order" o ON o.id = x."orderId"
    WHERE o.fulfilment <> 'CANCELLED' GROUP BY x."discountId"
  ) u ON u."discountId" = d.id`;

const REFUSED: Record<Exclude<DiscountState, "active">, string> = {
  scheduled: "hasn't started yet",
  expired: "has expired",
  used_up: "has been used as often as it can be",
  paused: "is paused",
};
const refuse = (code: string, message: string) => new ConflictException({ code, message });

/** A code that can be used on a new order in this currency. Refused with the reason if it can't. */
export async function usableDiscount(tx: Prisma.TransactionClient, code: string, currency: string): Promise<DiscountRow> {
  const [found] = await tx.$queryRaw<DiscountRow[]>`SELECT * FROM (${discountsWithUse(currency)}) d WHERE code = ${code}`;
  if (!found) throw refuse("DISCOUNT_NOT_FOUND", `There is no discount code ${code}.`);
  if (found.state !== "active") throw refuse("DISCOUNT_NOT_USABLE", `The discount code ${code} ${REFUSED[found.state]}.`);
  if (found.currency !== currency && (found.type === "AMOUNT" || found.minSubtotal)) {
    throw refuse("DISCOUNT_NOT_USABLE", `The discount code ${code} has amounts in ${found.currency}, and orders are now in ${currency}. Edit it in Marketing first.`);
  }
  return found;
}

/** For a new order. Refused if the code stopped working, or gives something else than the person saw. */
export async function requireDiscount(tx: Prisma.TransactionClient, seen: { code: string; type: DiscountType; value: string }, currency: string): Promise<DiscountRow> {
  // Locked, so two orders at once can't both take the last use.
  await tx.$queryRaw`SELECT id FROM discount WHERE code = ${seen.code} FOR UPDATE`;
  const discount = await usableDiscount(tx, seen.code, currency);
  if (discount.type !== seen.type || !discount.value.equals(seen.value)) {
    throw refuse("DISCOUNT_CHANGED", `The discount code ${seen.code} was just changed. Remove it and add it again to use the new discount.`);
  }
  return discount;
}

/** What the code takes off. `left` is the price of the products after an affiliate's discount. */
export function discountOf(discount: DiscountRow, subtotal: Prisma.Decimal, left: Prisma.Decimal, digits: number): Prisma.Decimal {
  if (discount.minSubtotal?.greaterThan(subtotal)) {
    throw refuse("DISCOUNT_MINIMUM", `The discount code ${discount.code} needs products worth at least ${moneyText(discount.minSubtotal, digits)}.`);
  }
  const amount = discount.type === "PERCENT" ? percentOf(subtotal, discount.value, digits) : discount.value;
  return Prisma.Decimal.max(0, Prisma.Decimal.min(amount, left));
}
