/**
 * Sales figures for a range of days, by day and by product.
 *
 * Days follow the store's time zone. Like on the dashboard, a sale counts on the day its order was
 * marked as paid. A refund counts on the day it was recorded, so past days never change afterwards.
 * Only orders in the store's currency are added up; `otherCurrencyOrders` says how many were left out.
 */
import { BadRequestException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { channelSchema } from "../orders/orders.js";
import { prisma } from "../prisma/prisma.js";

export const MAX_DAYS = 366;
const PERIODS = ["7d", "30d", "month", "last_month"] as const;

const date = z.iso.date("Use a real date, like 2026-12-21");
export const salesSchema = z.object({
  /** Ignored when `from` and `to` are given. */
  period: z.enum(PERIODS).default("30d"),
  from: date.optional(),
  to: date.optional(),
  channel: channelSchema.optional(),
});
type SalesQuery = z.output<typeof salesSchema>;

export interface Range { from: string; to: string }
export interface Scope extends Range { currency: string; timezone: string; channel?: SalesQuery["channel"] }

export const DAY_MS = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** The first and last day asked for, both included. `now` is the moment the store's "today" is taken from. */
export function rangeOf({ period, from, to }: SalesQuery, timezone: string, now = new Date()): Range {
  const refuse = (message: string) => new BadRequestException({ code: "INVALID_RANGE", message });
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  if (from || to) {
    if (!from || !to) throw refuse("Choose both a first and a last day.");
    if (from > to) throw refuse("The first day must be before the last day.");
    if (to > today) throw refuse("The last day can't be in the future.");
    if ((Date.parse(to) - Date.parse(from)) / DAY_MS >= MAX_DAYS) throw refuse(`Choose up to ${MAX_DAYS} days at a time.`);
    return { from, to };
  }
  const monthStart = `${today.slice(0, 8)}01`;
  if (period === "month") return { from: monthStart, to: today };
  if (period === "last_month") {
    const last = iso(Date.parse(monthStart) - DAY_MS);
    return { from: `${last.slice(0, 8)}01`, to: last };
  }
  return { from: iso(Date.parse(today) - (period === "7d" ? 6 : 29) * DAY_MS), to: today };
}

/** `column` falls in the range. Columns hold UTC without a zone, so the local midnights are turned into UTC to compare. */
export const within = (column: Prisma.Sql, { from, to, timezone }: Scope) => Prisma.sql`
  ${column} >= (${from}::date::timestamp AT TIME ZONE ${timezone}) AT TIME ZONE 'UTC'
  AND ${column} < ((${to}::date + 1)::timestamp AT TIME ZONE ${timezone}) AT TIME ZONE 'UTC'`;
export const localDay = (column: Prisma.Sql, { timezone }: Scope) => Prisma.sql`((${column} AT TIME ZONE 'UTC') AT TIME ZONE ${timezone})::date`;
export const fromChannel = ({ channel }: Scope) => (channel ? Prisma.sql`AND o.channel = ${channel}::"OrderChannel"` : Prisma.empty);

export const PAID_AT = Prisma.sql`o."paidAt"`;
export const REFUNDED_AT = Prisma.sql`r."createdAt"`;

/** `total` is what the paid orders came to: products + shipping - discounts. `net` is that less the day's refunds. */
export interface DaySales {
  date: string;
  orders: number;
  products: Prisma.Decimal;
  discounts: Prisma.Decimal;
  shipping: Prisma.Decimal;
  total: Prisma.Decimal;
  refunds: Prisma.Decimal;
  net: Prisma.Decimal;
}
export const AMOUNTS = ["products", "discounts", "shipping", "total", "refunds", "net"] as const;

/** Every day of the range, oldest first, also those without sales. */
export function salesByDay(scope: Scope) {
  return prisma.$queryRaw<DaySales[]>`
    WITH days AS (
      SELECT d::date AS day FROM generate_series(${scope.from}::date::timestamp, ${scope.to}::date::timestamp, interval '1 day') AS d
    ), paid AS (
      SELECT ${localDay(PAID_AT, scope)} AS day, COUNT(*)::int AS orders, SUM(o.subtotal) AS products,
             SUM(o.discount) AS discounts, SUM(o."shippingCost") AS shipping, SUM(o.total) AS total
      FROM "order" o WHERE ${within(PAID_AT, scope)} AND o.currency = ${scope.currency} ${fromChannel(scope)}
      GROUP BY 1
    ), refunded AS (
      SELECT ${localDay(REFUNDED_AT, scope)} AS day, SUM(r.amount) AS refunds
      FROM order_refund r JOIN "order" o ON o.id = r."orderId"
      WHERE ${within(REFUNDED_AT, scope)} AND o.currency = ${scope.currency} ${fromChannel(scope)}
      GROUP BY 1
    )
    SELECT to_char(days.day, 'YYYY-MM-DD') AS date,
           COALESCE(paid.orders, 0) AS orders,
           COALESCE(paid.products, 0) AS products,
           COALESCE(paid.discounts, 0) AS discounts,
           COALESCE(paid.shipping, 0) AS shipping,
           COALESCE(paid.total, 0) AS total,
           COALESCE(refunded.refunds, 0) AS refunds,
           COALESCE(paid.total, 0) - COALESCE(refunded.refunds, 0) AS net
    FROM days LEFT JOIN paid ON paid.day = days.day LEFT JOIN refunded ON refunded.day = days.day
    ORDER BY days.day`;
}

export function totalsOf(days: DaySales[]) {
  const sum = (key: (typeof AMOUNTS)[number]) => days.reduce((n, d) => n.plus(d[key]), new Prisma.Decimal(0));
  return {
    orders: days.reduce((n, d) => n + d.orders, 0),
    ...(Object.fromEntries(AMOUNTS.map((key) => [key, sum(key)])) as Record<(typeof AMOUNTS)[number], Prisma.Decimal>),
  };
}

export interface ProductSales {
  id: string;
  title: string;
  optionValues: string[];
  sku: string;
  orders: number;
  quantity: number;
  sales: Prisma.Decimal;
}

/**
 * What was sold, one row per variant, highest sales first. `sales` is price times quantity: discounts,
 * shipping and refunds belong to a whole order, so they can't be split over its products.
 * Names are the ones on the latest order. A variant deleted from the catalog is known by its name and SKU.
 */
export function salesByProduct(scope: Scope) {
  return prisma.$queryRaw<ProductSales[]>`
    SELECT COALESCE(i."variantId", jsonb_build_array(i.sku, i.title, i."optionValues")::text) AS id,
           (array_agg(i.title ORDER BY o."paidAt" DESC, i.id))[1] AS title,
           (jsonb_agg(i."optionValues" ORDER BY o."paidAt" DESC, i.id)) -> 0 AS "optionValues",
           (array_agg(i.sku ORDER BY o."paidAt" DESC, i.id))[1] AS sku,
           COUNT(DISTINCT o.id)::int AS orders,
           SUM(i.quantity)::int AS quantity,
           SUM(i."unitPrice" * i.quantity) AS sales
    FROM order_item i JOIN "order" o ON o.id = i."orderId"
    WHERE ${within(PAID_AT, scope)} AND o.currency = ${scope.currency} ${fromChannel(scope)}
    GROUP BY 1
    ORDER BY sales DESC, quantity DESC, sku, id`;
}

/** Orders paid in the range in another currency, from before the store's currency was changed. */
export async function otherCurrencyOrders(scope: Scope) {
  const [row] = await prisma.$queryRaw<{ count: number }[]>`
    SELECT COUNT(*)::int AS count FROM "order" o WHERE ${within(PAID_AT, scope)} AND o.currency <> ${scope.currency} ${fromChannel(scope)}`;
  return row?.count ?? 0;
}
