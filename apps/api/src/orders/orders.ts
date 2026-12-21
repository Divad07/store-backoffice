/** Order rules: what a valid order is, how stock follows it, and which step may come after which. */
import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { moneyText } from "../catalog/products.js";
import { lockProducts, moveStock } from "../catalog/stock.js";
import { addressFields, contactFields, optionalText } from "../customers/customers.js";
import { commissionOf, percentOf, requireAffiliate } from "../marketing/commission.js";
import { eraseEmails } from "../marketing/emails.js";
import { prisma } from "../prisma/prisma.js";

const MAX_ITEMS = 100;

/** Decimal places of a currency. Orders keep their own currency, even if the store's changes later. */
export const digitsOf = (currency: string) => new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;

// ---------- Validation ----------

const money = (digits: number, label: string) =>
  z
    .string(`Enter ${label}`)
    .trim()
    .regex(
      new RegExp(digits ? `^\\d{1,9}(\\.\\d{1,${digits}})?$` : "^\\d{1,9}$"),
      `Enter ${label} as a plain number${digits ? ` with up to ${digits} decimals` : ""}`,
    )
    .transform((v) => new Prisma.Decimal(v));
const moneyOrZero = (digits: number, label: string) => z.preprocess((v) => (v === "" || v == null ? "0" : v), money(digits, label));

export const CHANNELS = ["ONLINE_STORE", "INSTAGRAM", "PHONE", "IN_PERSON"] as const;
/** Lower or upper case, as the screens send the lower-case names the API answers with. */
export const channelSchema = z.preprocess((v) => (typeof v === "string" ? v.toUpperCase() : v), z.enum(CHANNELS, "Choose where the order came from"));

export const MAX_ORDER_TAGS = 20;
export const tagsSchema = z
  .array(z.string("Enter a tag").trim().min(1, "Enter a tag").max(40, "Use 40 characters or fewer for a tag"))
  .max(MAX_ORDER_TAGS, `An order can have up to ${MAX_ORDER_TAGS} tags`)
  .transform((tags) => tags.filter((t, i) => tags.findIndex((other) => other.toLowerCase() === t.toLowerCase()) === i));

export function orderSchema(digits: number) {
  return z
    .object({
      customerId: z.string().nullish(),
      channel: channelSchema.default("ONLINE_STORE"),
      ...contactFields,
      /** Null = picked up, nothing to send. */
      shippingAddress: z.object(addressFields).nullable(),
      items: z
        .array(
          z.object({
            variantId: z.string(),
            quantity: z.number("Enter a quantity").int("Quantities must be whole numbers").min(1, "Quantities start at 1").max(10_000, "Quantities can be up to 10,000"),
            /** The price on the screen, so nobody quotes one total and saves another. */
            unitPrice: z.string().regex(/^\d{1,11}(\.\d{1,3})?$/, "The price isn't a number").transform((v) => new Prisma.Decimal(v)),
          }),
        )
        .min(1, "Add at least one product")
        .max(MAX_ITEMS, `An order can have up to ${MAX_ITEMS} lines`)
        .refine((items) => new Set(items.map((i) => i.variantId)).size === items.length, "A product is listed twice"),
      shippingCost: moneyOrZero(digits, "the shipping cost"),
      /** On top of what an affiliate's code gives. */
      discount: moneyOrZero(digits, "the discount"),
      /** With the discount on the screen, so nobody quotes one total and saves another. */
      affiliate: z.object({ code: z.string().trim().toUpperCase().min(1).max(40), discountRate: z.string().regex(/^\d{1,3}(\.\d{1,2})?$/, "The discount isn't a number") }).nullish(),
    })
    .refine((o) => o.email || o.phone, { message: "Enter an email address or a phone number", path: ["email"] });
}
export type OrderInput = z.output<ReturnType<typeof orderSchema>>;

/** Every action says which version of the order the person was looking at. */
const version = { updatedAt: z.iso.datetime() };
export const versionSchema = z.object(version);
export const paidSchema = z.object({ ...version, method: optionalText(60, "the payment method") });
export const shippedSchema = z.object({ ...version, carrier: optionalText(60, "the carrier"), trackingNumber: optionalText(100, "the tracking number") });
export const returnedSchema = z.object({ ...version, restock: z.boolean() });
export const refundSchema = (digits: number) => z.object({ ...version, amount: money(digits, "the amount"), reason: optionalText(500, "the reason") });

// ---------- Reading ----------

const orderInclude = {
  items: { orderBy: [{ sortOrder: "asc" }, { id: "asc" }], include: { variant: { select: { productId: true } } } },
  refunds: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], include: { createdBy: { select: { name: true } } } },
  notes: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], include: { author: { select: { name: true } } } },
  affiliateSale: { include: { affiliate: { select: { id: true, code: true } } } },
} satisfies Prisma.OrderInclude;
export type FullOrder = Prisma.OrderGetPayload<{ include: typeof orderInclude }>;

export async function findOrder(tx: Prisma.TransactionClient, id: string): Promise<FullOrder> {
  const order = await tx.order.findUnique({ where: { id }, include: orderInclude });
  if (!order) throw new NotFoundException({ code: "ORDER_NOT_FOUND", message: "This order doesn't exist." });
  return order;
}

export const toNote = (n: FullOrder["notes"][number]) => ({ id: n.id, text: n.text, author: n.author?.name ?? null, createdAt: n.createdAt });
const lower = <T extends string>(value: T) => value.toLowerCase() as Lowercase<T>;

export const summarySelect = {
  id: true, number: true, customerName: true, email: true, phone: true, currency: true, total: true, payment: true, fulfilment: true, createdAt: true, updatedAt: true,
  shippingAddress: true, channel: true, tags: true, archivedAt: true,
  items: { select: { quantity: true } },
} satisfies Prisma.OrderSelect;

export const toSummary = ({ items, shippingAddress, ...o }: Prisma.OrderGetPayload<{ select: typeof summarySelect }>) => ({
  ...o,
  total: moneyText(o.total, digitsOf(o.currency)),
  payment: lower(o.payment),
  fulfilment: lower(o.fulfilment),
  channel: lower(o.channel),
  /** Units in the order, not lines. */
  itemCount: items.reduce((n, i) => n + i.quantity, 0),
  /** Collected in person, so there is nothing to ship. */
  pickup: shippingAddress === null,
});

export function toDetail(o: FullOrder) {
  const text = (value: Prisma.Decimal) => moneyText(value, digitsOf(o.currency));
  return {
    id: o.id,
    number: o.number,
    customerId: o.customerId,
    customerName: o.customerName,
    email: o.email,
    phone: o.phone,
    shippingAddress: o.shippingAddress,
    currency: o.currency,
    subtotal: text(o.subtotal),
    shippingCost: text(o.shippingCost),
    discount: text(o.discount),
    total: text(o.total),
    refundedTotal: text(o.refundedTotal),
    /** What can still be given back. */
    refundable: text(o.payment === "PENDING" ? new Prisma.Decimal(0) : o.total.minus(o.refundedTotal)),
    payment: lower(o.payment),
    paymentMethod: o.paymentMethod,
    paidAt: o.paidAt,
    fulfilment: lower(o.fulfilment),
    carrier: o.carrier,
    trackingNumber: o.trackingNumber,
    shippedAt: o.shippedAt,
    deliveredAt: o.deliveredAt,
    returnedAt: o.returnedAt,
    cancelledAt: o.cancelledAt,
    channel: lower(o.channel),
    tags: o.tags,
    archivedAt: o.archivedAt,
    itemCount: o.items.reduce((n, i) => n + i.quantity, 0),
    pickup: o.shippingAddress === null,
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
    /** Whose code was used. `code` is null once that affiliate was deleted. */
    affiliate: o.affiliateSale && o.affiliateSale.affiliate,
    items: o.items.map((i) => ({
      id: i.id,
      productId: i.variant?.productId ?? null,
      title: i.title,
      sku: i.sku,
      optionValues: i.optionValues,
      unitPrice: text(i.unitPrice),
      quantity: i.quantity,
      lineTotal: text(i.unitPrice.times(i.quantity)),
    })),
    refunds: o.refunds.map((r) => ({ id: r.id, amount: text(r.amount), reason: r.reason, by: r.createdBy?.name ?? null, createdAt: r.createdAt })),
    notes: o.notes.map(toNote),
  };
}

/** Every order tag in use, with how many orders carry it. */
export function usedOrderTags(tx: Prisma.TransactionClient = prisma) {
  return tx.$queryRaw<{ tag: string; count: number }[]>`
    SELECT tag, COUNT(*)::int AS count FROM "order", unnest(tags) AS tag GROUP BY tag ORDER BY lower(tag), tag`;
}

// ---------- Placing an order ----------

const conflict = (code: string, message: string) => new ConflictException({ code, message });

/** Place an order: prices come from the catalog and the stock is taken, all or nothing. */
export async function createOrder(tx: Prisma.TransactionClient, input: OrderInput, currency: string, updatedById: string): Promise<string> {
  const ids = input.items.map((i) => i.variantId);
  const found = await tx.productVariant.findMany({ where: { id: { in: ids } }, select: { productId: true } });
  await lockProducts(tx, found.map((v) => v.productId));
  // Read again now that nobody else can change them.
  const rows = await tx.productVariant.findMany({ where: { id: { in: ids } }, include: { product: { select: { title: true, status: true } } } });
  const variants = new Map(rows.map((v) => [v.id, v]));

  let subtotal = new Prisma.Decimal(0);
  const items: Prisma.OrderItemUncheckedCreateWithoutOrderInput[] = [];
  for (const [sortOrder, { variantId, quantity, unitPrice }] of input.items.entries()) {
    const v = variants.get(variantId);
    if (!v || v.product.status !== "LIVE") {
      throw conflict("PRODUCT_UNAVAILABLE", `${v?.product.title ?? "A product you chose"} isn't for sale any more. Remove it and try again.`);
    }
    const name = [v.product.title, v.optionValues.join(" / ")].filter(Boolean).join(", ");
    if (!v.price.equals(unitPrice)) {
      throw conflict("PRICE_CHANGED", `The price of ${name} is now ${moneyText(v.price, digitsOf(currency))}. Remove it and add it again to use the new price.`);
    }
    if (v.stock < quantity) throw conflict("OUT_OF_STOCK", v.stock ? `Only ${v.stock} of ${name} left in stock.` : `${name} is out of stock.`);
    subtotal = subtotal.plus(v.price.times(quantity));
    items.push({ variantId, title: v.product.title, sku: v.sku, optionValues: v.optionValues, unitPrice: v.price, quantity, sortOrder });
  }
  const digits = digitsOf(currency);
  const affiliate = input.affiliate ? await requireAffiliate(tx, input.affiliate) : null;
  const discount = affiliate ? input.discount.plus(percentOf(subtotal, affiliate.discountRate, digits)) : input.discount;
  const total = subtotal.plus(input.shippingCost).minus(discount);
  if (total.isNegative()) throw new BadRequestException({ code: "DISCOUNT_TOO_HIGH", message: "The discount is more than the order costs." });
  if (subtotal.plus(input.shippingCost).greaterThan(99_999_999_999)) {
    throw new BadRequestException({ code: "TOTAL_TOO_HIGH", message: "This order is too large. Split it into several orders." });
  }

  // A known email address links the order to its customer even if nobody picked them.
  const customer = input.customerId
    ? await tx.customer.findUnique({ where: { id: input.customerId }, select: { id: true } })
    : input.email
      ? await tx.customer.findUnique({ where: { email: input.email }, select: { id: true } })
      : null;
  if (input.customerId && !customer) throw conflict("CUSTOMER_NOT_FOUND", "This customer was deleted. Choose another one or type the details.");

  const order = await tx.order.create({
    data: {
      customerId: customer?.id ?? null,
      channel: input.channel,
      customerName: input.name,
      email: input.email,
      phone: input.phone,
      shippingAddress: input.shippingAddress ?? Prisma.DbNull,
      currency,
      subtotal,
      shippingCost: input.shippingCost,
      discount,
      total,
      updatedById,
      items: { create: items },
      ...(affiliate ? { affiliateSale: { create: commissionOf(affiliate, subtotal.minus(discount), digits) } } : {}),
    },
    select: { id: true },
  });
  for (const i of input.items) await moveStock(tx, i.variantId, -i.quantity, { reason: "ORDER_PLACED", orderId: order.id, createdById: updatedById });
  return order.id;
}

/** The customer was deleted at the very moment the order was placed: the database refuses the link. */
export function rethrowCustomer(err: unknown): never {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2003") {
    throw conflict("CUSTOMER_NOT_FOUND", "This customer was just deleted. Choose another one or type the details.");
  }
  throw err;
}

// ---------- Steps after that ----------

/** Save one step of an order. Refused if someone else changed the order since `updatedAt`. */
async function change(tx: Prisma.TransactionClient, order: FullOrder, updatedAt: string, data: Prisma.OrderUncheckedUpdateManyInput) {
  const { count } = await tx.order.updateMany({ where: { id: order.id, updatedAt: new Date(updatedAt) }, data });
  if (!count) throw conflict("ORDER_CHANGED", `Someone else just changed order #${order.number}. Reload to see where it is now.`);
}

/** Put everything in the order back on the shelf. Variants deleted since are skipped. */
async function restock(tx: Prisma.TransactionClient, order: FullOrder, reason: "ORDER_CANCELLED" | "ORDER_RETURNED", createdById: string) {
  await lockProducts(tx, order.items.flatMap((i) => (i.variant ? [i.variant.productId] : [])));
  // Read again now that nobody can delete them.
  const left = await tx.productVariant.findMany({ where: { id: { in: order.items.flatMap((i) => i.variantId ?? []) } }, select: { id: true } });
  for (const i of order.items) {
    if (left.some((v) => v.id === i.variantId)) await moveStock(tx, i.variantId!, i.quantity, { reason, orderId: order.id, createdById });
  }
}

type Step<T> = (tx: Prisma.TransactionClient, order: FullOrder, input: T, staffId: string) => Promise<void>;
const refuse = (message: string) => conflict("NOT_POSSIBLE", message);

export const markPaid: Step<z.output<typeof paidSchema>> = async (tx, order, { updatedAt, method }, updatedById) => {
  if (order.payment !== "PENDING") throw refuse("This order is already paid.");
  if (order.fulfilment === "CANCELLED" || order.fulfilment === "RETURNED") throw refuse(`This order is ${order.fulfilment.toLowerCase()}, so it can't be paid.`);
  await change(tx, order, updatedAt, { payment: "PAID", paymentMethod: method, paidAt: new Date(), updatedById });
};

/** Records money given back. Goods are separate: see markReturned and cancel. */
export const refund: Step<z.output<ReturnType<typeof refundSchema>>> = async (tx, order, { updatedAt, amount, reason }, updatedById) => {
  if (order.payment === "PENDING") throw refuse("This order isn't paid, so there is nothing to refund.");
  const left = order.total.minus(order.refundedTotal);
  if (amount.isZero()) throw refuse("Enter an amount above 0.");
  if (amount.greaterThan(left)) throw refuse(`You can refund up to ${moneyText(left, digitsOf(order.currency))}.`);
  await change(tx, order, updatedAt, {
    refundedTotal: order.refundedTotal.plus(amount),
    payment: amount.equals(left) ? "REFUNDED" : "PARTIALLY_REFUNDED",
    updatedById,
  });
  await tx.orderRefund.create({ data: { orderId: order.id, amount, reason, createdById: updatedById } });
};

/** Payment isn't checked: cash on delivery ships first. */
export const markShipped: Step<z.output<typeof shippedSchema>> = async (tx, order, { updatedAt, carrier, trackingNumber }, updatedById) => {
  if (order.fulfilment !== "UNFULFILLED" || !order.shippingAddress) throw refuse("Only an order with an address that hasn't left yet can be shipped.");
  await change(tx, order, updatedAt, { fulfilment: "SHIPPED", carrier, trackingNumber, shippedAt: new Date(), updatedById });
};

/** An order without an address is picked up, so it goes straight to delivered. */
export const markDelivered: Step<z.output<typeof versionSchema>> = async (tx, order, { updatedAt }, updatedById) => {
  if (order.fulfilment !== "SHIPPED" && !(order.fulfilment === "UNFULFILLED" && !order.shippingAddress)) throw refuse("Only a shipped order can be delivered.");
  await change(tx, order, updatedAt, { fulfilment: "DELIVERED", deliveredAt: new Date(), updatedById });
};

export const markReturned: Step<z.output<typeof returnedSchema>> = async (tx, order, input, updatedById) => {
  if (order.fulfilment !== "SHIPPED" && order.fulfilment !== "DELIVERED") throw refuse("Only an order that was shipped or delivered can come back.");
  await change(tx, order, input.updatedAt, { fulfilment: "RETURNED", returnedAt: new Date(), updatedById });
  if (input.restock) await restock(tx, order, "ORDER_RETURNED", updatedById);
};

export const cancel: Step<z.output<typeof versionSchema>> = async (tx, order, { updatedAt }, updatedById) => {
  if (order.fulfilment !== "UNFULFILLED") throw refuse("Only an order that hasn't left yet can be cancelled.");
  if (order.payment !== "PENDING" && order.refundedTotal.lessThan(order.total)) throw refuse("This order is paid. Refund it first, then cancel it.");
  await change(tx, order, updatedAt, { fulfilment: "CANCELLED", cancelledAt: new Date(), updatedById });
  await restock(tx, order, "ORDER_CANCELLED", updatedById);
};

// ---------- One person's orders ----------

type Person = { id: string; name: string; email: string | null };

/** Linked orders, and unlinked ones placed with the same email address. */
export const ordersOf = (c: Person): Prisma.OrderWhereInput => ({
  OR: [{ customerId: c.id }, ...(c.email ? [{ customerId: null, email: c.email }] : [])],
});

/** For a GDPR access request. Who handled the order is staff data, so it is left out. */
export async function ordersForExport(customer: Person) {
  const orders = await prisma.order.findMany({ where: ordersOf(customer), include: orderInclude, orderBy: { number: "asc" } });
  return orders.map(toDetail).map(({ id: _id, customerId: _customer, updatedAt: _updated, refundable: _refundable, affiliate: _affiliate, items, refunds, notes, ...o }) => ({
    ...o,
    items: items.map(({ title, sku, optionValues, unitPrice, quantity }) => ({ title, sku, optionValues, unitPrice, quantity })),
    refunds: refunds.map(({ amount, reason, createdAt }) => ({ amount, reason, createdAt })),
    notes: notes.map(({ text, createdAt }) => ({ text, createdAt })),
  }));
}

/** GDPR erasure: amounts and products stay for the accounts; who bought, and everything typed about them, goes. */
export async function erasePersonalDetails(tx: Prisma.TransactionClient, customer: Person) {
  const where = ordersOf(customer);
  const open = await tx.order.findFirst({ where: { ...where, fulfilment: { in: ["UNFULFILLED", "SHIPPED"] } }, select: { number: true }, orderBy: { number: "asc" } });
  if (open) throw conflict("CUSTOMER_HAS_OPEN_ORDERS", `Order #${open.number} of ${customer.name} is still open. Deliver or cancel it first, then delete the customer.`);
  const ids = (await tx.order.findMany({ where, select: { id: true } })).map((o) => o.id);
  if (!ids.length) return;
  await tx.orderNote.deleteMany({ where: { orderId: { in: ids } } });
  await eraseEmails(tx, ids);
  await tx.orderRefund.updateMany({ where: { orderId: { in: ids } }, data: { reason: null } });
  await tx.order.updateMany({
    where: { id: { in: ids } },
    data: { customerId: null, customerName: "Deleted customer", email: null, phone: null, shippingAddress: Prisma.DbNull, trackingNumber: null },
  });
}
