import { Controller, Get, Query, StreamableFile } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { RequirePermission } from "../auth/auth.guard.js";
import { toCsv } from "../catalog/csv.js";
import { moneyText } from "../catalog/products.js";
import { parse } from "../common/zod.js";
import { digitsOf } from "../orders/orders.js";
import { getStoreSettings } from "../store/store-settings.js";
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
