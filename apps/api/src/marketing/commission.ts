/**
 * Commission on orders placed with an affiliate's code.
 *
 * It is a percentage of the products after discount, without shipping. It is pending until the order is paid and
 * RETURN_DAYS have passed since delivery, then it is due. A refund lowers it by the same share of the order's total;
 * cancelling or returning the order makes it 0. If that happens after a payout, the difference comes off the next one.
 */
import { ConflictException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { FullOrder } from "../orders/orders.js";

/** Days after delivery in which the goods can still come back. The original emails in defaults.ts mention it too. */
export const RETURN_DAYS = 14;

export const percentOf = (amount: Prisma.Decimal, rate: Prisma.Decimal, digits: number) =>
  amount.times(rate).dividedBy(100).toDecimalPlaces(digits, Prisma.Decimal.ROUND_HALF_UP);

// ---------- On an order ----------

const CODE_FIELDS = { id: true, name: true, commissionRate: true, discountRate: true } satisfies Prisma.AffiliateSelect;
type ByCode = Prisma.AffiliateGetPayload<{ select: typeof CODE_FIELDS }>;

export const findActiveAffiliate = (tx: Prisma.TransactionClient, code: string) =>
  tx.affiliate.findFirst({ where: { code, active: true, deletedAt: null }, select: CODE_FIELDS });

/** For a new order. Refused if the code stopped working, or gives another discount than the person saw. */
export async function requireAffiliate(tx: Prisma.TransactionClient, seen: { code: string; discountRate: string }): Promise<ByCode> {
  // Locked, so they can't be deleted or changed while the order is placed.
  await tx.$queryRaw`SELECT id FROM affiliate WHERE code = ${seen.code} FOR SHARE`;
  const affiliate = await findActiveAffiliate(tx, seen.code);
  if (!affiliate) throw new ConflictException({ code: "CODE_NOT_FOUND", message: `The affiliate code ${seen.code} can't be used any more. Remove it and try again.` });
  if (!affiliate.discountRate.equals(seen.discountRate)) {
    throw new ConflictException({ code: "CODE_CHANGED", message: `The code ${seen.code} now gives ${affiliate.discountRate.toString()}% off. Remove it and add it again to use the new discount.` });
  }
  return affiliate;
}

export function commissionOf(affiliate: ByCode, productsAfterDiscount: Prisma.Decimal, digits: number) {
  // A discount can be higher than the products when it also covers the shipping.
  const base = Prisma.Decimal.max(0, productsAfterDiscount);
  return { affiliateId: affiliate.id, rate: affiliate.commissionRate, base, commission: percentOf(base, affiliate.commissionRate, digits) };
}

/** Call this after every change to an order, in the same transaction. */
export async function updateCommission(tx: Prisma.TransactionClient, order: FullOrder, digits: number): Promise<void> {
  const sale = order.affiliateSale;
  if (!sale) return;
  const gone = order.fulfilment === "CANCELLED" || order.fulfilment === "RETURNED";
  const kept = order.total.isZero() ? new Prisma.Decimal(1) : order.total.minus(order.refundedTotal).dividedBy(order.total);
  const commission = gone ? new Prisma.Decimal(0) : percentOf(sale.base.times(kept), sale.rate, digits);
  if (!commission.equals(sale.commission)) await tx.affiliateSale.update({ where: { orderId: order.id }, data: { commission } });
}

// ---------- What is owed ----------

/** SQL, with s = affiliate_sale and o = its order: it was in a payout, or may be in the next one. */
export const PAYABLE = Prisma.sql`(s."payoutId" IS NOT NULL OR (o.payment <> 'PENDING' AND o.fulfilment = 'DELIVERED'
  AND o."deliveredAt" <= (now() AT TIME ZONE 'UTC') - make_interval(days => ${RETURN_DAYS}::int)))`;

/** Per affiliate and currency. `due` is below 0 when orders were refunded after their commission was paid out. */
export const SALE_TOTALS = Prisma.sql`
  SELECT s."affiliateId", o.currency,
         (COUNT(*) FILTER (WHERE o.fulfilment NOT IN ('CANCELLED', 'RETURNED')))::int AS orders,
         COALESCE(SUM(o.total - o."refundedTotal") FILTER (WHERE o.payment <> 'PENDING'), 0) AS revenue,
         COALESCE(SUM(s.commission) FILTER (WHERE NOT ${PAYABLE}), 0) AS pending,
         COALESCE(SUM(s.commission - s.settled) FILTER (WHERE ${PAYABLE}), 0) AS due
  FROM affiliate_sale s JOIN "order" o ON o.id = s."orderId"
  GROUP BY s."affiliateId", o.currency`;
