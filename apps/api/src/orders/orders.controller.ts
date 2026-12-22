import { BadRequestException, Body, ConflictException, Controller, Delete, Get, HttpCode, NotFoundException, Param, Post, Put, Query, Req, StreamableFile } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { Request } from "express";
import { z } from "zod";
import { audit, clientInfo, type AuditAction } from "../audit/audit.js";
import { CurrentStaff, RequirePermission, type StaffContext } from "../auth/auth.guard.js";
import { toCsv } from "../catalog/csv.js";
import { moneyText } from "../catalog/products.js";
import { parse } from "../common/zod.js";
import { findCustomer, mergeTags, noteSchema, phoneSearch } from "../customers/customers.js";
import { queueSaleEmail } from "../marketing/affiliate-emails.js";
import { findActiveAffiliate, updateCommission } from "../marketing/commission.js";
import { usableDiscount } from "../marketing/discounts.js";
import { emailsOfOrder, emailSummary, kickQueue, resendEmail } from "../marketing/emails.js";
import { manualTemplates, queueOrderEmails, sendManualEmail } from "../marketing/order-emails.js";
import type { OrderStep } from "../marketing/templates.js";
import { prisma } from "../prisma/prisma.js";
import { notifyNewOrder } from "../store/staff-notifications.js";
import { getStoreSettings } from "../store/store-settings.js";
import {
  cancel, CHANNELS, contactSchema, createOrder, editOrder, editSchema, hold, holdSchema, release, orderNoteSchema, setContact, setNote, MAX_ORDER_TAGS, tagsSchema, usedOrderTags, digitsOf, findOrder, markDelivered, markPaid, markReturned, markShipped, orderSchema, ordersOf, paidSchema, picturesOf, refund, refundSchema,
  requireContact, rethrowCustomer, returnedSchema, rfmGroup, shippedSchema, summarySelect, toDetail, toNote, toSummary, versionSchema, type FullOrder,
} from "./orders.js";

const listSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  q: z.string().trim().max(200).optional(),
  payment: z.enum(["PENDING", "PAID", "PARTIALLY_REFUNDED", "REFUNDED"]).optional(),
  fulfilment: z.enum(["UNFULFILLED", "SHIPPED", "DELIVERED", "RETURNED", "CANCELLED"]).optional(),
  channel: z.enum(CHANNELS).optional(),
  /** open: not archived and still going (not cancelled or returned). archived: put away. Left out: every order. */
  status: z.enum(["open", "archived"]).optional(),
  tag: z.string().trim().max(40).optional(),
  sort: z.enum(["number", "customer", "placed", "payment", "fulfilment", "total"]).default("number"),
  // Left out = the usual direction for that column.
  dir: z.enum(["asc", "desc"]).optional(),
});
type Direction = Prisma.SortOrder | undefined;
// Payment and delivery sort by how far along the order is, not by name. Equal rows are newest first.
const ORDER: Record<z.output<typeof listSchema>["sort"], (dir: Direction) => Prisma.OrderOrderByWithRelationInput[]> = {
  number: (dir = "desc") => [{ number: dir }],
  customer: (dir = "asc") => [{ customerName: dir }, { number: "desc" }],
  placed: (dir = "desc") => [{ createdAt: dir }, { number: dir }],
  payment: (dir = "asc") => [{ payment: dir }, { number: "desc" }],
  fulfilment: (dir = "asc") => [{ fulfilment: dir }, { number: "desc" }],
  total: (dir = "desc") => [{ total: dir }, { number: "desc" }],
};

/** Steps the customer can get emails about, if any are switched on. */
const EMAILS: Partial<Record<AuditAction, OrderStep>> = {
  ORDER_PAID: "order_paid",
  ORDER_SHIPPED: "order_shipped",
  ORDER_DELIVERED: "order_delivered",
  ORDER_RETURNED: "order_returned",
  ORDER_REFUNDED: "order_refunded",
  ORDER_CANCELLED: "order_cancelled",
};

/** "1001" or "#1001". A longer number doesn't fit the column, so it can only be a phone number. */
function orderNumber(q: string): number | null {
  return /^#?\d{1,9}$/.test(q) ? Number(q.replace("#", "")) : null;
}

const EXPORT_LIMIT = 10_000;
const idsSchema = z.array(z.string()).min(1, "Choose at least one order").max(250, "Choose up to 250 orders at a time");
const CHANNEL_NAMES: Record<(typeof CHANNELS)[number], string> = { ONLINE_STORE: "Online store", INSTAGRAM: "Instagram", PHONE: "Phone", IN_PERSON: "In person" };

/** The orders a print page asks for: comma-separated ids. */
const printIds = (raw: unknown) => parse(idsSchema, typeof raw === "string" ? raw.split(",").filter(Boolean) : raw);

/** Rows in the order the ids were given; ids that match nothing are left out. */
function inIdOrder<T extends { id: string }>(ids: string[], rows: T[]): T[] {
  const byId = new Map(rows.map((o) => [o.id, o]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}

/** The store as printed pages show it: name, return address and how to reach it. */
async function printStore() {
  const store = await getStoreSettings();
  return {
    name: store.name,
    address: [store.legalName, store.addressLine1, store.addressLine2, [store.postalCode, store.city].filter(Boolean).join(" "), store.region].filter(Boolean),
    /** ISO code; the screen writes out the name. */
    country: store.country,
    email: store.contactEmail,
    phone: store.phone,
    /** E.g. "Main warehouse". */
    shipsFrom: store.shipsFrom,
    /** The tax registration number; invoices print it. */
    taxId: store.taxId,
    /** How dates and money are written on paper (Settings → Languages). */
    locale: store.locale,
    /** At the bottom of invoices and packing slips (Settings → Checkout). */
    note: store.invoiceNote,
    websiteUrl: store.websiteUrl,
    /** Unpaid invoices say how to pay (Settings → Payments). */
    paymentInstructions: store.paymentMethods.filter((m) => m.instructions).map((m) => ({ name: m.name, instructions: m.instructions! })),
    /** Only those customers can open: live, on the store's website (Settings → Policies). */
    policies: store.policies.flatMap((p) => (p.url ? [{ label: p.label, url: p.url }] : [])),
  };
}

/** The list's search and filters, shared by the list and its export. */
function listQuery(query: Record<string, unknown>) {
  const upper = (v: unknown) => (typeof v === "string" ? v.toUpperCase() : v);
  const { page, pageSize, q, payment, fulfilment, channel, status, tag, sort, dir } = parse(listSchema, {
    ...query, payment: upper(query.payment), fulfilment: upper(query.fulfilment), channel: upper(query.channel),
  });
  const number = q ? orderNumber(q) : null;
  const phone = q ? phoneSearch(q) : null;
  const where: Prisma.OrderWhereInput = {
    ...(payment ? { payment } : {}),
    ...(channel ? { channel } : {}),
    ...(tag ? { tags: { has: tag } } : {}),
    ...(status === "archived" ? { archivedAt: { not: null } } : {}),
    // A fulfilment filter narrows "open" further, so both can't sit in one key.
    ...(status === "open" ? { archivedAt: null, AND: [{ fulfilment: { notIn: ["CANCELLED", "RETURNED"] } }] } : {}),
    ...(fulfilment ? { fulfilment } : {}),
    ...(q
      ? {
          OR: [
            { customerName: { contains: q, mode: "insensitive" } },
            { email: { contains: q, mode: "insensitive" } },
            ...(number !== null ? [{ number }] : []),
            ...(phone ? [{ phone: { contains: phone } }] : []),
          ],
        }
      : {}),
  };
  return { page, pageSize, sort, dir, where };
}

@Controller("orders")
export class OrdersController {
  /** Newest first unless `sort` says otherwise. Filters are the lower-case names the API also answers with. */
  @Get()
  @RequirePermission("orders", "view")
  async list(@Query() query: Record<string, unknown>) {
    const { page, pageSize, sort, dir, where } = listQuery(query);
    const [total, rows] = await Promise.all([
      prisma.order.count({ where }),
      prisma.order.findMany({ where, orderBy: ORDER[sort](dir), skip: (page - 1) * pageSize, take: pageSize, select: summarySelect }),
    ]);
    return { items: rows.map(toSummary), total, page, pages: Math.max(1, Math.ceil(total / pageSize)) };
  }

  /**
   * The figures above the list. The last 7 days are local days in the store's time zone, today
   * included, without cancelled orders; `items` counts units, not lines.
   */
  @Get("stats")
  @RequirePermission("orders", "view")
  async stats() {
    const { timezone } = await getStoreSettings();
    const [[week], unfulfilled, delivered] = await Promise.all([
      prisma.$queryRaw<{ orders: number; items: number }[]>`
        SELECT COUNT(*)::int AS orders, COALESCE(SUM(i.units), 0)::int AS items
        FROM "order" o
        LEFT JOIN LATERAL (SELECT SUM(quantity) AS units FROM "order_item" WHERE "orderId" = o.id) i ON true
        WHERE o.fulfilment <> 'CANCELLED'
          AND o."createdAt" >= ((date_trunc('day', now() AT TIME ZONE ${timezone}) - interval '6 days') AT TIME ZONE ${timezone}) AT TIME ZONE 'UTC'`,
      prisma.order.count({ where: { fulfilment: "UNFULFILLED" } }),
      prisma.order.count({ where: { fulfilment: "DELIVERED" } }),
    ]);
    return { last7Days: week ?? { orders: 0, items: 0 }, unfulfilled, delivered };
  }

  /** The list as CSV, with the same search, filters and order; at most EXPORT_LIMIT rows. */
  @Get("export")
  @RequirePermission("orders", "view")
  async export(@Query() query: Record<string, unknown>, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const { sort, dir, where } = listQuery(query);
    const rows = await prisma.order.findMany({
      where,
      orderBy: ORDER[sort](dir),
      take: EXPORT_LIMIT,
      select: { ...summarySelect, subtotal: true, shippingCost: true, discount: true, refundedTotal: true, paymentMethod: true },
    });
    const header = ["Order", "Placed (UTC)", "Channel", "Customer", "Email", "Phone", "Payment", "Fulfilment", "Items", "Currency", "Subtotal", "Shipping", "Discount", "Total", "Refunded", "Payment method", "Tags", "Archived"];
    const csv = toCsv([
      header,
      ...rows.map((o) => {
        const s = toSummary(o);
        const money = (v: Prisma.Decimal) => moneyText(v, digitsOf(o.currency));
        return [
          `#${o.number}`, o.createdAt.toISOString().slice(0, 16).replace("T", " "), CHANNEL_NAMES[o.channel], o.customerName, o.email, o.phone,
          s.payment.replace("_", " "), s.fulfilment, s.itemCount, o.currency,
          money(o.subtotal), money(o.shippingCost), money(o.discount), s.total, money(o.refundedTotal), o.paymentMethod, o.tags.join(", "), o.archivedAt ? "Yes" : "No",
        ];
      }),
    ]);
    await audit({ action: "ORDERS_EXPORTED", actorId: me.user.id, ...clientInfo(req.headers), metadata: { rows: rows.length } });
    return new StreamableFile(Buffer.from(csv, "utf8"), { type: "text/csv; charset=utf-8", disposition: `attachment; filename="orders-${new Date().toISOString().slice(0, 10)}.csv"` });
  }

  /**
   * What packing slips print: the store's return address and, per order, who gets it and what goes
   * in the box. No prices. `ids` is comma-separated; orders come back in that order.
   */
  @Get("packing-slips")
  @RequirePermission("orders", "view")
  async packingSlips(@Query("ids") raw: unknown) {
    const ids = printIds(raw);
    const [store, rows] = await Promise.all([
      printStore(),
      prisma.order.findMany({
        where: { id: { in: ids } },
        select: {
          id: true, number: true, createdAt: true, customerName: true, email: true, phone: true, shippingAddress: true, channel: true,
          items: { orderBy: { sortOrder: "asc" }, select: { title: true, sku: true, optionValues: true, quantity: true } },
        },
      }),
    ]);
    return { store, orders: inIdOrder(ids, rows).map((o) => ({ ...o, channel: CHANNEL_NAMES[o.channel] })) };
  }

  /**
   * What invoices print: the store, who is billed, every line with its price, the totals with the
   * tax already in them, and what was paid and refunded. The invoice number is the order number.
   */
  @Get("invoices")
  @RequirePermission("orders", "view")
  async invoices(@Query("ids") raw: unknown) {
    const ids = printIds(raw);
    const [store, rows] = await Promise.all([
      printStore(),
      prisma.order.findMany({
        where: { id: { in: ids } },
        select: {
          id: true, number: true, createdAt: true, customerName: true, email: true, phone: true, shippingAddress: true, billingAddress: true, shippingMethod: true, channel: true,
          currency: true, subtotal: true, shippingCost: true, discount: true, total: true, taxName: true, taxRate: true, taxAmount: true, refundedTotal: true,
          payment: true, paymentMethod: true, paidAt: true, fulfilment: true,
          items: { orderBy: [{ sortOrder: "asc" }, { id: "asc" }], select: { title: true, sku: true, optionValues: true, unitPrice: true, quantity: true } },
          refunds: { orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { amount: true, reason: true, createdAt: true } },
          affiliateSale: { select: { affiliate: { select: { code: true } } } },
          discountUse: { select: { code: true } },
        },
      }),
    ]);
    return {
      store,
      orders: inIdOrder(ids, rows).map((o) => {
        const money = (v: Prisma.Decimal) => moneyText(v, digitsOf(o.currency));
        return {
          id: o.id, number: o.number, createdAt: o.createdAt, channel: CHANNEL_NAMES[o.channel],
          customerName: o.customerName, email: o.email, phone: o.phone,
          shippingAddress: o.shippingAddress,
          /** Null = same as the shipping address, or nothing to print when that is null too. */
          billingAddress: o.billingAddress ?? o.shippingAddress,
          shippingMethod: o.shippingMethod,
          currency: o.currency,
          items: o.items.map((i) => ({ title: i.title, sku: i.sku, optionValues: i.optionValues, quantity: i.quantity, unitPrice: money(i.unitPrice), lineTotal: money(i.unitPrice.times(i.quantity)) })),
          subtotal: money(o.subtotal),
          shippingCost: money(o.shippingCost),
          discount: money(o.discount),
          /** The codes that gave the discount, if any. */
          discountCodes: [o.affiliateSale?.affiliate?.code, o.discountUse?.code].filter((c): c is string => Boolean(c)),
          /** Already in the total. */
          tax: o.taxName && o.taxRate && o.taxAmount ? { name: o.taxName, rate: o.taxRate.toString(), amount: money(o.taxAmount) } : null,
          total: money(o.total),
          payment: o.payment.toLowerCase(),
          paymentMethod: o.paymentMethod,
          paidAt: o.paidAt,
          cancelled: o.fulfilment === "CANCELLED",
          refunds: o.refunds.map((r) => ({ amount: money(r.amount), reason: r.reason, createdAt: r.createdAt })),
          refundedTotal: money(o.refundedTotal),
        };
      }),
    };
  }

  /**
   * What shipping labels print: where the parcel comes from and goes to, and how it travels. Orders
   * that are picked up or cancelled have nothing to ship; their numbers come back in `skipped`.
   */
  @Get("shipping-labels")
  @RequirePermission("orders", "view")
  async shippingLabels(@Query("ids") raw: unknown) {
    const ids = printIds(raw);
    const [store, rows] = await Promise.all([
      printStore(),
      prisma.order.findMany({
        where: { id: { in: ids } },
        select: {
          id: true, number: true, createdAt: true, customerName: true, phone: true, shippingAddress: true, shippingMethod: true, carrier: true, trackingNumber: true, fulfilment: true,
          items: { select: { quantity: true } },
        },
      }),
    ]);
    const ordered = inIdOrder(ids, rows);
    const ships = (o: (typeof rows)[number]) => o.shippingAddress !== null && o.fulfilment !== "CANCELLED";
    return {
      store,
      orders: ordered.filter(ships).map(({ items, fulfilment: _, ...o }) => ({ ...o, units: items.reduce((n, i) => n + i.quantity, 0) })),
      skipped: ordered.filter((o) => !ships(o)).map((o) => o.number),
    };
  }

  /** Every order tag in use, for suggestions and the tag filter. */
  @Get("tags")
  @RequirePermission("orders", "view")
  tags() {
    return usedOrderTags();
  }

  /** Adds tags to several orders; tags they already carry are kept once. */
  @Post("tags")
  @HttpCode(200)
  @RequirePermission("orders", "edit")
  async addTags(@Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const { ids, tags } = parse(z.object({ ids: idsSchema, tags: tagsSchema.refine((t) => t.length > 0, "Enter a tag") }), body);
    const orders = await prisma.order.findMany({ where: { id: { in: ids } }, select: { id: true, tags: true } });
    const tooMany = orders.find((o) => mergeTags(o.tags, tags).length > MAX_ORDER_TAGS);
    if (tooMany) throw new BadRequestException({ code: "TOO_MANY_TAGS", message: `An order can have up to ${MAX_ORDER_TAGS} tags.` });
    await prisma.$transaction(orders.map((o) => prisma.order.update({ where: { id: o.id }, data: { tags: mergeTags(o.tags, tags), updatedById: me.user.id } })));
    await audit({ action: "ORDERS_TAGGED", actorId: me.user.id, ...clientInfo(req.headers), metadata: { count: orders.length, tags } });
    return { updated: orders.length };
  }

  /** Puts orders away, or brings them back. Nothing else about them changes. */
  @Post("archive")
  @HttpCode(200)
  @RequirePermission("orders", "edit")
  async archive(@Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const { ids, archived } = parse(z.object({ ids: idsSchema, archived: z.boolean() }), body);
    const { count } = await prisma.order.updateMany({
      where: { id: { in: ids }, archivedAt: archived ? null : { not: null } },
      data: { archivedAt: archived ? new Date() : null, updatedById: me.user.id },
    });
    await audit({ action: archived ? "ORDERS_ARCHIVED" : "ORDERS_UNARCHIVED", actorId: me.user.id, ...clientInfo(req.headers), metadata: { count } });
    return { updated: count };
  }

  /** Archives every order that is paid and delivered: nothing is left to do for them. */
  @Post("archive-settled")
  @HttpCode(200)
  @RequirePermission("orders", "edit")
  async archiveSettled(@CurrentStaff() me: StaffContext, @Req() req: Request) {
    const { count } = await prisma.order.updateMany({
      where: { archivedAt: null, payment: "PAID", fulfilment: "DELIVERED" },
      data: { archivedAt: new Date(), updatedById: me.user.id },
    });
    await audit({ action: "ORDERS_ARCHIVED", actorId: me.user.id, ...clientInfo(req.headers), metadata: { count, settled: true } });
    return { updated: count };
  }

  /** What can be put in an order. Separate from the catalog, so taking orders doesn't need catalog access. */
  @Get("products")
  @RequirePermission("orders", "edit")
  async products(@Query() query: unknown) {
    const { q } = parse(z.object({ q: z.string().trim().max(200).default("") }), query);
    const { currency } = await getStoreSettings();
    const rows = await prisma.productVariant.findMany({
      where: {
        product: { status: "LIVE" },
        ...(q ? { OR: [{ sku: { contains: q, mode: "insensitive" } }, { product: { title: { contains: q, mode: "insensitive" } } }] } : {}),
      },
      orderBy: [{ product: { title: "asc" } }, { sortOrder: "asc" }, { id: "asc" }],
      take: 20,
      include: { product: { select: { title: true } } },
    });
    return rows.map((v) => ({ variantId: v.id, title: v.product.title, optionValues: v.optionValues, sku: v.sku, price: moneyText(v.price, digitsOf(currency)), stock: v.stock }));
  }

  /** Whose code it is and what the customer gets off. Separate from Marketing, so taking orders doesn't need access to it. */
  @Get("affiliate-code")
  @RequirePermission("orders", "edit")
  async affiliateCode(@Query() query: unknown) {
    const { code } = parse(z.object({ code: z.string("Enter a code").trim().toUpperCase().min(1, "Enter a code").max(40, "That code is too long") }), query);
    const found = await findActiveAffiliate(prisma, code);
    if (!found) throw new NotFoundException({ code: "CODE_NOT_FOUND", message: `No active affiliate has the code ${code}.` });
    return { code, name: found.name, discountRate: found.discountRate.toString() };
  }

  /** What a discount code gives, or why it can't be used. Separate from Marketing for the same reason. */
  @Get("discount-code")
  @RequirePermission("orders", "edit")
  async discountCode(@Query() query: unknown) {
    const { code } = parse(z.object({ code: z.string("Enter a code").trim().toUpperCase().min(1, "Enter a code").max(40, "That code is too long") }), query);
    const { currency } = await getStoreSettings();
    const { type, value, minSubtotal } = await usableDiscount(prisma, code, currency);
    return { code, type, value: value.toString(), minSubtotal: minSubtotal && moneyText(minSubtotal, digitsOf(currency)) };
  }

  /** The emails staff can choose to send about an order. */
  @Get("email-templates")
  @RequirePermission("orders", "edit")
  emailTemplates() {
    return manualTemplates(prisma);
  }

  /** Order history, lifetime value and RFM group, for the customer page. */
  @Get("by-customer/:customerId")
  @RequirePermission("orders", "view")
  async byCustomer(@Param("customerId") customerId: string) {
    const customer = await findCustomer(prisma, customerId);
    const where = ordersOf(customer);
    const { currency } = await getStoreSettings();
    const [count, latest, spent] = await Promise.all([
      prisma.order.count({ where }),
      prisma.order.findMany({ where, orderBy: { number: "desc" }, take: 10, select: summarySelect }),
      // Amounts in an earlier store currency can't be added up with these.
      prisma.order.aggregate({ where: { AND: [where, { currency, payment: { not: "PENDING" } }] }, _sum: { total: true, refundedTotal: true } }),
    ]);
    const paid = (spent._sum.total ?? new Prisma.Decimal(0)).minus(spent._sum.refundedTotal ?? 0);
    const [lastItems, rfm] = await Promise.all([latest[0] ? picturesOf(latest[0].id) : [], rfmGroup(customer, paid, currency)]);
    return { count, latest: latest.map(toSummary), lastItems, currency, lifetimeValue: moneyText(paid, digitsOf(currency)), rfm };
  }

  @Get(":id")
  @RequirePermission("orders", "view")
  async get(@Param("id") id: string) {
    return toDetail(await findOrder(prisma, id));
  }

  @Post()
  @RequirePermission("orders", "edit")
  async create(@Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const store = await getStoreSettings();
    const { currency } = store;
    const input = parse(orderSchema(digitsOf(currency)), body);
    requireContact(input, store);
    const id = await prisma
      .$transaction(async (tx) => {
        const orderId = await createOrder(tx, input, store, me.user.id);
        const placed = await findOrder(tx, orderId);
        await queueOrderEmails(tx, "order_placed", placed, store);
        await queueSaleEmail(tx, placed, store);
        return orderId;
      })
      .catch(rethrowCustomer);
    kickQueue();
    const saved = await findOrder(prisma, id);
    notifyNewOrder(saved);
    const order = toDetail(saved);
    await audit({ action: "ORDER_CREATED", actorId: me.user.id, ...clientInfo(req.headers), targetId: id, metadata: { number: order.number, amount: `${order.total} ${currency}` } });
    return order;
  }

  @Post(":id/paid")
  @RequirePermission("orders", "edit")
  paid(@Param("id") id: string, @Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const input = parse(paidSchema, body);
    return this.step(id, me, req, "ORDER_PAID", (tx, order) => markPaid(tx, order, input, me.user.id), (o) => ({ amount: `${o.total} ${o.currency}` }));
  }

  /** Records a refund. It doesn't move money: staff send it back themselves. */
  @Post(":id/refunds")
  @RequirePermission("orders", "edit")
  async refund(@Param("id") id: string, @Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const { currency } = await findOrder(prisma, id);
    const digits = digitsOf(currency);
    const input = parse(refundSchema(digits), body);
    return this.step(id, me, req, "ORDER_REFUNDED", (tx, order) => refund(tx, order, input, me.user.id), () => ({ amount: `${moneyText(input.amount, digits)} ${currency}` }));
  }

  @Post(":id/shipped")
  @RequirePermission("orders", "edit")
  shipped(@Param("id") id: string, @Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const input = parse(shippedSchema, body);
    return this.step(id, me, req, "ORDER_SHIPPED", (tx, order) => markShipped(tx, order, input, me.user.id));
  }

  @Post(":id/delivered")
  @RequirePermission("orders", "edit")
  delivered(@Param("id") id: string, @Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const input = parse(versionSchema, body);
    return this.step(id, me, req, "ORDER_DELIVERED", (tx, order) => markDelivered(tx, order, input, me.user.id));
  }

  @Post(":id/returned")
  @RequirePermission("orders", "edit")
  returned(@Param("id") id: string, @Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const input = parse(returnedSchema, body);
    return this.step(id, me, req, "ORDER_RETURNED", (tx, order) => markReturned(tx, order, input, me.user.id), () => ({ restocked: input.restock }));
  }

  @Post(":id/cancelled")
  @RequirePermission("orders", "edit")
  cancelled(@Param("id") id: string, @Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const input = parse(versionSchema, body);
    return this.step(id, me, req, "ORDER_CANCELLED", (tx, order) => cancel(tx, order, input, me.user.id));
  }

  /** Changes the products and amounts of an order that isn't paid, or only the shipping method. */
  @Put(":id/contents")
  @RequirePermission("orders", "edit")
  async edit(@Param("id") id: string, @Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const { currency } = await findOrder(prisma, id);
    const input = parse(editSchema(digitsOf(currency)), body);
    return this.step(id, me, req, "ORDER_EDITED", (tx, order) => editOrder(tx, order, input, me.user.id), (o) => ({ amount: `${o.total} ${o.currency}` }));
  }

  /** Keeps an order from being shipped or picked up until it is released. */
  @Post(":id/hold")
  @RequirePermission("orders", "edit")
  hold(@Param("id") id: string, @Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const input = parse(holdSchema, body);
    return this.step(id, me, req, "ORDER_HELD", (tx, order) => hold(tx, order, input, me.user.id));
  }

  @Post(":id/release")
  @RequirePermission("orders", "edit")
  release(@Param("id") id: string, @Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const input = parse(versionSchema, body);
    return this.step(id, me, req, "ORDER_RELEASED", (tx, order) => release(tx, order, input, me.user.id));
  }

  /** The one note beside the order. Empty removes it. */
  @Put(":id/note")
  @RequirePermission("orders", "edit")
  setNote(@Param("id") id: string, @Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const input = parse(orderNoteSchema, body);
    return this.step(id, me, req, "ORDER_NOTE_CHANGED", (tx, order) => setNote(tx, order, input, me.user.id));
  }

  /** Who the order is for and where it goes. */
  @Put(":id/contact")
  @RequirePermission("orders", "edit")
  async setContact(@Param("id") id: string, @Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const input = parse(contactSchema, body);
    requireContact(input, await getStoreSettings());
    return this.step(id, me, req, "ORDER_CONTACT_CHANGED", (tx, order) => setContact(tx, order, input, me.user.id));
  }

  /** Replaces one order's tags. */
  @Put(":id/tags")
  @RequirePermission("orders", "edit")
  async setTags(@Param("id") id: string, @Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const { tags, updatedAt } = parse(z.object({ tags: tagsSchema, updatedAt: z.iso.datetime() }), body);
    const { count } = await prisma.order.updateMany({ where: { id, updatedAt: new Date(updatedAt) }, data: { tags, updatedById: me.user.id } });
    if (!count) {
      if (!(await prisma.order.count({ where: { id } }))) throw new NotFoundException({ code: "ORDER_NOT_FOUND", message: "This order doesn't exist." });
      throw new ConflictException({ code: "ORDER_CHANGED", message: "Someone else just changed this order. Reload to see where it is now." });
    }
    const order = toDetail(await findOrder(prisma, id));
    await audit({ action: "ORDER_TAGS_CHANGED", actorId: me.user.id, ...clientInfo(req.headers), targetId: id, metadata: { number: order.number, tags } });
    return order;
  }

  /** Timeline comments are saved on their own, so adding one never clashes with someone working on the order. */
  @Post(":id/notes")
  @RequirePermission("orders", "edit")
  async addNote(@Param("id") id: string, @Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const { text } = parse(noteSchema, body);
    const { number } = await findOrder(prisma, id);
    const note = await prisma.orderNote.create({ data: { orderId: id, authorId: me.user.id, text }, include: { author: { select: { name: true } } } });
    await audit({ action: "ORDER_NOTE_ADDED", actorId: me.user.id, ...clientInfo(req.headers), targetId: id, metadata: { number } });
    return toNote(note);
  }

  @Delete(":id/notes/:noteId")
  @HttpCode(204)
  @RequirePermission("orders", "edit")
  async removeNote(@Param("id") id: string, @Param("noteId") noteId: string, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const { number } = await findOrder(prisma, id);
    const { count } = await prisma.orderNote.deleteMany({ where: { id: noteId, orderId: id } });
    if (!count) throw new NotFoundException({ code: "NOTE_NOT_FOUND", message: "This note was already deleted." });
    await audit({ action: "ORDER_NOTE_DELETED", actorId: me.user.id, ...clientInfo(req.headers), targetId: id, metadata: { number } });
  }

  /** Emails to the customer about this order, newest first. */
  @Get(":id/emails")
  @RequirePermission("orders", "view")
  async emails(@Param("id") id: string) {
    await findOrder(prisma, id);
    return emailsOfOrder(id);
  }

  /** Send one of the emails that staff send themselves. */
  @Post(":id/emails")
  @RequirePermission("orders", "edit")
  async sendEmail(@Param("id") id: string, @Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const { template } = parse(z.object({ template: z.string("Choose an email") }), body);
    const store = await getStoreSettings();
    const { number } = await findOrder(prisma, id);
    const email = emailSummary(await prisma.$transaction(async (tx) => sendManualEmail(tx, template, await findOrder(tx, id), store)));
    kickQueue();
    await audit({ action: "ORDER_EMAIL_SENT", actorId: me.user.id, ...clientInfo(req.headers), targetId: id, metadata: { number, email: email.name } });
    return email;
  }

  /** Send the same email again, exactly as it was. */
  @Post(":id/emails/:emailId/resend")
  @RequirePermission("orders", "edit")
  async resendEmail(@Param("id") id: string, @Param("emailId") emailId: string, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const { number } = await findOrder(prisma, id);
    const email = await prisma.$transaction((tx) => resendEmail(tx, id, emailId));
    kickQueue();
    await audit({ action: "ORDER_EMAIL_RESENT", actorId: me.user.id, ...clientInfo(req.headers), targetId: id, metadata: { number } });
    return emailSummary(email);
  }

  private async step(
    id: string,
    me: StaffContext,
    req: Request,
    action: AuditAction,
    run: (tx: Prisma.TransactionClient, order: FullOrder) => Promise<void>,
    details: (order: ReturnType<typeof toDetail>) => Prisma.InputJsonObject = () => ({}),
  ) {
    const store = await getStoreSettings();
    await prisma.$transaction(async (tx) => {
      const before = await findOrder(tx, id);
      await run(tx, before);
      const after = await findOrder(tx, id);
      await updateCommission(tx, after, digitsOf(after.currency));
      // Someone who picked up their order doesn't need an email saying so.
      const email = action === "ORDER_DELIVERED" && !before.shippingAddress ? undefined : EMAILS[action];
      if (email) await queueOrderEmails(tx, email, after, store);
    });
    kickQueue();
    const order = toDetail(await findOrder(prisma, id));
    await audit({ action, actorId: me.user.id, ...clientInfo(req.headers), targetId: id, metadata: { number: order.number, ...details(order) } });
    return order;
  }
}
