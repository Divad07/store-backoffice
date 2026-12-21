/**
 * Emails to staff about the store: a new order, stock that runs low and a daily summary. Everyone chooses their own in
 * Settings → Notifications; they only go to active staff whose role can still see what the email is about.
 */
import { Injectable, type OnApplicationBootstrap, type OnApplicationShutdown } from "@nestjs/common";
import { LOW_STOCK, lowStockWhere } from "../catalog/stock.js";
import type { ModuleKey } from "../common/permissions.js";
import { can } from "../common/rbac.js";
import { config } from "../config.js";
import { salesByDay } from "../dashboard/dashboard.controller.js";
import { sendMail } from "../mail/mailer.js";
import { digitsOf, type FullOrder } from "../orders/orders.js";
import { prisma } from "../prisma/prisma.js";
import { getStoreSettings } from "./store-settings.js";

export const notificationFields = { notifyNewOrder: true, notifyLowStock: true, notifyDailySummary: true } as const;
type Notification = keyof typeof notificationFields;

const CHECK_MS = 60_000;
/** Local hour from which the daily summary goes out. */
const SUMMARY_HOUR = 8;
/** Products named in one email; the rest are counted. */
const LISTED = 20;

const link = (path: string) => `${config.WEB_ORIGIN.split(",")[0]}${path}`;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

async function notify(kind: Notification, module: ModuleKey, subject: string, text: string) {
  const [staff, { name }] = await Promise.all([
    prisma.user.findMany({ where: { [kind]: true, status: "ACTIVE" }, select: { email: true, role: true } }),
    getStoreSettings(),
  ]);
  for (const s of staff) {
    if (!(await can(s.role, module, "view"))) continue;
    await sendMail({ to: s.email, subject: `[${name}] ${subject}`, text: `${text}\n\nChoose which emails you get: ${link("/settings/notifications")}` });
  }
}

/** Call after the order is saved. It doesn't hold up, or fail, what the person was doing. */
export function notifyNewOrder(order: Pick<FullOrder, "id" | "number" | "customerName" | "total" | "currency" | "items">): void {
  const units = order.items.reduce((n, i) => n + i.quantity, 0);
  notify(
    "notifyNewOrder", "orders", `New order #${order.number}`,
    `${order.customerName} ordered ${plural(units, "item")} for ${order.total.toFixed(digitsOf(order.currency))} ${order.currency}.\n\n${link(`/orders/${order.id}`)}`,
  ).catch((err: unknown) => console.error("[notifications] new order", err));
}

/**
 * Tell about variants of live products that became low since the last check. Each is marked in the same statement that
 * finds it, so it is told once, also with several API instances, until it is restocked and runs low again.
 */
async function checkStock() {
  await prisma.$executeRaw`UPDATE product_variant SET "lowStockAlerted" = false WHERE "lowStockAlerted" AND stock <> 0 AND stock > COALESCE("lowStockAt", ${LOW_STOCK}::int)`;
  const low = await prisma.$queryRaw<{ title: string; sku: string; optionValues: string[]; stock: number }[]>`
    UPDATE product_variant v SET "lowStockAlerted" = true FROM product p
    WHERE p.id = v."productId" AND p.status = 'LIVE' AND NOT v."lowStockAlerted" AND (v.stock = 0 OR v.stock <= COALESCE(v."lowStockAt", ${LOW_STOCK}::int))
    RETURNING p.title, v.sku, v."optionValues", v.stock`;
  if (!low.length) return;
  low.sort((a, b) => a.stock - b.stock || a.sku.localeCompare(b.sku));
  const lines = low.slice(0, LISTED).map((v) => `- ${[v.title, v.optionValues.join(" / ")].filter(Boolean).join(", ")} (${v.sku}): ${v.stock > 0 ? `${v.stock} left` : "sold out"}`);
  if (low.length > LISTED) lines.push(`…and ${low.length - LISTED} more`);
  await notify("notifyLowStock", "catalog", low.length === 1 ? `Low stock: ${low[0]!.title}` : `Low stock: ${low.length} products`, `${lines.join("\n")}\n\n${link("/catalog/inventory")}`);
}

/** Once a day, from 8:00 in the store's time zone: how yesterday went. */
async function checkSummary() {
  const { currency, timezone } = await getStoreSettings();
  const now = new Date();
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", hourCycle: "h23" }).format(now));
  if (hour < SUMMARY_HOUR) return;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  // Raw, so the settings don't look edited. Only one API instance gets to send it.
  const claimed = await prisma.$executeRaw`UPDATE store_settings SET "summarySentOn" = ${today} WHERE id = 1 AND "summarySentOn" IS DISTINCT FROM ${today}`;
  if (!claimed) return;
  const [days, toShip, low] = await Promise.all([
    salesByDay(currency, timezone),
    prisma.order.count({ where: { fulfilment: "UNFULFILLED" } }),
    prisma.productVariant.count({ where: { ...lowStockWhere(), product: { status: "LIVE" } } }),
  ]);
  const yesterday = days.at(-2)!;
  await notify(
    "notifyDailySummary", "reports", `Daily summary for ${yesterday.date}`,
    [
      `Orders placed: ${yesterday.orders}`,
      `Payments recorded: ${yesterday.paidOrders}, ${yesterday.revenue.toFixed(digitsOf(currency))} ${currency}`,
      `Orders waiting to be shipped now: ${toShip}`,
      `Products low in stock now: ${low}`,
      "",
      link("/"),
    ].join("\n"),
  );
}

@Injectable()
export class StaffNotifications implements OnApplicationBootstrap, OnApplicationShutdown {
  private timer?: NodeJS.Timeout;
  private running: Promise<void> | null = null;

  onApplicationBootstrap() {
    this.timer = setInterval(() => this.check(), CHECK_MS);
    this.check();
  }

  async onApplicationShutdown() {
    clearInterval(this.timer);
    await this.running;
  }

  private check() {
    this.running ??= (async () => {
      for (const job of [checkStock, checkSummary]) await job().catch((err: unknown) => console.error("[notifications]", err));
    })().finally(() => { this.running = null; });
  }
}
