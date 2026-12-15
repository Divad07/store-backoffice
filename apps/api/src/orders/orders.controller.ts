import { Body, Controller, Delete, Get, HttpCode, NotFoundException, Param, Post, Query, Req } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import type { Request } from "express";
import { z } from "zod";
import { audit, clientInfo, type AuditAction } from "../audit/audit.js";
import { CurrentStaff, RequirePermission, type StaffContext } from "../auth/auth.guard.js";
import { moneyText } from "../catalog/products.js";
import { parse } from "../common/zod.js";
import { findCustomer, noteSchema, phoneSearch } from "../customers/customers.js";
import { prisma } from "../prisma/prisma.js";
import { getStoreSettings } from "../store/store-settings.js";
import {
  cancel, createOrder, digitsOf, findOrder, markDelivered, markPaid, markReturned, markShipped, orderSchema, ordersOf, paidSchema, refund, refundSchema,
  rethrowCustomer, returnedSchema, shippedSchema, summarySelect, toDetail, toNote, toSummary, versionSchema, type FullOrder,
} from "./orders.js";

const listSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  q: z.string().trim().max(200).optional(),
  payment: z.enum(["PENDING", "PAID", "PARTIALLY_REFUNDED", "REFUNDED"]).optional(),
  fulfilment: z.enum(["UNFULFILLED", "SHIPPED", "DELIVERED", "RETURNED", "CANCELLED"]).optional(),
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

/** "1001" or "#1001". A longer number doesn't fit the column, so it can only be a phone number. */
function orderNumber(q: string): number | null {
  return /^#?\d{1,9}$/.test(q) ? Number(q.replace("#", "")) : null;
}

@Controller("orders")
export class OrdersController {
  /** Newest first unless `sort` says otherwise. Filters are the lower-case names the API also answers with. */
  @Get()
  @RequirePermission("orders", "view")
  async list(@Query() query: Record<string, unknown>) {
    const upper = (v: unknown) => (typeof v === "string" ? v.toUpperCase() : v);
    const { page, pageSize, q, payment, fulfilment, sort, dir } = parse(listSchema, { ...query, payment: upper(query.payment), fulfilment: upper(query.fulfilment) });
    const number = q ? orderNumber(q) : null;
    const phone = q ? phoneSearch(q) : null;
    const where: Prisma.OrderWhereInput = {
      ...(payment ? { payment } : {}),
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
    const [total, rows] = await Promise.all([
      prisma.order.count({ where }),
      prisma.order.findMany({ where, orderBy: ORDER[sort](dir), skip: (page - 1) * pageSize, take: pageSize, select: summarySelect }),
    ]);
    return { items: rows.map(toSummary), total, page, pages: Math.max(1, Math.ceil(total / pageSize)) };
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

  /** Order history and lifetime value, for the customer page. */
  @Get("by-customer/:customerId")
  @RequirePermission("orders", "view")
  async byCustomer(@Param("customerId") customerId: string) {
    const where = ordersOf(await findCustomer(prisma, customerId));
    const { currency } = await getStoreSettings();
    const [count, latest, spent] = await Promise.all([
      prisma.order.count({ where }),
      prisma.order.findMany({ where, orderBy: { number: "desc" }, take: 10, select: summarySelect }),
      // Amounts in an earlier store currency can't be added up with these.
      prisma.order.aggregate({ where: { AND: [where, { currency, payment: { not: "PENDING" } }] }, _sum: { total: true, refundedTotal: true } }),
    ]);
    const { total, refundedTotal } = spent._sum;
    const digits = digitsOf(currency);
    return { count, latest: latest.map(toSummary), currency, lifetimeValue: total ? moneyText(total.minus(refundedTotal ?? 0), digits) : (0).toFixed(digits) };
  }

  @Get(":id")
  @RequirePermission("orders", "view")
  async get(@Param("id") id: string) {
    return toDetail(await findOrder(prisma, id));
  }

  @Post()
  @RequirePermission("orders", "edit")
  async create(@Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const { currency } = await getStoreSettings();
    const input = parse(orderSchema(digitsOf(currency)), body);
    const id = await prisma.$transaction((tx) => createOrder(tx, input, currency, me.user.id)).catch(rethrowCustomer);
    const order = toDetail(await findOrder(prisma, id));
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

  /** Notes are saved on their own, so adding one never clashes with someone working on the order. */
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

  private async step(
    id: string,
    me: StaffContext,
    req: Request,
    action: AuditAction,
    run: (tx: Prisma.TransactionClient, order: FullOrder) => Promise<void>,
    details: (order: ReturnType<typeof toDetail>) => Prisma.InputJsonObject = () => ({}),
  ) {
    await prisma.$transaction(async (tx) => run(tx, await findOrder(tx, id)));
    const order = toDetail(await findOrder(prisma, id));
    await audit({ action, actorId: me.user.id, ...clientInfo(req.headers), targetId: id, metadata: { number: order.number, ...details(order) } });
    return order;
  }
}
