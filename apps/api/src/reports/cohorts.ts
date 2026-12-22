/**
 * Customer cohorts: customers grouped by the month of their first order ever, and what each group did in the months after.
 *
 * Customers follow business analytics (analytics.ts): orders placed (not paid), without cancelled orders and guests, months in the
 * store's time zone. A cohort is everyone whose first order ever was placed in its month. "Month 1" is the month after that; a
 * customer is *active* in a month when they placed an order in it, so month 0 is always the whole cohort.
 *
 * Money is what the cohort's orders came to less what was refunded on them, counted in the month the order was placed, so a
 * cohort's figures are about the people and not about when money came in. Only paid orders in the store's currency count.
 *
 * A channel filter keeps the customers whose first order came from that channel; their later orders count from every channel.
 */
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { channelSchema } from "../orders/orders.js";
import { prisma } from "../prisma/prisma.js";
import { monthsOf, monthStart } from "./analytics.js";
import type { Range } from "./sales.js";

export const COHORT_PERIODS = ["6m", "12m", "24m"] as const;
export const cohortsSchema = z.object({
  period: z.enum(COHORT_PERIODS).default("12m"),
  channel: channelSchema.optional(),
});
type CohortsQuery = z.output<typeof cohortsSchema>;

/** The cohorts' months, the current month included up to today. `now` is the moment the store's "today" is taken from. */
export function cohortRange({ period }: CohortsQuery, timezone: string, now = new Date()): Range {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  return { from: monthStart(today, Number(period.slice(0, -1)) - 1), to: today };
}

/** How many months `later` is after `month`, both YYYY-MM. */
export const monthsBetween = (month: string, later: string) =>
  (Number(later.slice(0, 4)) - Number(month.slice(0, 4))) * 12 + Number(later.slice(5, 7)) - Number(month.slice(5, 7));

interface CohortRow { cohort: string; month: string; customers: number; orders: number; net: Prisma.Decimal }

export interface Cohort {
  month: string;
  /** Everyone in the cohort: the customers whose first order was placed this month. */
  customers: number;
  /** One entry per month since the cohort's month, up to this month: customers who placed an order in it. */
  active: number[];
  /** Orders placed per month, the same way. */
  orders: number[];
  /** Paid order totals less refunds, per month, the same way. */
  net: Prisma.Decimal[];
}

/**
 * `placed`: every order that counts, with its customer, local month, money and place in the customer's orders.
 * `firsts`: the customers whose first order ever falls in one of `months`, from the channel asked for, with that month.
 */
const firstOrders = (months: string[], scope: { currency: string; timezone: string; channel?: CohortsQuery["channel"] }) => Prisma.sql`
  placed AS (
    SELECT o."customerId", o.channel,
           to_char(((o."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${scope.timezone})::date, 'YYYY-MM') AS month,
           CASE WHEN o."paidAt" IS NOT NULL AND o.currency = ${scope.currency} THEN o.total - o."refundedTotal" ELSE 0 END AS net,
           row_number() OVER (PARTITION BY o."customerId" ORDER BY o."createdAt", o.id) AS n
    FROM "order" o WHERE o."customerId" IS NOT NULL AND o.fulfilment <> 'CANCELLED'
  ), firsts AS (
    SELECT "customerId", month AS cohort FROM placed
    WHERE n = 1 AND month >= ${months[0]} AND month <= ${months.at(-1)}
      ${scope.channel ? Prisma.sql`AND channel = ${scope.channel}::"OrderChannel"` : Prisma.empty}
  )`;

/** Every cohort of the range, oldest first, also months in which nobody ordered for the first time. */
export async function cohortsOf(range: Range, scope: { currency: string; timezone: string; channel?: CohortsQuery["channel"] }): Promise<Cohort[]> {
  const months = monthsOf(range);
  const rows = await prisma.$queryRaw<CohortRow[]>`
    WITH ${firstOrders(months, scope)}
    SELECT f.cohort, p.month, COUNT(DISTINCT p."customerId")::int AS customers, COUNT(*)::int AS orders, SUM(p.net) AS net
    FROM firsts f JOIN placed p ON p."customerId" = f."customerId"
    GROUP BY 1, 2`;
  const last = months.at(-1)!;
  const cohorts = new Map(months.map((month) => {
    const length = monthsBetween(month, last) + 1;
    return [month, { month, customers: 0, active: Array<number>(length).fill(0), orders: Array<number>(length).fill(0), net: Array.from({ length }, () => new Prisma.Decimal(0)) }];
  }));
  for (const r of rows) {
    const c = cohorts.get(r.cohort)!;
    const i = monthsBetween(r.cohort, r.month);
    // An order placed after today in the store's time zone can't happen, but a clock moved back on the server could put one there.
    if (i >= c.active.length) continue;
    c.active[i] = r.customers;
    c.orders[i] = r.orders;
    c.net[i] = r.net;
    if (i === 0) c.customers = r.customers;
  }
  return [...cohorts.values()];
}

/**
 * Across cohorts, for each month since the first order: the percent of customers still active, and what a customer spent up to
 * then. Only cohorts old enough to have that month count, each weighted by its size. One decimal; null before anyone got there.
 */
export function averagesOf(cohorts: Cohort[]) {
  const length = Math.max(0, ...cohorts.map((c) => c.active.length));
  return Array.from({ length }, (_, i) => {
    const reached = cohorts.filter((c) => c.active.length > i && c.customers > 0);
    const customers = reached.reduce((n, c) => n + c.customers, 0);
    const active = reached.reduce((n, c) => n + c.active[i]!, 0);
    const spent = reached.reduce((n, c) => n.plus(c.net.slice(0, i + 1).reduce((s, v) => s.plus(v), new Prisma.Decimal(0))), new Prisma.Decimal(0));
    return { customers, active, retention: customers ? Number(((active / customers) * 100).toFixed(1)) : null, spent: customers ? spent.dividedBy(customers) : null };
  });
}

/** Customers who placed another order after the month of their first one, by the end of the range. */
export async function repeatCustomers(range: Range, scope: { timezone: string; channel?: CohortsQuery["channel"] }) {
  const [row] = await prisma.$queryRaw<{ count: number }[]>`
    WITH ${firstOrders(monthsOf(range), { ...scope, currency: "" })}
    SELECT COUNT(DISTINCT f."customerId")::int AS count
    FROM firsts f JOIN placed p ON p."customerId" = f."customerId" AND p.month > f.cohort`;
  return row?.count ?? 0;
}
