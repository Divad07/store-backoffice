/**
 * Returns (RMA): a customer sending back some or all of an order, from the request to the refund, exchange or store credit.
 *
 * requested → approved → received → closed. Rejected and cancelled end it early. Products go back in stock when they
 * arrive, as staff say; a refund is recorded on the order when the return is closed with one. Once every unit of an
 * order has come back, the order itself is returned.
 */
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { Prisma, type ReturnStatus } from "@prisma/client";
import { z } from "zod";
import { moneyText } from "../catalog/products.js";
import { lockProducts, moveStock } from "../catalog/stock.js";
import { can } from "../common/rbac.js";
import { optionalText, toNote } from "../customers/customers.js";
import { updateCommission } from "../marketing/commission.js";
import { kickQueue } from "../marketing/emails.js";
import { queueOrderEmails, sampleValues } from "../marketing/order-emails.js";
import { escapeHtml, type ReturnStep, type Values } from "../marketing/templates.js";
import { digitsOf, findOrder, money, refund, type FullOrder } from "../orders/orders.js";
import { prisma } from "../prisma/prisma.js";
import { getStoreSettings, type StoreContext } from "../store/store-settings.js";

/** What people call it: RMA-1001. */
export const returnName = (number: number) => `RMA-${number}`;
/** "RMA-1001", "rma1001", "#1001" or "1001". A longer number doesn't fit the column. */
export const returnNumber = (q: string) => (/^(rma-?|#)?\d{1,9}$/i.test(q) ? Number(q.replace(/\D/g, "")) : null);

export const REASONS = ["DAMAGED", "DEFECTIVE", "WRONG_ITEM", "WRONG_SIZE", "NOT_AS_DESCRIBED", "CHANGED_MIND", "OTHER"] as const;
export const RESOLUTIONS = ["REFUND", "EXCHANGE", "STORE_CREDIT", "NONE"] as const;
export const STATUSES = ["REQUESTED", "APPROVED", "RECEIVED", "CLOSED", "REJECTED", "CANCELLED"] as const satisfies readonly ReturnStatus[];
/** Still being handled. */
export const OPEN: ReturnStatus[] = ["REQUESTED", "APPROVED", "RECEIVED"];
/** Ended without anything coming back: its products can be in another return. */
const VOID: ReturnStatus[] = ["REJECTED", "CANCELLED"];
/** How the customer sees what was done, in the email. "Nothing more to do" says nothing. */
const RESOLUTION_TEXT: Record<(typeof RESOLUTIONS)[number], string> = { REFUND: "Refund", EXCHANGE: "Exchange", STORE_CREDIT: "Store credit", NONE: "" };

const MAX_ITEMS = 100;
/** Lower or upper case, as the screens send the lower-case names the API answers with. */
const upper = (v: unknown) => (typeof v === "string" ? v.toUpperCase() : v);
const reason = z.preprocess(upper, z.enum(REASONS, "Choose why it comes back"));
const units = (label: string) => z.number(`Enter ${label}`).int(`Enter ${label} as a whole number`).min(0, `${label} can't be below 0`).max(10_000, `${label} can be up to 10,000`);
const version = { updatedAt: z.iso.datetime() };

// ---------- Validation ----------

export const newReturnSchema = z.object({
  orderId: z.string("Choose an order").min(1, "Choose an order"),
  ticketId: z.string().nullish().transform((v) => v || null),
  customerNote: optionalText(5000, "what the customer said"),
  items: z
    .array(z.object({ orderItemId: z.string(), quantity: units("the quantity").min(1, "Quantities start at 1"), reason }), "Choose the products that come back")
    .min(1, "Choose at least one product that comes back")
    .max(MAX_ITEMS, `A return can have up to ${MAX_ITEMS} lines`)
    .refine((items) => new Set(items.map((i) => i.orderItemId)).size === items.length, "A product is listed twice"),
});
export const detailsSchema = z.object({
  ...version,
  customerNote: optionalText(5000, "what the customer said"),
  carrier: optionalText(60, "the carrier"),
  trackingNumber: optionalText(100, "the tracking number"),
});
export const approveSchema = z.object({
  ...version,
  /** In the email: how to send it back. */
  note: optionalText(2000, "the message to the customer"),
  carrier: optionalText(60, "the carrier"),
  trackingNumber: optionalText(100, "the tracking number"),
});
export const rejectSchema = z.object({ ...version, note: optionalText(2000, "the message to the customer") });
export const receiveSchema = z.object({
  ...version,
  /** Every line of the return: how many arrived, and how many of those can be sold again. */
  items: z
    .array(z.object({ id: z.string(), received: units("how many arrived"), restocked: units("how many go back in stock") }))
    .min(1)
    .max(MAX_ITEMS)
    .refine((items) => items.every((i) => i.restocked <= i.received), "Only what arrived can go back in stock"),
});
export const closeSchema = (digits: number) =>
  z
    .object({
      ...version,
      resolution: z.preprocess(upper, z.enum(RESOLUTIONS, "Choose what was done")),
      /** Recorded on the order. Only with a refund. */
      refundAmount: money(digits, "the refund").nullish(),
      /** In the email, e.g. "Exchange order #1042". */
      note: optionalText(500, "the details"),
    })
    .refine((c) => c.resolution !== "REFUND" || c.refundAmount, { message: "Enter the amount to refund", path: ["refundAmount"] })
    .refine((c) => c.resolution === "REFUND" || !c.refundAmount, { message: "Only a refund has an amount", path: ["refundAmount"] });
export const versionSchema = z.object(version);

// ---------- Reading ----------

const include = {
  order: {
    select: {
      id: true, number: true, customerId: true, customerName: true, email: true, phone: true, currency: true, fulfilment: true, payment: true, total: true, refundedTotal: true,
      deliveredAt: true, shippedAt: true,
    },
  },
  ticket: { select: { id: true, number: true, subject: true } },
  createdBy: { select: { name: true } },
  refund: { select: { amount: true, createdAt: true } },
  items: {
    orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
    include: {
      orderItem: {
        select: {
          id: true, title: true, sku: true, optionValues: true, unitPrice: true, quantity: true, variantId: true,
          variant: { select: { productId: true, product: { select: { images: { select: { id: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], take: 1 } } } } },
        },
      },
    },
  },
  notes: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], include: { author: { select: { name: true } } } },
} satisfies Prisma.ReturnRequestInclude;
export type FullReturn = Prisma.ReturnRequestGetPayload<{ include: typeof include }>;

export async function findReturn(tx: Prisma.TransactionClient, id: string): Promise<FullReturn> {
  const found = await tx.returnRequest.findUnique({ where: { id }, include });
  if (!found) throw new NotFoundException({ code: "RETURN_NOT_FOUND", message: "This return doesn't exist any more." });
  return found;
}

const lower = <T extends string>(value: T) => value.toLowerCase() as Lowercase<T>;
/** What can still be given back on the order. */
const refundableOf = (o: { payment: string; total: Prisma.Decimal; refundedTotal: Prisma.Decimal }) => (o.payment === "PENDING" ? new Prisma.Decimal(0) : o.total.minus(o.refundedTotal));
/** Units that come back: what arrived once it is known, what was asked for until then. */
const unitsOf = (i: { quantity: number; received: number | null }) => i.received ?? i.quantity;

/** What the products that come back cost, but no more than can still be refunded: where the refund starts. */
function suggestedRefund(r: FullReturn) {
  const worth = r.items.reduce((sum, i) => sum.plus(i.orderItem.unitPrice.times(unitsOf(i))), new Prisma.Decimal(0));
  return Prisma.Decimal.min(worth, refundableOf(r.order));
}

export function toDetail(r: FullReturn) {
  const digits = digitsOf(r.order.currency);
  const text = (value: Prisma.Decimal) => moneyText(value, digits);
  return {
    id: r.id,
    number: r.number,
    status: lower(r.status),
    order: {
      id: r.order.id,
      number: r.order.number,
      currency: r.order.currency,
      payment: lower(r.order.payment),
      fulfilment: lower(r.order.fulfilment),
      /** What can still be refunded on it. */
      refundable: text(refundableOf(r.order)),
    },
    /** The buyer as the order has them. `id` is null when they aren't in Customers. */
    customer: { id: r.order.customerId, name: r.order.customerName, email: r.order.email, phone: r.order.phone },
    ticket: r.ticket,
    createdBy: r.createdBy?.name ?? null,
    customerNote: r.customerNote,
    decisionNote: r.decisionNote,
    carrier: r.carrier,
    trackingNumber: r.trackingNumber,
    resolution: r.resolution && lower(r.resolution),
    resolutionNote: r.resolutionNote,
    refund: r.refund && { amount: text(r.refund.amount), createdAt: r.refund.createdAt },
    items: r.items.map((i) => ({
      id: i.id,
      orderItemId: i.orderItemId,
      productId: i.orderItem.variant?.productId ?? null,
      imageId: i.orderItem.variant?.product.images[0]?.id ?? null,
      title: i.orderItem.title,
      sku: i.orderItem.sku,
      optionValues: i.orderItem.optionValues,
      unitPrice: text(i.orderItem.unitPrice),
      /** How many were in the order. */
      ordered: i.orderItem.quantity,
      quantity: i.quantity,
      reason: lower(i.reason),
      /** Null until it arrives. */
      received: i.received,
      restocked: i.restocked,
    })),
    /** What the products cost, but no more than can still be refunded. */
    suggestedRefund: text(suggestedRefund(r)),
    notes: r.notes.map(toNote),
    approvedAt: r.approvedAt,
    rejectedAt: r.rejectedAt,
    receivedAt: r.receivedAt,
    closedAt: r.closedAt,
    cancelledAt: r.cancelledAt,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

export const summarySelect = {
  id: true, number: true, status: true, resolution: true, createdAt: true, updatedAt: true,
  order: { select: { id: true, number: true, customerName: true } },
  items: { select: { quantity: true, received: true, reason: true }, orderBy: [{ sortOrder: "asc" }, { id: "asc" }] },
} satisfies Prisma.ReturnRequestSelect;
export const toSummary = ({ items, ...r }: Prisma.ReturnRequestGetPayload<{ select: typeof summarySelect }>) => ({
  ...r,
  status: lower(r.status),
  resolution: r.resolution && lower(r.resolution),
  /** Units, not lines. */
  itemCount: items.reduce((n, i) => n + unitsOf(i), 0),
  /** Each reason once, in the order of the lines. */
  reasons: [...new Set(items.map((i) => lower(i.reason)))],
});

// ---------- What can come back ----------

/** Units of each line of the order already in a return that wasn't rejected or cancelled, leaving one return out. */
async function inReturns(tx: Prisma.TransactionClient, orderId: string, except?: string): Promise<Map<string, number>> {
  const rows = await tx.returnItem.findMany({
    where: { returnReq: { orderId, status: { notIn: VOID }, ...(except ? { id: { not: except } } : {}) } },
    select: { orderItemId: true, quantity: true, received: true },
  });
  const taken = new Map<string, number>();
  for (const r of rows) taken.set(r.orderItemId, (taken.get(r.orderItemId) ?? 0) + unitsOf(r));
  return taken;
}

/** Why nothing of this order can come back, or null when it can. */
function closedFor(order: Pick<FullOrder, "number" | "fulfilment">): string | null {
  if (order.fulfilment === "UNFULFILLED") return `Order #${order.number} hasn't left yet. Edit or cancel it instead.`;
  if (order.fulfilment === "CANCELLED") return `Order #${order.number} was cancelled, so nothing can come back.`;
  if (order.fulfilment === "RETURNED") return `Order #${order.number} was already returned in full.`;
  return null;
}

/** The order's products and how many of each can still come back, for the screen that starts a return. */
export async function returnable(orderId: string) {
  const order = await findOrder(prisma, orderId);
  const taken = await inReturns(prisma, orderId);
  const digits = digitsOf(order.currency);
  return {
    order: { id: order.id, number: order.number, customerId: order.customerId, customerName: order.customerName, email: order.email, currency: order.currency, fulfilment: lower(order.fulfilment), createdAt: order.createdAt },
    /** Why nothing can come back. Null when something can. */
    closed: closedFor(order),
    items: order.items.map((i) => ({
      id: i.id,
      title: i.title,
      sku: i.sku,
      optionValues: i.optionValues,
      imageId: i.variant?.product.images[0]?.id ?? null,
      unitPrice: moneyText(i.unitPrice, digits),
      quantity: i.quantity,
      returnable: Math.max(0, i.quantity - (taken.get(i.id) ?? 0)),
    })),
  };
}

// ---------- Starting one ----------

const conflict = (code: string, message: string) => new ConflictException({ code, message });
const refuse = (message: string) => conflict("NOT_POSSIBLE", message);
/** The order first, then its products: the same way round as everything else that changes stock. */
const lockOrder = (tx: Prisma.TransactionClient, orderId: string) => tx.$queryRaw`SELECT id FROM "order" WHERE id = ${orderId} FOR UPDATE`;

export async function createReturn(input: z.output<typeof newReturnSchema>, by: { id: string; role: string }): Promise<FullReturn> {
  if (!(await can(by.role, "orders", "view"))) throw new ForbiddenException({ code: "FORBIDDEN", message: "A return is about an order, and your role can't see orders." });
  const id = await prisma.$transaction(async (tx) => {
    // One at a time per order, so two returns can't take the same products.
    await lockOrder(tx, input.orderId);
    const order = await findOrder(tx, input.orderId);
    const closed = closedFor(order);
    if (closed) throw refuse(closed);

    if (input.ticketId) {
      const ticket = await tx.ticket.findUnique({ where: { id: input.ticketId }, select: { number: true, customerId: true, orderId: true } });
      if (!ticket) throw new NotFoundException({ code: "TICKET_NOT_FOUND", message: "This ticket doesn't exist any more." });
      if (ticket.orderId !== order.id && ticket.customerId !== order.customerId) {
        throw conflict("TICKET_NOT_THEIRS", `Ticket T-${ticket.number} is about someone else. Choose another one, or leave it out.`);
      }
    }

    const taken = await inReturns(tx, order.id);
    const lines = new Map(order.items.map((i) => [i.id, i]));
    const items = input.items.map(({ orderItemId, quantity, reason }) => {
      const line = lines.get(orderItemId);
      if (!line) throw new BadRequestException({ code: "NOT_IN_ORDER", message: `That product isn't in order #${order.number}. Reload the page and choose again.` });
      const left = line.quantity - (taken.get(line.id) ?? 0);
      if (quantity > left) throw conflict("NOT_RETURNABLE", left > 0 ? `Only ${left} of ${line.title} can still come back.` : `All of ${line.title} is already in a return.`);
      return { orderItemId, quantity, reason, sortOrder: line.sortOrder };
    });

    const created = await tx.returnRequest.create({
      data: { orderId: order.id, ticketId: input.ticketId, customerNote: input.customerNote, createdById: by.id, items: { create: items } },
      select: { id: true },
    });
    return created.id;
  });
  return findReturn(prisma, id);
}

// ---------- Steps after that ----------

/** Save one step. Refused if someone else changed the return since `updatedAt`. */
async function change(tx: Prisma.TransactionClient, r: FullReturn, updatedAt: string, data: Prisma.ReturnRequestUncheckedUpdateManyInput) {
  const { count } = await tx.returnRequest.updateMany({ where: { id: r.id, updatedAt: new Date(updatedAt) }, data });
  if (!count) throw conflict("RETURN_CHANGED", `Someone else just changed return ${returnName(r.number)}. Reload to see where it is now.`);
}

const isOpen = (r: FullReturn) => OPEN.includes(r.status);
const STATUS_TEXT: Record<ReturnStatus, string> = { REQUESTED: "requested", APPROVED: "approved", RECEIVED: "received", CLOSED: "closed", REJECTED: "rejected", CANCELLED: "cancelled" };
const already = (r: FullReturn) => refuse(`Return ${returnName(r.number)} is ${STATUS_TEXT[r.status]}. Reload to see where it is now.`);

type Step<T> = (tx: Prisma.TransactionClient, r: FullReturn, input: T, staffId: string) => Promise<{ email?: ReturnStep; refundAmount?: Prisma.Decimal } | void>;

/** What the customer said, and how it comes back. Fixed once the return is settled. */
export const editDetails: Step<z.output<typeof detailsSchema>> = async (tx, r, { updatedAt, ...data }) => {
  if (!isOpen(r)) throw already(r);
  await change(tx, r, updatedAt, data);
};

export const approve: Step<z.output<typeof approveSchema>> = async (tx, r, { updatedAt, note, carrier, trackingNumber }) => {
  if (r.status !== "REQUESTED") throw already(r);
  await change(tx, r, updatedAt, { status: "APPROVED", approvedAt: new Date(), decisionNote: note, carrier, trackingNumber });
  return { email: "return_approved" };
};

export const reject: Step<z.output<typeof rejectSchema>> = async (tx, r, { updatedAt, note }) => {
  if (r.status !== "REQUESTED" && r.status !== "APPROVED") throw already(r);
  await change(tx, r, updatedAt, { status: "REJECTED", rejectedAt: new Date(), decisionNote: note });
  return { email: "return_rejected" };
};

export const cancel: Step<z.output<typeof versionSchema>> = async (tx, r, { updatedAt }) => {
  if (r.status !== "REQUESTED" && r.status !== "APPROVED") throw already(r);
  await change(tx, r, updatedAt, { status: "CANCELLED", cancelledAt: new Date() });
};

/**
 * The parcel arrived. What can be sold again goes back in stock; once every unit of the order has come back,
 * the order is returned too. A return that was never approved can still arrive: customers send things anyway.
 */
export const receive: Step<z.output<typeof receiveSchema>> = async (tx, r, { updatedAt, items }, staffId) => {
  if (r.status !== "REQUESTED" && r.status !== "APPROVED") throw already(r);
  const given = new Map(items.map((i) => [i.id, i]));
  if (given.size !== r.items.length || r.items.some((i) => !given.has(i.id))) throw conflict("RETURN_CHANGED", `Someone else just changed return ${returnName(r.number)}. Reload to see where it is now.`);
  for (const line of r.items) {
    if (given.get(line.id)!.received > line.quantity) throw new BadRequestException({ code: "VALIDATION_ERROR", message: `Only ${line.quantity} of ${line.orderItem.title} were to come back.` });
  }
  if (!items.some((i) => i.received > 0)) throw refuse("Nothing arrived? Cancel the return instead.");

  await lockOrder(tx, r.orderId);
  await change(tx, r, updatedAt, { status: "RECEIVED", receivedAt: new Date() });
  const back = r.items.filter((i) => given.get(i.id)!.restocked > 0);
  await lockProducts(tx, back.flatMap((i) => (i.orderItem.variant ? [i.orderItem.variant.productId] : [])));
  // Read again now that nobody can delete them.
  const left = new Set((await tx.productVariant.findMany({ where: { id: { in: back.flatMap((i) => i.orderItem.variantId ?? []) } }, select: { id: true } })).map((v) => v.id));
  for (const line of r.items) {
    const { received, restocked } = given.get(line.id)!;
    if (restocked && !(line.orderItem.variantId && left.has(line.orderItem.variantId))) {
      throw refuse(`${line.orderItem.title} was deleted from the catalog, so it can't go back in stock. Leave it out of the stock.`);
    }
    await tx.returnItem.update({ where: { id: line.id }, data: { received, restocked } });
    if (restocked) await moveStock(tx, line.orderItem.variantId!, restocked, { reason: "ORDER_RETURNED", note: returnName(r.number), orderId: r.orderId, createdById: staffId });
  }
  await settleOrder(tx, r.orderId, staffId);
  return { email: "return_received" };
};

/** Every unit came back, over one return or several: the order is returned. */
async function settleOrder(tx: Prisma.TransactionClient, orderId: string, staffId: string) {
  const order = await findOrder(tx, orderId);
  if (order.fulfilment !== "SHIPPED" && order.fulfilment !== "DELIVERED") return;
  const arrived = await tx.returnItem.aggregate({ where: { returnReq: { orderId, status: { in: ["RECEIVED", "CLOSED"] } } }, _sum: { received: true } });
  const sold = order.items.reduce((n, i) => n + i.quantity, 0);
  if ((arrived._sum.received ?? 0) < sold) return;
  await tx.order.update({ where: { id: orderId }, data: { fulfilment: "RETURNED", returnedAt: new Date(), heldAt: null, holdReason: null, updatedById: staffId } });
  await updateCommission(tx, await findOrder(tx, orderId), digitsOf(order.currency));
}

/**
 * Settle it: a refund recorded on the order, an exchange, store credit, or nothing more to do. It doesn't have to
 * arrive first: a customer may keep something broken and still get their money back.
 */
export const close: Step<z.output<ReturnType<typeof closeSchema>>> = async (tx, r, { updatedAt, resolution, refundAmount, note }, staffId) => {
  if (!isOpen(r)) throw already(r);
  await lockOrder(tx, r.orderId);
  await change(tx, r, updatedAt, { status: "CLOSED", closedAt: new Date(), resolution, resolutionNote: note });
  if (resolution !== "REFUND" || !refundAmount) return { email: "return_closed" };

  const order = await findOrder(tx, r.orderId);
  // The order's own rules: it must be paid, and the amount no more than what is left.
  await refund(tx, order, { updatedAt: order.updatedAt.toISOString(), amount: refundAmount, reason: `Return ${returnName(r.number)}` }, staffId);
  const recorded = await tx.orderRefund.findFirstOrThrow({ where: { orderId: r.orderId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { id: true } });
  await tx.returnRequest.update({ where: { id: r.id }, data: { refundId: recorded.id } });
  await updateCommission(tx, await findOrder(tx, r.orderId), digitsOf(order.currency));
  return { email: "return_closed", refundAmount };
};

/** Run a step and queue its email, all or nothing. Returns the return as it is now. */
export async function runStep<T>(id: string, input: T, step: Step<T>, staffId: string): Promise<FullReturn> {
  const store = await getStoreSettings();
  const emailed = await prisma.$transaction(async (tx) => {
    const before = await findReturn(tx, id);
    const result = await step(tx, before, input, staffId);
    if (!result?.email) return false;
    const after = await findReturn(tx, id);
    const order = await findOrder(tx, after.orderId);
    await queueOrderEmails(tx, result.email, order, store, returnValues(after, store.locale, result.refundAmount));
    return true;
  });
  if (emailed) kickQueue();
  return findReturn(prisma, id);
}

// ---------- Emails ----------

interface EmailParts {
  number: number;
  currency: string;
  decisionNote: string | null;
  carrier: string | null;
  trackingNumber: string | null;
  resolution: FullReturn["resolution"];
  resolutionNote: string | null;
  items: { title: string; optionValues: string[]; units: number }[];
}

/** The values a return adds to the order's. `refundAmount` is the refund this step recorded, if any. */
function emailValues(r: EmailParts, locale: string, refundAmount?: Prisma.Decimal): Values {
  const format = new Intl.NumberFormat(locale, { style: "currency", currency: r.currency });
  const cell = "padding:10px 0;border-bottom:1px solid #e7ebef;";
  const rows = r.items.map((i) => {
    const name = [i.title, i.optionValues.join(" / ")].filter(Boolean).join(", ");
    return `<tr><td style="${cell}">${escapeHtml(name)}</td><td align="right" style="${cell}white-space:nowrap;">× ${i.units}</td></tr>`;
  });
  return {
    return_number: returnName(r.number),
    return_items: `<table width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;font-size:15px;">${rows.join("")}</table>`,
    return_note: r.decisionNote ?? "",
    return_carrier: r.carrier ?? "",
    return_tracking: r.trackingNumber ?? "",
    resolution: r.resolution ? RESOLUTION_TEXT[r.resolution] : "",
    resolution_note: r.resolutionNote ?? "",
    // Only what this return refunded: the order's own refund_amount is its latest refund, which may be another one.
    refund_amount: refundAmount ? format.format(refundAmount.toNumber()) : "",
  };
}

const returnValues = (r: FullReturn, locale: string, refundAmount?: Prisma.Decimal) =>
  emailValues(
    { ...r, currency: r.order.currency, items: r.items.filter((i) => unitsOf(i) > 0).map((i) => ({ title: i.orderItem.title, optionValues: i.orderItem.optionValues, units: unitsOf(i) })) },
    locale,
    refundAmount,
  );

/** A made-up return of the made-up order, for previews and test emails. */
export const sampleReturnValues = (store: StoreContext): Values => ({
  ...sampleValues(store),
  ...emailValues(
    {
      number: 1001, currency: store.currency, decisionNote: "Please use the prepaid USPS label attached to this email.", carrier: "USPS", trackingNumber: "9400 1000 0000 0000 0000 00",
      resolution: "REFUND", resolutionNote: null, items: [{ title: "Canvas tote", optionValues: ["Natural"], units: 1 }],
    },
    store.locale,
    new Prisma.Decimal(25),
  ),
});

// ---------- One person's returns ----------

/** For a GDPR access request. Who on the staff did what is left out. */
export async function returnsForExport(orders: Prisma.OrderWhereInput) {
  const rows = await prisma.returnRequest.findMany({ where: { order: orders }, include, orderBy: { number: "asc" } });
  return rows.map(toDetail).map((r) => ({
    number: returnName(r.number),
    order: r.order.number,
    status: r.status,
    customerNote: r.customerNote,
    decisionNote: r.decisionNote,
    carrier: r.carrier,
    trackingNumber: r.trackingNumber,
    resolution: r.resolution,
    resolutionNote: r.resolutionNote,
    refund: r.refund,
    items: r.items.map(({ title, sku, optionValues, quantity, reason, received }) => ({ title, sku, optionValues, quantity, reason, received })),
    notes: r.notes.map(({ text, createdAt }) => ({ text, createdAt })),
    createdAt: r.createdAt,
    closedAt: r.closedAt,
  }));
}
