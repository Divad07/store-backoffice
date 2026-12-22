import { Controller, Get, Query, StreamableFile } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { RequirePermission } from "../auth/auth.guard.js";
import { toCsv } from "../catalog/csv.js";
import { moneyText } from "../catalog/products.js";
import { parse } from "../common/zod.js";
import { digitsOf } from "../orders/orders.js";
import { getStoreSettings } from "../store/store-settings.js";
import { analyticsRange, analyticsSchema, compareRange, customersByMonth, type MonthSales, monthsOf, productsByMonth, productTrends, salesByMonth, TOP_PRODUCTS } from "./analytics.js";
import { AMOUNTS, otherCurrencyOrders, rangeOf, salesByDay, salesByProduct, salesSchema, totalsOf } from "./sales.js";

/** Products on the screen, best sellers first; the export has all of them. */
const SHOWN = 100;
const exportSchema = salesSchema.extend({ by: z.enum(["day", "product"]).default("day") });

@Controller("reports")
export class ReportsController {
  /** Totals, every day and the best-selling products of a period. */
  @Get("sales")
  @RequirePermission("reports", "view")
  async sales(@Query() query: unknown) {
    const input = parse(salesSchema, query);
    const { currency, timezone } = await getStoreSettings();
    const range = rangeOf(input, timezone);
    const scope = { ...range, currency, timezone, channel: input.channel };
    const [days, products, otherCurrency] = await Promise.all([salesByDay(scope), salesByProduct(scope), otherCurrencyOrders(scope)]);
    const text = (value: Prisma.Decimal) => moneyText(value, digitsOf(currency));
    const amounts = (row: Record<(typeof AMOUNTS)[number], Prisma.Decimal>) => Object.fromEntries(AMOUNTS.map((key) => [key, text(row[key])]));
    const totals = totalsOf(days);
    return {
      ...range,
      currency,
      timezone,
      totals: { orders: totals.orders, ...amounts(totals) },
      days: days.map((d) => ({ date: d.date, orders: d.orders, ...amounts(d) })),
      products: products.slice(0, SHOWN).map((p) => ({ ...p, sales: text(p.sales) })),
      productCount: products.length,
      otherCurrencyOrders: otherCurrency,
    };
  }

  /** Month-by-month trends of a long period, each month next to the same month a year earlier, and the best sellers. */
  @Get("analytics")
  @RequirePermission("reports", "view")
  async analytics(@Query() query: unknown) {
    const input = parse(analyticsSchema, query);
    const { currency, timezone } = await getStoreSettings();
    const range = analyticsRange(input, timezone);
    const earlier = compareRange(range);
    const scope = { ...range, currency, timezone, channel: input.channel };
    const before = { ...earlier, currency, timezone, channel: input.channel };
    const [sales, salesBefore, customers, customersBefore, products, productsBefore, otherCurrency] = await Promise.all([
      salesByMonth(scope), salesByMonth(before), customersByMonth(scope), customersByMonth(before),
      productsByMonth(scope), productsByMonth(before), otherCurrencyOrders(scope),
    ]);
    const text = (value: Prisma.Decimal) => moneyText(value, digitsOf(currency));
    // An average is rounded to the currency's cents; moneyText alone would keep every digit of the division.
    const average = (total: Prisma.Decimal, orders: number) => text(orders ? total.dividedBy(orders).toDecimalPlaces(digitsOf(currency), Prisma.Decimal.ROUND_HALF_UP) : new Prisma.Decimal(0));
    const none = { customers: 0, newCustomers: 0, returningCustomers: 0 };
    const sum = (months: MonthSales[]) => {
      const zero = new Prisma.Decimal(0);
      const t = months.reduce((n, m) => ({ orders: n.orders + m.orders, total: n.total.plus(m.total), refunds: n.refunds.plus(m.refunds), net: n.net.plus(m.net) }), { orders: 0, total: zero, refunds: zero, net: zero });
      return { orders: t.orders, total: text(t.total), refunds: text(t.refunds), net: text(t.net), averageOrder: average(t.total, t.orders) };
    };
    const months = monthsOf(range);
    const trends = productTrends(products, months);
    const soldBefore = new Map(productTrends(productsBefore, monthsOf(earlier)).map((p) => [p.id, p.sales]));
    const productTotal = trends.reduce((n, p) => n.plus(p.sales), new Prisma.Decimal(0));
    return {
      ...range,
      compareFrom: earlier.from,
      compareTo: earlier.to,
      currency,
      timezone,
      totals: { ...sum(sales), ...customers.total },
      before: { ...sum(salesBefore), ...customersBefore.total },
      // Both lists have one row per month, so the same position is the same month a year apart.
      months: sales.map((m, i) => {
        const b = salesBefore[i]!;
        return {
          month: m.month,
          orders: m.orders,
          total: text(m.total),
          refunds: text(m.refunds),
          net: text(m.net),
          averageOrder: average(m.total, m.orders),
          ...(customers.months.get(m.month) ?? none),
          before: { month: b.month, orders: b.orders, net: text(b.net), averageOrder: average(b.total, b.orders), customers: customersBefore.months.get(b.month)?.customers ?? 0 },
        };
      }),
      products: trends.slice(0, TOP_PRODUCTS).map((p) => ({
        id: p.id,
        title: p.title,
        orders: p.orders,
        quantity: p.quantity,
        sales: text(p.sales),
        /** Percent of all product sales in the period, one decimal. */
        share: productTotal.isZero() ? 0 : Number(p.sales.dividedBy(productTotal).times(100).toFixed(1)),
        salesBefore: soldBefore.has(p.id) ? text(soldBefore.get(p.id)!) : null,
        units: p.units,
        deleted: p.id.startsWith("gone:"),
      })),
      productCount: trends.length,
      otherCurrencyOrders: otherCurrency,
    };
  }

  /** The months of a period as CSV, with the same months a year earlier. */
  @Get("analytics/export")
  @RequirePermission("reports", "view")
  async analyticsExport(@Query() query: unknown) {
    const input = parse(analyticsSchema, query);
    const { currency, timezone } = await getStoreSettings();
    const range = analyticsRange(input, timezone);
    const scope = { ...range, currency, timezone, channel: input.channel };
    const before = { ...compareRange(range), currency, timezone, channel: input.channel };
    const [sales, salesBefore, customers] = await Promise.all([salesByMonth(scope), salesByMonth(before), customersByMonth(scope)]);
    const csv = toCsv([
      ["Month", "Paid orders", "Currency", "Total sales", "Refunds", "Net sales", "Average order value", "Customers", "New customers", "Returning customers", "Net sales a year earlier"],
      ...sales.map((m, i) => {
        const c = customers.months.get(m.month);
        return [m.month, m.orders, currency, Number(m.total), Number(m.refunds), Number(m.net), m.orders ? Number(m.total.dividedBy(m.orders).toFixed(2)) : 0,
          c?.customers ?? 0, c?.newCustomers ?? 0, c?.returningCustomers ?? 0, Number(salesBefore[i]!.net)];
      }),
    ]);
    return new StreamableFile(Buffer.from(csv, "utf8"), {
      type: "text/csv; charset=utf-8",
      disposition: `attachment; filename="business-analytics-${range.from}-to-${range.to}.csv"`,
    });
  }

  /** The same figures as CSV, by day or by product. */
  @Get("sales/export")
  @RequirePermission("reports", "view")
  async export(@Query() query: unknown) {
    const { by, ...input } = parse(exportSchema, query);
    const { currency, timezone } = await getStoreSettings();
    const range = rangeOf(input, timezone);
    const scope = { ...range, currency, timezone, channel: input.channel };
    // Amounts are numbers, not text, so a day with more refunds than sales stays a number in a spreadsheet.
    const csv = by === "day"
      ? toCsv([
          ["Date", "Orders", "Currency", "Products", "Discounts", "Shipping", "Total sales", "Refunds", "Net sales"],
          ...(await salesByDay(scope)).map((d) => [d.date, d.orders, currency, ...AMOUNTS.map((key) => Number(d[key]))]),
        ])
      : toCsv([
          ["Product", "Options", "SKU", "Orders", "Units sold", "Currency", "Product sales"],
          ...(await salesByProduct(scope)).map((p) => [p.title, p.optionValues.join(" / "), p.sku, p.orders, p.quantity, currency, Number(p.sales)]),
        ]);
    return new StreamableFile(Buffer.from(csv, "utf8"), {
      type: "text/csv; charset=utf-8",
      disposition: `attachment; filename="sales-by-${by}-${range.from}-to-${range.to}.csv"`,
    });
  }
}
