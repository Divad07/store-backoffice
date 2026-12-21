import { Controller, Get, Query } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { CurrentStaff, RequirePermission, type StaffContext } from "../auth/auth.guard.js";
import { lowStockWhere } from "../catalog/stock.js";
import { can } from "../common/rbac.js";
import { parse } from "../common/zod.js";
import { channelSchema, summarySelect, toSummary } from "../orders/orders.js";
import { prisma } from "../prisma/prisma.js";
import { getStoreSettings } from "../store/store-settings.js";

const DAYS = 14;

const summarySchema = z.object({ channel: channelSchema.optional() });
type Channel = z.infer<typeof channelSchema>;
/** Only orders `o` from this channel; without one, all of them. */
const from = (channel?: Channel) => (channel ? Prisma.sql`AND o.channel = ${channel}::"OrderChannel"` : Prisma.empty);

/**
 * Dashboard summary. Sales come from orders and low stock from the catalog, each only for roles
 * that may see them. `channel` narrows the sales and returning customers, nothing else. Support isn't built yet, so its tickets are clearly-flagged SAMPLE data.
 */
@Controller("dashboard")
export class DashboardController {
  @Get("summary")
  @RequirePermission("dashboard", "view")
  async summary(@CurrentStaff() me: StaffContext, @Query() query: unknown) {
    const { channel } = parse(summarySchema, query);
    const { currency, timezone } = await getStoreSettings();
    const [seesCatalog, seesOrders, seesReports] = await Promise.all((["catalog", "orders", "reports"] as const).map((m) => can(me.user.role, m, "view")));
    // Drafts aren't for sale yet, so they don't count.
    const lowWhere = { ...lowStockWhere(), product: { status: "LIVE" as const } };
    const seesSales = seesOrders || seesReports;
    const [lowStockCount, lowStock, sales, recentOrders, returning] = await Promise.all([
      seesCatalog ? prisma.productVariant.count({ where: lowWhere }) : 0,
      seesCatalog
        ? prisma.productVariant.findMany({
            where: lowWhere,
            orderBy: [{ stock: "asc" }, { sku: "asc" }],
            take: 5,
            select: { sku: true, stock: true, optionValues: true, product: { select: { id: true, title: true } } },
          })
        : [],
      seesSales ? salesByDay(currency, timezone, channel) : null,
      seesOrders ? prisma.order.findMany({ orderBy: { number: "desc" }, take: 5, select: summarySelect }) : [],
      seesSales
        ? Promise.all([returningCustomers(timezone, 0, 7, channel), returningCustomers(timezone, 7, 7, channel), returningCustomers(timezone, 0, 14, channel)])
        : null,
    ]);

    return {
      currency,
      /** Oldest day first, the last is today. Null for roles that see neither orders nor reports. */
      salesByDay: sales,
      /** Customers who ordered in the period, and how many of them had ordered before it. Null like salesByDay. */
      returningCustomers: returning && { last7: returning[0], previous7: returning[1], last14: returning[2] },
      recentOrders: recentOrders.map(toSummary),
      lowStockCount,
      lowStock: lowStock.map((v) => ({
        sku: v.sku,
        productId: v.product.id,
        product: [v.product.title, v.optionValues.join(" / ")].filter(Boolean).join(", "),
        stock: v.stock,
      })),
      // Sample data until Support is built.
      openTicketCount: 7,
      openTickets: [
        { id: "T-311", subject: "Where is my order #10471?", customer: "Ben Ortiz", age: "2h" },
        { id: "T-310", subject: "Wrong size received", customer: "Hana Kim", age: "5h" },
        { id: "T-308", subject: "Discount code not applied", customer: "Sofia Rossi", age: "1d" },
      ],
    };
  }
}

/**
 * `days` local days ending `endsDaysAgo` days before the end of today, in the store's time zone.
 * `customers` placed an order in them, without cancelled ones and guests; `returning` of those had
 * placed one before the period began, on any channel.
 */
async function returningCustomers(timezone: string, endsDaysAgo: number, days: number, channel?: Channel) {
  const [row] = await prisma.$queryRaw<{ customers: number; returning: number }[]>`
    WITH span AS (
      SELECT ((today - make_interval(days => ${endsDaysAgo + days - 1}::int)) AT TIME ZONE ${timezone}) AT TIME ZONE 'UTC' AS starts,
             ((today + make_interval(days => ${1 - endsDaysAgo}::int)) AT TIME ZONE ${timezone}) AT TIME ZONE 'UTC' AS ends
      FROM (SELECT date_trunc('day', now() AT TIME ZONE ${timezone}) AS today) AS t
    ), buyers AS (
      SELECT DISTINCT o."customerId" AS id FROM "order" o, span
      WHERE o."customerId" IS NOT NULL AND o.fulfilment <> 'CANCELLED' AND o."createdAt" >= span.starts AND o."createdAt" < span.ends ${from(channel)}
    )
    SELECT COUNT(*)::int AS customers,
           COUNT(*) FILTER (WHERE EXISTS (
             SELECT 1 FROM "order" p, span
             WHERE p."customerId" = buyers.id AND p.fulfilment <> 'CANCELLED' AND p."createdAt" < span.starts
           ))::int AS returning
    FROM buyers`;
  return row ?? { customers: 0, returning: 0 };
}

/**
 * The last 14 days in the store's time zone. `orders` were placed that day, without cancelled ones;
 * `revenue` and `paidOrders` are payments recorded that day, before refunds.
 */
export function salesByDay(currency: string, timezone: string, channel?: Channel) {
  // Columns hold UTC without a zone, so the start of each local day is turned into UTC to compare.
  return prisma.$queryRaw<{ date: string; orders: number; paidOrders: number; revenue: number }[]>`
    WITH days AS (
      SELECT d AS day,
             (d AT TIME ZONE ${timezone}) AT TIME ZONE 'UTC' AS starts,
             ((d + interval '1 day') AT TIME ZONE ${timezone}) AT TIME ZONE 'UTC' AS ends
      FROM (SELECT date_trunc('day', now() AT TIME ZONE ${timezone}) - make_interval(days => n) AS d
            FROM generate_series(0, ${DAYS - 1}::int) AS n) AS local
    )
    SELECT to_char(day, 'YYYY-MM-DD') AS date,
           (SELECT COUNT(*)::int FROM "order" o WHERE o."createdAt" >= starts AND o."createdAt" < ends AND o.fulfilment <> 'CANCELLED' ${from(channel)}) AS orders,
           (SELECT COUNT(*)::int FROM "order" o WHERE o."paidAt" >= starts AND o."paidAt" < ends AND o.currency = ${currency} ${from(channel)}) AS "paidOrders",
           (SELECT COALESCE(SUM(o.total), 0)::float8 FROM "order" o WHERE o."paidAt" >= starts AND o."paidAt" < ends AND o.currency = ${currency} ${from(channel)}) AS revenue
    FROM days ORDER BY day`;
}
