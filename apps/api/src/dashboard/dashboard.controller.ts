import { Controller, Get } from "@nestjs/common";
import { CurrentStaff, RequirePermission, type StaffContext } from "../auth/auth.guard.js";
import { LOW_STOCK } from "../catalog/products.js";
import { can } from "../common/rbac.js";
import { summarySelect, toSummary } from "../orders/orders.js";
import { prisma } from "../prisma/prisma.js";
import { getStoreSettings } from "../store/store-settings.js";

const DAYS = 14;

/**
 * Dashboard summary. Sales come from orders and low stock from the catalog, each only for roles
 * that may see them. Support isn't built yet, so its tickets are clearly-flagged SAMPLE data.
 */
@Controller("dashboard")
export class DashboardController {
  @Get("summary")
  @RequirePermission("dashboard", "view")
  async summary(@CurrentStaff() me: StaffContext) {
    const { currency, timezone } = await getStoreSettings();
    const [seesCatalog, seesOrders, seesReports] = await Promise.all((["catalog", "orders", "reports"] as const).map((m) => can(me.user.role, m, "view")));
    // Drafts aren't for sale yet, so they don't count.
    const lowWhere = { stock: { lte: LOW_STOCK }, product: { status: "LIVE" as const } };
    const [lowStockCount, lowStock, sales, recentOrders] = await Promise.all([
      seesCatalog ? prisma.productVariant.count({ where: lowWhere }) : 0,
      seesCatalog
        ? prisma.productVariant.findMany({
            where: lowWhere,
            orderBy: [{ stock: "asc" }, { sku: "asc" }],
            take: 5,
            select: { sku: true, stock: true, optionValues: true, product: { select: { id: true, title: true } } },
          })
        : [],
      seesOrders || seesReports ? salesByDay(currency, timezone) : null,
      seesOrders ? prisma.order.findMany({ orderBy: { number: "desc" }, take: 5, select: summarySelect }) : [],
    ]);

    return {
      currency,
      /** Oldest day first, the last is today. Null for roles that see neither orders nor reports. */
      salesByDay: sales,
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
 * The last 14 days in the store's time zone. `orders` were placed that day, without cancelled ones;
 * `revenue` and `paidOrders` are payments recorded that day, before refunds.
 */
function salesByDay(currency: string, timezone: string) {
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
           (SELECT COUNT(*)::int FROM "order" o WHERE o."createdAt" >= starts AND o."createdAt" < ends AND o.fulfilment <> 'CANCELLED') AS orders,
           (SELECT COUNT(*)::int FROM "order" o WHERE o."paidAt" >= starts AND o."paidAt" < ends AND o.currency = ${currency}) AS "paidOrders",
           (SELECT COALESCE(SUM(o.total), 0)::float8 FROM "order" o WHERE o."paidAt" >= starts AND o."paidAt" < ends AND o.currency = ${currency}) AS revenue
    FROM days ORDER BY day`;
}
