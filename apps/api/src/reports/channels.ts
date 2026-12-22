/**
 * Sales channel reports: the same figures for every channel side by side, for a range of days, next to the days just before.
 *
 * Money follows the sales reports (sales.ts): a sale counts on the day its order was marked as paid, a refund on the day it was
 * recorded, only orders in the store's currency, days in the store's time zone. A refund belongs to the channel of its order.
 *
 * Customers follow business analytics (analytics.ts): orders placed in the range, without cancelled orders and guests. A customer
 * is *new* to a channel when their first order ever was placed through it in the range. Someone who bought through two channels
 * counts in both, and once in the total.
 */
import { Prisma } from "@prisma/client";
import { CHANNELS } from "../orders/orders.js";
import { prisma } from "../prisma/prisma.js";
import { DAY_MS, PAID_AT, REFUNDED_AT, within, type Range, type Scope } from "./sales.js";

export type ChannelKey = (typeof CHANNELS)[number];

export interface ChannelFigures {
  orders: number;
  units: number;
  total: Prisma.Decimal;
  refunds: Prisma.Decimal;
  net: Prisma.Decimal;
  customers: number;
  newCustomers: number;
}

const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** As many days as the range, ending the day before it starts. */
export function previousRange({ from, to }: Range): Range {
  const days = (Date.parse(to) - Date.parse(from)) / DAY_MS + 1;
  return { from: iso(Date.parse(from) - days * DAY_MS), to: iso(Date.parse(from) - DAY_MS) };
}

const zero = (): ChannelFigures => ({ orders: 0, units: 0, total: new Prisma.Decimal(0), refunds: new Prisma.Decimal(0), net: new Prisma.Decimal(0), customers: 0, newCustomers: 0 });

/** Every channel in the order of CHANNELS, also those without sales, and the whole store. */
export async function salesByChannel(scope: Omit<Scope, "channel">): Promise<{ channels: Map<ChannelKey, ChannelFigures>; total: ChannelFigures }> {
  const CREATED_AT = Prisma.sql`o."createdAt"`;
  const [money, people] = await Promise.all([
    prisma.$queryRaw<{ channel: ChannelKey; orders: number; units: number; total: Prisma.Decimal; refunds: Prisma.Decimal }[]>`
      WITH paid AS (
        SELECT o.channel, COUNT(*)::int AS orders, SUM(o.total) AS total,
               SUM((SELECT COALESCE(SUM(i.quantity), 0) FROM order_item i WHERE i."orderId" = o.id))::int AS units
        FROM "order" o WHERE ${within(PAID_AT, scope)} AND o.currency = ${scope.currency}
        GROUP BY 1
      ), refunded AS (
        SELECT o.channel, SUM(r.amount) AS refunds
        FROM order_refund r JOIN "order" o ON o.id = r."orderId"
        WHERE ${within(REFUNDED_AT, scope)} AND o.currency = ${scope.currency}
        GROUP BY 1
      )
      SELECT COALESCE(paid.channel, refunded.channel)::text AS channel,
             COALESCE(paid.orders, 0) AS orders,
             COALESCE(paid.units, 0) AS units,
             COALESCE(paid.total, 0) AS total,
             COALESCE(refunded.refunds, 0) AS refunds
      FROM paid FULL JOIN refunded ON refunded.channel = paid.channel`,
    prisma.$queryRaw<{ channel: ChannelKey | null; customers: number; newCustomers: number }[]>`
      WITH ranked AS (
        SELECT o."customerId", o."createdAt", o.channel,
               row_number() OVER (PARTITION BY o."customerId" ORDER BY o."createdAt", o.id) AS n
        FROM "order" o WHERE o."customerId" IS NOT NULL AND o.fulfilment <> 'CANCELLED'
      )
      SELECT o.channel::text AS channel,
             COUNT(DISTINCT o."customerId")::int AS customers,
             COUNT(DISTINCT o."customerId") FILTER (WHERE o.n = 1)::int AS "newCustomers"
      FROM ranked o WHERE ${within(CREATED_AT, scope)}
      GROUP BY GROUPING SETS ((o.channel), ())`,
  ]);

  const channels = new Map(CHANNELS.map((c) => [c, zero()]));
  const total = zero();
  for (const r of money) {
    const f = channels.get(r.channel)!;
    Object.assign(f, { orders: r.orders, units: r.units, total: r.total, refunds: r.refunds, net: r.total.minus(r.refunds) });
    total.orders += r.orders;
    total.units += r.units;
    total.total = total.total.plus(r.total);
    total.refunds = total.refunds.plus(r.refunds);
    total.net = total.net.plus(f.net);
  }
  for (const r of people) Object.assign(r.channel === null ? total : channels.get(r.channel)!, { customers: r.customers, newCustomers: r.newCustomers });
  return { channels, total };
}
