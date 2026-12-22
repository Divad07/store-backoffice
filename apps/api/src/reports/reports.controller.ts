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
import { previousRange, salesByChannel, type ChannelFigures } from "./channels.js";
import { averagesOf, cohortRange, cohortsOf, cohortsSchema, repeatCustomers } from "./cohorts.js";
import { AMOUNTS, otherCurrencyOrders, rangeOf, salesByDay, salesByProduct, salesSchema, totalsOf } from "./sales.js";

const CHANNEL_NAMES = { ONLINE_STORE: "Online store", INSTAGRAM: "Instagram", PHONE: "Phone", IN_PERSON: "In person" } as const;

/** Products on the screen, best sellers first; the export has all of them. */
const SHOWN = 100;
const exportSchema = salesSchema.extend({ by: z.enum(["day", "product"]).default("day") });
/** Channel reports compare every channel, so they take no channel. */
const channelsSchema = salesSchema.omit({ channel: true });
const cohortsExportSchema = cohortsSchema.extend({ show: z.enum(["customers", "retention", "spent"]).default("retention") });
/** An amount divided by a count, rounded to the currency's cents; moneyText alone would keep every digit of the division. */
const divided = (amount: Prisma.Decimal, by: number, currency: string) => (by ? amount.dividedBy(by).toDecimalPlaces(digitsOf(currency), Prisma.Decimal.ROUND_HALF_UP) : new Prisma.Decimal(0));
const csvFile = (csv: string, name: string) => new StreamableFile(Buffer.from(csv, "utf8"), { type: "text/csv; charset=utf-8", disposition: `attachment; filename="${name}"` });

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

  /** Customers grouped by the month of their first order, and how many of them ordered again in each month after. */
  @Get("cohorts")
  @RequirePermission("reports", "view")
  async cohorts(@Query() query: unknown) {
    const input = parse(cohortsSchema, query);
    const { currency, timezone } = await getStoreSettings();
    const range = cohortRange(input, timezone);
    const scope = { currency, timezone, channel: input.channel };
    const [cohorts, repeat] = await Promise.all([cohortsOf(range, scope), repeatCustomers(range, scope)]);
    const text = (value: Prisma.Decimal) => moneyText(value, digitsOf(currency));
    const customers = cohorts.reduce((n, c) => n + c.customers, 0);
    const net = cohorts.reduce((n, c) => n.plus(c.net.reduce((s, v) => s.plus(v), new Prisma.Decimal(0))), new Prisma.Decimal(0));
    return {
      ...range,
      currency,
      timezone,
      totals: {
        customers,
        repeatCustomers: repeat,
        /** Percent of the period's new customers who ordered again in a later month, one decimal. */
        repeatRate: customers ? Number(((repeat / customers) * 100).toFixed(1)) : 0,
        orders: cohorts.reduce((n, c) => n + c.orders.reduce((s, v) => s + v, 0), 0),
        net: text(net),
        spentPerCustomer: text(divided(net, customers, currency)),
      },
      // Oldest first. Each list has one entry per month from the cohort's month to this month, so later cohorts have fewer.
      cohorts: cohorts.map((c) => ({
        month: c.month,
        customers: c.customers,
        active: c.active,
        orders: c.orders,
        net: c.net.map(text),
        /** What a customer of the cohort spent up to the end of each month. */
        spent: c.net.map((_, i) => text(divided(c.net.slice(0, i + 1).reduce((s, v) => s.plus(v), new Prisma.Decimal(0)), c.customers, currency))),
      })),
      average: averagesOf(cohorts).map((a) => ({ ...a, spent: a.spent === null ? null : text(a.spent.toDecimalPlaces(digitsOf(currency), Prisma.Decimal.ROUND_HALF_UP)) })),
    };
  }

  /** The cohort table as CSV: active customers, the percent of the cohort they are, or what a customer spent so far. */
  @Get("cohorts/export")
  @RequirePermission("reports", "view")
  async cohortsExport(@Query() query: unknown) {
    const { show, ...input } = parse(cohortsExportSchema, query);
    const { currency, timezone } = await getStoreSettings();
    const range = cohortRange(input, timezone);
    const cohorts = await cohortsOf(range, { currency, timezone, channel: input.channel });
    const value = (c: (typeof cohorts)[number], i: number) => {
      if (show === "customers") return c.active[i]!;
      if (show === "retention") return c.customers ? Number(((c.active[i]! / c.customers) * 100).toFixed(1)) : 0;
      return Number(divided(c.net.slice(0, i + 1).reduce((s, v) => s.plus(v), new Prisma.Decimal(0)), c.customers, currency));
    };
    const csv = toCsv([
      ["First order", "Customers", ...(show === "spent" ? ["Currency"] : []), ...cohorts.map((_, i) => `Month ${i}`)],
      ...cohorts.map((c) => [c.month, c.customers, ...(show === "spent" ? [currency] : []), ...c.active.map((_, i) => value(c, i))]),
    ]);
    return csvFile(csv, `customer-cohorts-${show}-${range.from}-to-${range.to}.csv`);
  }

  /** Every sales channel side by side for a range of days, with the same number of days just before. */
  @Get("channels")
  @RequirePermission("reports", "view")
  async channels(@Query() query: unknown) {
    const input = parse(channelsSchema, query);
    const { currency, timezone } = await getStoreSettings();
    const range = rangeOf(input, timezone);
    const earlier = previousRange(range);
    const [now, before, otherCurrency] = await Promise.all([
      salesByChannel({ ...range, currency, timezone }),
      salesByChannel({ ...earlier, currency, timezone }),
      otherCurrencyOrders({ ...range, currency, timezone }),
    ]);
    const text = (value: Prisma.Decimal) => moneyText(value, digitsOf(currency));
    const figures = (f: ChannelFigures) => ({
      orders: f.orders,
      units: f.units,
      total: text(f.total),
      refunds: text(f.refunds),
      net: text(f.net),
      averageOrder: text(divided(f.total, f.orders, currency)),
      customers: f.customers,
      newCustomers: f.newCustomers,
    });
    const brief = (f: ChannelFigures) => ({ orders: f.orders, net: text(f.net), customers: f.customers });
    return {
      ...range,
      compareFrom: earlier.from,
      compareTo: earlier.to,
      currency,
      timezone,
      totals: { ...figures(now.total), before: brief(before.total) },
      channels: [...now.channels].map(([channel, f]) => ({
        channel: channel.toLowerCase(),
        ...figures(f),
        /** Percent of the store's total sales, one decimal. Total, not net, so a channel with refunds only doesn't go negative. */
        share: now.total.total.isZero() ? 0 : Number(f.total.dividedBy(now.total.total).times(100).toFixed(1)),
        before: brief(before.channels.get(channel)!),
      })),
      otherCurrencyOrders: otherCurrency,
    };
  }

  /** The channels as CSV, with net sales of the days before. */
  @Get("channels/export")
  @RequirePermission("reports", "view")
  async channelsExport(@Query() query: unknown) {
    const input = parse(channelsSchema, query);
    const { currency, timezone } = await getStoreSettings();
    const range = rangeOf(input, timezone);
    const [now, before] = await Promise.all([salesByChannel({ ...range, currency, timezone }), salesByChannel({ ...previousRange(range), currency, timezone })]);
    const row = (label: string, f: ChannelFigures, b: ChannelFigures) =>
      [label, f.orders, f.units, currency, Number(f.total), Number(f.refunds), Number(f.net), Number(divided(f.total, f.orders, currency)), f.customers, f.newCustomers, Number(b.net)];
    const csv = toCsv([
      ["Channel", "Paid orders", "Units sold", "Currency", "Total sales", "Refunds", "Net sales", "Average order value", "Customers", "New customers", "Net sales the days before"],
      ...[...now.channels].map(([channel, f]) => row(CHANNEL_NAMES[channel], f, before.channels.get(channel)!)),
      row("All channels", now.total, before.total),
    ]);
    return csvFile(csv, `sales-channels-${range.from}-to-${range.to}.csv`);
  }
}
