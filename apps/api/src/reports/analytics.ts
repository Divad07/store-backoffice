/**
 * Business analytics: month-by-month trends over long periods, each month next to the same month a year earlier.
 *
 * Money follows the sales reports (sales.ts): a sale counts in the month its order was marked as paid, a refund in
 * the month it was recorded, only orders in the store's currency, months in the store's time zone.
 *
 * Customers are people with an order placed in the month (not paid), without cancelled orders and guests, like on Home.
 * A customer is *new* in a month when their first order ever was placed in it, and *returning* when they placed an
 * order in it that wasn't their first. Someone who placed their first and second order in the same month is both,
 * so new + returning can be more than customers. A channel filter narrows the orders counted, but "first order ever"
 * looks at every channel.
 */
import { BadRequestException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { channelSchema } from "../orders/orders.js";
import { prisma } from "../prisma/prisma.js";
import { fromChannel, localDay, PAID_AT, REFUNDED_AT, within, type Range, type Scope } from "./sales.js";

export const ANALYTICS_PERIODS = ["12m", "this_year", "last_year", "24m"] as const;
export const analyticsSchema = z.object({
  period: z.enum(ANALYTICS_PERIODS).default("12m"),
  channel: channelSchema.optional(),
});
type AnalyticsQuery = z.output<typeof analyticsSchema>;

/** Best sellers on the screen; the rest are counted in `productCount`. */
export const TOP_PRODUCTS = 10;

const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
/** The first day of the month `back` months before the month of `day`. */
export function monthStart(day: string, back: number) {
  const y = Number(day.slice(0, 4));
  const m = Number(day.slice(5, 7)) - 1 - back;
  return iso(Date.UTC(y + Math.floor(m / 12), ((m % 12) + 12) % 12, 1));
}
/** The same day a year earlier; 29 February becomes the 28th. */
export function yearEarlier(day: string) {
  const shifted = `${Number(day.slice(0, 4)) - 1}${day.slice(4)}`;
  return shifted.endsWith("-02-29") ? shifted.replace(/29$/, "28") : shifted;
}

/** The days of the period, the current month included up to today. `now` is the moment the store's "today" is taken from. */
export function analyticsRange({ period }: AnalyticsQuery, timezone: string, now = new Date()): Range {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const year = today.slice(0, 4);
  if (period === "this_year") return { from: `${year}-01-01`, to: today };
  if (period === "last_year") return { from: `${Number(year) - 1}-01-01`, to: `${Number(year) - 1}-12-31` };
  return { from: monthStart(today, period === "24m" ? 23 : 11), to: today };
}

/** The same days a year earlier, to compare with. */
export const compareRange = ({ from, to }: Range): Range => ({ from: yearEarlier(from), to: yearEarlier(to) });

/** 2026-01 … 2026-12 for the months the range touches. */
export function monthsOf({ from, to }: Range) {
  const months: string[] = [];
  for (let m = from.slice(0, 7); m <= to.slice(0, 7); m = monthStart(`${m}-01`, -1).slice(0, 7)) months.push(m);
  if (months.length > 36) throw new BadRequestException({ code: "INVALID_RANGE", message: "Choose up to 36 months at a time." });
  return months;
}

const localMonth = (column: Prisma.Sql, scope: Scope) => Prisma.sql`to_char(${localDay(column, scope)}, 'YYYY-MM')`;

export interface MonthSales { month: string; orders: number; total: Prisma.Decimal; refunds: Prisma.Decimal; net: Prisma.Decimal }

/** Paid orders, what they came to, and refunds, for every month of the range, oldest first. */
export async function salesByMonth(scope: Scope): Promise<MonthSales[]> {
  const rows = await prisma.$queryRaw<MonthSales[]>`
    WITH paid AS (
      SELECT ${localMonth(PAID_AT, scope)} AS month, COUNT(*)::int AS orders, SUM(o.total) AS total
      FROM "order" o WHERE ${within(PAID_AT, scope)} AND o.currency = ${scope.currency} ${fromChannel(scope)}
      GROUP BY 1
    ), refunded AS (
      SELECT ${localMonth(REFUNDED_AT, scope)} AS month, SUM(r.amount) AS refunds
      FROM order_refund r JOIN "order" o ON o.id = r."orderId"
      WHERE ${within(REFUNDED_AT, scope)} AND o.currency = ${scope.currency} ${fromChannel(scope)}
      GROUP BY 1
    )
    SELECT COALESCE(paid.month, refunded.month) AS month,
           COALESCE(paid.orders, 0) AS orders,
           COALESCE(paid.total, 0) AS total,
           COALESCE(refunded.refunds, 0) AS refunds,
           COALESCE(paid.total, 0) - COALESCE(refunded.refunds, 0) AS net
    FROM paid FULL JOIN refunded ON refunded.month = paid.month`;
  const zero = new Prisma.Decimal(0);
  const byMonth = new Map(rows.map((r) => [r.month, r]));
  return monthsOf(scope).map((month) => byMonth.get(month) ?? { month, orders: 0, total: zero, refunds: zero, net: zero });
}

export interface CustomerCounts { customers: number; newCustomers: number; returningCustomers: number }

/** Customer counts per month, and for the whole range (people who bought in several months count once there). */
export async function customersByMonth(scope: Scope): Promise<{ months: Map<string, CustomerCounts>; total: CustomerCounts }> {
  const CREATED_AT = Prisma.sql`o."createdAt"`;
  const rows = await prisma.$queryRaw<(CustomerCounts & { month: string | null })[]>`
    WITH ranked AS (
      SELECT o."customerId", o."createdAt", o.channel,
             row_number() OVER (PARTITION BY o."customerId" ORDER BY o."createdAt", o.id) AS n
      FROM "order" o WHERE o."customerId" IS NOT NULL AND o.fulfilment <> 'CANCELLED'
    ), inside AS (
      SELECT ${localMonth(CREATED_AT, scope)} AS month, o."customerId", o.n
      FROM ranked o WHERE ${within(CREATED_AT, scope)} ${fromChannel(scope)}
    )
    SELECT month,
           COUNT(DISTINCT "customerId")::int AS customers,
           COUNT(DISTINCT "customerId") FILTER (WHERE n = 1)::int AS "newCustomers",
           COUNT(DISTINCT "customerId") FILTER (WHERE n > 1)::int AS "returningCustomers"
    FROM inside GROUP BY ROLLUP (month)`;
  const none = { customers: 0, newCustomers: 0, returningCustomers: 0 };
  const strip = ({ month: _, ...counts }: CustomerCounts & { month: string | null }) => counts;
  return {
    months: new Map(rows.filter((r) => r.month !== null).map((r) => [r.month!, strip(r)])),
    total: rows.find((r) => r.month === null) ? strip(rows.find((r) => r.month === null)!) : none,
  };
}

export interface ProductMonth { id: string; month: string; title: string; orders: number; quantity: number; sales: Prisma.Decimal }

/**
 * What each product sold per month: all its variants together, price times quantity like in the sales reports.
 * The name is the product's current one; a product deleted from the catalog is known by the name on its orders.
 */
export function productsByMonth(scope: Scope) {
  return prisma.$queryRaw<ProductMonth[]>`
    SELECT COALESCE(v."productId", 'gone:' || i.title) AS id,
           ${localMonth(PAID_AT, scope)} AS month,
           (array_agg(COALESCE(p.title, i.title) ORDER BY o."paidAt" DESC, i.id))[1] AS title,
           COUNT(DISTINCT o.id)::int AS orders,
           SUM(i.quantity)::int AS quantity,
           SUM(i."unitPrice" * i.quantity) AS sales
    FROM order_item i
    JOIN "order" o ON o.id = i."orderId"
    LEFT JOIN product_variant v ON v.id = i."variantId"
    LEFT JOIN product p ON p.id = v."productId"
    WHERE ${within(PAID_AT, scope)} AND o.currency = ${scope.currency} ${fromChannel(scope)}
    GROUP BY 1, 2`;
}

export interface ProductTrend { id: string; title: string; orders: number; quantity: number; sales: Prisma.Decimal; units: number[] }

/** One row per product, best sellers first, with the units sold in each month of `months`. */
export function productTrends(rows: ProductMonth[], months: string[]): ProductTrend[] {
  const index = new Map(months.map((m, i) => [m, i]));
  const products = new Map<string, ProductTrend & { latest: string }>();
  for (const r of rows) {
    const p = products.get(r.id) ?? { id: r.id, title: r.title, orders: 0, quantity: 0, sales: new Prisma.Decimal(0), units: months.map(() => 0), latest: "" };
    p.orders += r.orders;
    p.quantity += r.quantity;
    p.sales = p.sales.plus(r.sales);
    p.units[index.get(r.month)!] += r.quantity;
    if (r.month > p.latest) { p.latest = r.month; p.title = r.title; }
    products.set(r.id, p);
  }
  return [...products.values()]
    .map(({ latest: _, ...p }) => p)
    .sort((a, b) => b.sales.comparedTo(a.sales) || b.quantity - a.quantity || a.title.localeCompare(b.title));
}

