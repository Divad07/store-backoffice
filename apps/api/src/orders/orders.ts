/** Order rules: what a valid order is, how stock follows it, and which step may come after which. */
import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { moneyText } from "../catalog/products.js";
import { lockProducts, moveStock } from "../catalog/stock.js";
import { addressFields, contactFields, optionalText } from "../customers/customers.js";
import { commissionOf, percentOf, requireAffiliate } from "../marketing/commission.js";
import { discountOf, requireDiscount } from "../marketing/discounts.js";
import { eraseEmails } from "../marketing/emails.js";
import { prisma } from "../prisma/prisma.js";
import type { StoreSettings } from "../store/store-settings.js";

const MAX_ITEMS = 100;

/** Decimal places of a currency. Orders keep their own currency, even if the store's changes later. */
export const digitsOf = (currency: string) => new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;

// ---------- Validation ----------

export const money = (digits: number, label: string) =>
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
const quantity = z.number("Enter a quantity").int("Quantities must be whole numbers").min(1, "Quantities start at 1").max(10_000, "Quantities can be up to 10,000");
/** The price on the screen, so nobody quotes one total and saves another. */
const seenPrice = z.string().regex(/^\d{1,11}(\.\d{1,3})?$/, "The price isn't a number").transform((v) => new Prisma.Decimal(v));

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
      /** Left out = the store's default channel (Settings → Checkout). */
      channel: channelSchema.optional(),
      ...contactFields,
      /** Null = picked up, nothing to send. */
      shippingAddress: z.object(addressFields).nullable(),
      /** Null = same as the shipping address. */
      billingAddress: z.object(addressFields).nullish(),
      shippingMethod: optionalText(80, "the shipping method"),
      items: z
        .array(
          z.object({
            variantId: z.string(),
            quantity,
            unitPrice: seenPrice,
          }),
        )
        .min(1, "Add at least one product")
        .max(MAX_ITEMS, `An order can have up to ${MAX_ITEMS} lines`)
        .refine((items) => new Set(items.map((i) => i.variantId)).size === items.length, "A product is listed twice"),
      shippingCost: moneyOrZero(digits, "the shipping cost"),
      /** On top of what an affiliate's code and a discount code give. */
      discount: moneyOrZero(digits, "the discount"),
      /** With the discount on the screen, so nobody quotes one total and saves another. */
      affiliate: z.object({ code: z.string().trim().toUpperCase().min(1).max(40), discountRate: z.string().regex(/^\d{1,3}(\.\d{1,2})?$/, "The discount isn't a number") }).nullish(),
      /** Also as it was on the screen. */
      discountCode: z.object({ code: z.string().trim().toUpperCase().min(1).max(40), type: z.enum(["PERCENT", "AMOUNT"]), value: z.string().regex(/^\d{1,11}(\.\d{1,3})?$/, "The discount isn't a number") }).nullish(),
    })
    .refine((o) => o.email || o.phone, { message: "Enter an email address or a phone number", path: ["email"] });
}
export type OrderInput = z.output<ReturnType<typeof orderSchema>>;

/** Settings → Checkout: the store can ask for an email address or a phone number on every order, besides one of the two. */
export function requireContact(o: { email?: string | null; phone?: string | null }, store: Pick<StoreSettings, "requireEmail" | "requirePhone">) {
  const issues = [
    ...(store.requireEmail && !o.email ? [{ path: ["email"], message: "Enter an email address. The store asks for one on every order." }] : []),
    ...(store.requirePhone && !o.phone ? [{ path: ["phone"], message: "Enter a phone number. The store asks for one on every order." }] : []),
  ];
  if (issues.length) throw new BadRequestException({ code: "VALIDATION_ERROR", message: issues.map((i) => `${i.path[0]}: ${i.message}`).join("; "), issues });
}

/** Every action says which version of the order the person was looking at. */
const version = { updatedAt: z.iso.datetime() };
export const versionSchema = z.object(version);
export const paidSchema = z.object({ ...version, method: optionalText(60, "the payment method") });
export const shippedSchema = z.object({ ...version, carrier: optionalText(60, "the carrier"), trackingNumber: optionalText(100, "the tracking number") });
export const returnedSchema = z.object({ ...version, restock: z.boolean() });
export const orderNoteSchema = z.object({ ...version, note: optionalText(5000, "the note") });
export const contactSchema = z
  .object({
    ...version,
    ...contactFields,
    /** Left out = the address stays as it is. */
    shippingAddress: z.object(addressFields).optional(),
    /** Null = same as the shipping address. Left out = it stays as it is. */
    billingAddress: z.object(addressFields).nullable().optional(),
  })
  .refine((o) => o.email || o.phone, { message: "Enter an email address or a phone number", path: ["email"] });
export const holdSchema = z.object({ ...version, reason: optionalText(200, "the reason") });
export const editSchema = (digits: number) =>
  z.object({
    ...version,
    shippingMethod: optionalText(80, "the shipping method"),
    /** Everything that changes the total. Left out = it stays as it is. */
    contents: z
      .object({
        items: z
          .array(z.union([
            /** A line already in the order. It keeps the price it was sold at. */
            z.object({ id: z.string(), quantity }),
            z.object({ variantId: z.string(), quantity, unitPrice: seenPrice }),
          ], "Check the products"))
          .min(1, "Keep at least one product, or cancel the order instead")
          .max(MAX_ITEMS, `An order can have up to ${MAX_ITEMS} lines`),
        shippingCost: moneyOrZero(digits, "the shipping cost"),
        /** All of it, with what an affiliate's code and a discount code gave. */
        discount: moneyOrZero(digits, "the discount"),
      })
      .optional(),
  });
export const refundSchema = (digits: number) => z.object({ ...version, amount: money(digits, "the amount"), reason: optionalText(500, "the reason") });

// ---------- Reading ----------

const orderInclude = {
  items: { orderBy: [{ sortOrder: "asc" }, { id: "asc" }], include: { variant: { select: { productId: true, product: { select: { images: { select: { id: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], take: 1 } } } } } } },
  refunds: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], include: { createdBy: { select: { name: true } } } },
  notes: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], include: { author: { select: { name: true } } } },
  affiliateSale: { include: { affiliate: { select: { id: true, code: true } } } },
  discountUse: { select: { code: true, amount: true } },
  returns: { orderBy: { number: "asc" }, select: { id: true, number: true, status: true } },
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
  shippingAddress: true, channel: true, tags: true, archivedAt: true, heldAt: true,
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
    /** Null = same as the shipping address. */
    billingAddress: o.billingAddress,
    shippingMethod: o.shippingMethod,
    currency: o.currency,
    subtotal: text(o.subtotal),
    shippingCost: text(o.shippingCost),
    discount: text(o.discount),
    total: text(o.total),
    /** Already in the total. Null = the store had no tax set. */
    tax: o.taxName && o.taxRate && o.taxAmount ? { name: o.taxName, rate: o.taxRate.toString(), amount: text(o.taxAmount) } : null,
    refundedTotal: text(o.refundedTotal),
    /** What can still be given back. */
    refundable: text(o.payment === "PENDING" ? new Prisma.Decimal(0) : o.total.minus(o.refundedTotal)),
    payment: lower(o.payment),
    paymentMethod: o.paymentMethod,
    paidAt: o.paidAt,
    fulfilment: lower(o.fulfilment),
    heldAt: o.heldAt,
    holdReason: o.holdReason,
    carrier: o.carrier,
    trackingNumber: o.trackingNumber,
    shippedAt: o.shippedAt,
    deliveredAt: o.deliveredAt,
    returnedAt: o.returnedAt,
    cancelledAt: o.cancelledAt,
    channel: lower(o.channel),
    tags: o.tags,
    note: o.note,
    archivedAt: o.archivedAt,
    itemCount: o.items.reduce((n, i) => n + i.quantity, 0),
    pickup: o.shippingAddress === null,
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
    /** Whose code was used. `code` is null once that affiliate was deleted. */
    affiliate: o.affiliateSale && o.affiliateSale.affiliate,
    /** The discount code used, and how much of `discount` came from it. */
    discountCode: o.discountUse && { code: o.discountUse.code, amount: text(o.discountUse.amount) },
    items: o.items.map((i) => ({
      id: i.id,
      productId: i.variant?.productId ?? null,
      /** The product's main image as it is now. */
      imageId: i.variant?.product.images[0]?.id ?? null,
      title: i.title,
      sku: i.sku,
      optionValues: i.optionValues,
      unitPrice: text(i.unitPrice),
      quantity: i.quantity,
      lineTotal: text(i.unitPrice.times(i.quantity)),
    })),
    refunds: o.refunds.map((r) => ({ id: r.id, amount: text(r.amount), reason: r.reason, by: r.createdBy?.name ?? null, createdAt: r.createdAt })),
    notes: o.notes.map(toNote),
    /** Its returns (RMA), oldest first. */
    returns: o.returns.map((r) => ({ id: r.id, number: r.number, status: lower(r.status) })),
  };
}

/** Every order tag in use, with how many orders carry it. */
export function usedOrderTags(tx: Prisma.TransactionClient = prisma) {
  return tx.$queryRaw<{ tag: string; count: number }[]>`
    SELECT tag, COUNT(*)::int AS count FROM "order", unnest(tags) AS tag GROUP BY tag ORDER BY lower(tag), tag`;
}

// ---------- Placing an order ----------

/** The tax inside an amount that already includes it. */
const taxIn = (total: Prisma.Decimal, rate: Prisma.Decimal, digits: number) => total.times(rate).dividedBy(rate.plus(100)).toDecimalPlaces(digits, Prisma.Decimal.ROUND_HALF_UP);

/** What the order costs. Refused when it is below 0 or too large to keep. */
function totalOf(subtotal: Prisma.Decimal, shippingCost: Prisma.Decimal, discount: Prisma.Decimal) {
  const total = subtotal.plus(shippingCost).minus(discount);
  if (total.isNegative()) throw new BadRequestException({ code: "DISCOUNT_TOO_HIGH", message: "The discount is more than the order costs." });
  if (subtotal.plus(shippingCost).greaterThan(99_999_999_999)) {
    throw new BadRequestException({ code: "TOTAL_TOO_HIGH", message: "This order is too large. Split it into several orders." });
  }
  return total;
}

const conflict = (code: string, message: string) => new ConflictException({ code, message });

/** Place an order: prices come from the catalog and the stock is taken, all or nothing. */
export async function createOrder(tx: Prisma.TransactionClient, input: OrderInput, { currency, taxName, taxRate, defaultChannel }: Pick<StoreSettings, "currency" | "taxName" | "taxRate" | "defaultChannel">, updatedById: string): Promise<string> {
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
  const affiliateOff = affiliate ? percentOf(subtotal, affiliate.discountRate, digits) : new Prisma.Decimal(0);
  const code = input.discountCode ? await requireDiscount(tx, input.discountCode, currency) : null;
  const codeOff = code ? discountOf(code, subtotal, subtotal.minus(affiliateOff), digits) : new Prisma.Decimal(0);
  const discount = input.discount.plus(affiliateOff).plus(codeOff);
  const total = totalOf(subtotal, input.shippingCost, discount);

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
      channel: input.channel ?? defaultChannel,
      customerName: input.name,
      email: input.email,
      phone: input.phone,
      shippingAddress: input.shippingAddress ?? Prisma.DbNull,
      billingAddress: input.billingAddress ?? Prisma.DbNull,
      shippingMethod: input.shippingAddress ? input.shippingMethod : null,
      currency,
      subtotal,
      shippingCost: input.shippingCost,
      discount,
      total,
      ...(taxName && taxRate ? { taxName, taxRate, taxAmount: taxIn(total, new Prisma.Decimal(taxRate), digits) } : {}),
      updatedById,
      items: { create: items },
      ...(affiliate ? { affiliateSale: { create: commissionOf(affiliate, subtotal.minus(discount), digits) } } : {}),
      ...(code ? { discountUse: { create: { discountId: code.id, code: code.code, amount: codeOff } } } : {}),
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
const ON_HOLD = "This order is on hold. Release the hold first.";

export const hold: Step<z.output<typeof holdSchema>> = async (tx, order, { updatedAt, reason }, updatedById) => {
  if (order.fulfilment !== "UNFULFILLED") throw refuse("Only an order that hasn't left yet can be put on hold.");
  if (order.heldAt) throw refuse("This order is already on hold.");
  await change(tx, order, updatedAt, { heldAt: new Date(), holdReason: reason, updatedById });
};

export const release: Step<z.output<typeof versionSchema>> = async (tx, order, { updatedAt }, updatedById) => {
  if (!order.heldAt) throw refuse("This order isn't on hold.");
  await change(tx, order, updatedAt, { heldAt: null, holdReason: null, updatedById });
};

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
  if (order.heldAt) throw refuse(ON_HOLD);
  await change(tx, order, updatedAt, { fulfilment: "SHIPPED", carrier, trackingNumber, shippedAt: new Date(), updatedById });
};

/** An order without an address is picked up, so it goes straight to delivered. */
export const markDelivered: Step<z.output<typeof versionSchema>> = async (tx, order, { updatedAt }, updatedById) => {
  if (order.fulfilment !== "SHIPPED" && !(order.fulfilment === "UNFULFILLED" && !order.shippingAddress)) throw refuse("Only a shipped order can be delivered.");
  if (order.heldAt) throw refuse(ON_HOLD);
  await change(tx, order, updatedAt, { fulfilment: "DELIVERED", deliveredAt: new Date(), updatedById });
};

export const markReturned: Step<z.output<typeof returnedSchema>> = async (tx, order, input, updatedById) => {
  if (order.fulfilment !== "SHIPPED" && order.fulfilment !== "DELIVERED") throw refuse("Only an order that was shipped or delivered can come back.");
  // Products that came back with a return are already in stock again.
  const inReturn = order.returns.find((r) => r.status !== "REJECTED" && r.status !== "CANCELLED");
  if (inReturn) throw refuse(`This order has return RMA-${inReturn.number}. Handle what comes back there, so nothing goes back in stock twice.`);
  await change(tx, order, input.updatedAt, { fulfilment: "RETURNED", returnedAt: new Date(), updatedById });
  if (input.restock) await restock(tx, order, "ORDER_RETURNED", updatedById);
};

export const cancel: Step<z.output<typeof versionSchema>> = async (tx, order, { updatedAt }, updatedById) => {
  if (order.fulfilment !== "UNFULFILLED") throw refuse("Only an order that hasn't left yet can be cancelled.");
  if (order.payment !== "PENDING" && order.refundedTotal.lessThan(order.total)) throw refuse("This order is paid. Refund it first, then cancel it.");
  await change(tx, order, updatedAt, { fulfilment: "CANCELLED", cancelledAt: new Date(), heldAt: null, holdReason: null, updatedById });
  await restock(tx, order, "ORDER_CANCELLED", updatedById);
};

// ---------- Details that can change along the way ----------

export const setNote: Step<z.output<typeof orderNoteSchema>> = (tx, order, { updatedAt, note }, updatedById) => change(tx, order, updatedAt, { note, updatedById });

/** Only this order's own copy: the customer's record stays as it is. The address is fixed once the order has left. */
export const setContact: Step<z.output<typeof contactSchema>> = async (tx, order, { updatedAt, name, email, phone, shippingAddress, billingAddress }, updatedById) => {
  if (shippingAddress && !order.shippingAddress) throw refuse("The customer picks this order up, so it has no address.");
  if (shippingAddress && order.fulfilment !== "UNFULFILLED") throw refuse("The address can only change before the order is shipped.");
  await change(tx, order, updatedAt, { customerName: name, email, phone, ...(shippingAddress ? { shippingAddress } : {}), ...(billingAddress === undefined ? {} : { billingAddress: billingAddress ?? Prisma.DbNull }), updatedById });
};

/**
 * Change what is in the order, before it leaves. The total only changes while nothing is paid, so what was paid
 * always matches the order. Stock follows the difference.
 */
export const editOrder: Step<z.output<ReturnType<typeof editSchema>>> = async (tx, order, { updatedAt, shippingMethod, contents }, updatedById) => {
  if (order.fulfilment !== "UNFULFILLED") throw refuse("Only an order that hasn't left yet can be edited.");
  const method = order.shippingAddress ? shippingMethod : null;
  if (!contents) return change(tx, order, updatedAt, { shippingMethod: method, updatedById });
  if (order.payment !== "PENDING") throw refuse("This order is paid, so its products and amounts can't change.");

  const before = new Map(order.items.map((i) => [i.id, i]));
  const kept = contents.items.flatMap((i) => ("id" in i ? [i] : []));
  const added = contents.items.flatMap((i) => ("id" in i ? [] : [i]));
  if (kept.some((i) => !before.has(i.id))) throw conflict("ORDER_CHANGED", `Someone else just changed order #${order.number}. Reload to see where it is now.`);
  const variantIds = [...kept.map((i) => before.get(i.id)!.variantId ?? `line:${i.id}`), ...added.map((i) => i.variantId)];
  if (new Set(kept.map((i) => i.id)).size !== kept.length || new Set(variantIds).size !== variantIds.length) {
    throw new BadRequestException({ code: "VALIDATION_ERROR", message: "A product is listed twice" });
  }

  // The order first, then its products: the same way round as cancelling, so the two can't block each other.
  await tx.$queryRaw`SELECT id FROM "order" WHERE id = ${order.id} FOR UPDATE`;
  const ids = [...new Set([...order.items.flatMap((i) => i.variantId ?? []), ...added.map((i) => i.variantId)])];
  const found = await tx.productVariant.findMany({ where: { id: { in: ids } }, select: { productId: true } });
  await lockProducts(tx, found.map((v) => v.productId));
  // Read again now that nobody else can change them.
  const variants = new Map((await tx.productVariant.findMany({ where: { id: { in: ids } }, include: { product: { select: { title: true, status: true } } } })).map((v) => [v.id, v]));

  const digits = digitsOf(order.currency);
  const takeable = (variantId: string | null, extra: number, name: string) => {
    const stock = (variantId && variants.get(variantId)?.stock) || 0;
    if (extra > stock) throw conflict("OUT_OF_STOCK", stock > 0 ? `Only ${stock} more of ${name} in stock.` : `There is no more of ${name} in stock.`);
  };
  const moves: { variantId: string; change: number }[] = [];
  let subtotal = new Prisma.Decimal(0);
  const updates: { id: string; quantity: number; sortOrder: number }[] = [];
  const creates: Prisma.OrderItemCreateManyInput[] = [];
  for (const [sortOrder, line] of contents.items.entries()) {
    if ("id" in line) {
      const old = before.get(line.id)!;
      const extra = line.quantity - old.quantity;
      if (extra > 0) takeable(old.variantId, extra, old.title);
      if (extra && old.variantId && variants.has(old.variantId)) moves.push({ variantId: old.variantId, change: -extra });
      subtotal = subtotal.plus(old.unitPrice.times(line.quantity));
      updates.push({ id: old.id, quantity: line.quantity, sortOrder });
      continue;
    }
    const v = variants.get(line.variantId);
    if (!v || v.product.status !== "LIVE") throw conflict("PRODUCT_UNAVAILABLE", `${v?.product.title ?? "A product you chose"} isn't for sale any more. Remove it and try again.`);
    if (!v.price.equals(line.unitPrice)) throw conflict("PRICE_CHANGED", `The price of ${v.product.title} is now ${moneyText(v.price, digits)}. Remove it and add it again to use the new price.`);
    takeable(v.id, line.quantity, v.product.title);
    moves.push({ variantId: v.id, change: -line.quantity });
    subtotal = subtotal.plus(v.price.times(line.quantity));
    creates.push({ orderId: order.id, variantId: v.id, title: v.product.title, sku: v.sku, optionValues: v.optionValues, unitPrice: v.price, quantity: line.quantity, sortOrder });
  }
  const removed = order.items.filter((i) => !kept.some((k) => k.id === i.id));
  for (const i of removed) if (i.variantId && variants.has(i.variantId)) moves.push({ variantId: i.variantId, change: i.quantity });

  const { shippingCost, discount } = contents;
  const total = totalOf(subtotal, shippingCost, discount);
  await change(tx, order, updatedAt, {
    shippingMethod: method, subtotal, shippingCost, discount, total, updatedById,
    // At the rate the order was placed with.
    ...(order.taxRate ? { taxAmount: taxIn(total, order.taxRate, digits) } : {}),
  });
  await tx.orderItem.deleteMany({ where: { id: { in: removed.map((i) => i.id) } } });
  for (const { id, ...data } of updates) await tx.orderItem.update({ where: { id }, data });
  if (creates.length) await tx.orderItem.createMany({ data: creates });
  for (const m of moves) await moveStock(tx, m.variantId, m.change, { reason: "ORDER_CHANGED", orderId: order.id, createdById: updatedById });
  // The commission itself follows in updateCommission, which runs after every step.
  if (order.affiliateSale) await tx.affiliateSale.update({ where: { orderId: order.id }, data: { base: Prisma.Decimal.max(0, subtotal.minus(discount)) } });
  // The code can't have given more than what is left of the discount.
  if (order.discountUse?.amount.greaterThan(discount)) await tx.orderDiscount.update({ where: { orderId: order.id }, data: { amount: discount } });
};

// ---------- One person's orders ----------

type Person = { id: string; name: string; email: string | null };

/** Linked orders, and unlinked ones placed with the same email address. */
export const ordersOf = (c: Person): Prisma.OrderWhereInput => ({
  OR: [{ customerId: c.id }, ...(c.email ? [{ customerId: null, email: c.email }] : [])],
});

/** Every order with the customer it belongs to by the same rule, as SQL. */
const OWNED = Prisma.sql`
  SELECT COALESCE(o."customerId", c.id) AS owner, o.*
  FROM "order" o LEFT JOIN customer c ON o."customerId" IS NULL AND c.email = o.email`;

export interface Spending { orders: number; spent: Prisma.Decimal }

/**
 * How many orders each customer placed and what they paid after refunds, as on the customer's page:
 * amounts in an earlier store currency can't be added up with these. In the order of `ids`, or with
 * `rank` the page of them that comes first by either figure.
 */
export async function spendingOf(
  ids: string[],
  currency: string,
  rank?: { by: "orders" | "spent"; dir: "asc" | "desc"; skip: number; take: number },
): Promise<Map<string, Spending>> {
  if (!ids.length) return new Map();
  const order = rank
    ? Prisma.sql`ORDER BY ${Prisma.raw(rank.by)} ${Prisma.raw(rank.dir)}, wanted.place LIMIT ${rank.take} OFFSET ${rank.skip}`
    : Prisma.sql`ORDER BY wanted.place`;
  const rows = await prisma.$queryRaw<({ id: string } & Spending)[]>`
    WITH owned AS (${OWNED})
    SELECT wanted.id, COUNT(owned.id)::int AS orders,
           COALESCE(SUM(owned.total - owned."refundedTotal") FILTER (WHERE owned.currency = ${currency} AND owned.payment <> 'PENDING'), 0) AS spent
    FROM unnest(${ids}::text[]) WITH ORDINALITY AS wanted(id, place)
    LEFT JOIN owned ON owned.owner = wanted.id
    GROUP BY wanted.id, wanted.place ${order}`;
  return new Map(rows.map(({ id, orders, spent }) => [id, { orders, spent }]));
}

/** Customers who ever ordered, and how many of them did so more than once. Cancelled orders don't count. */
export async function returningCustomers(): Promise<{ customers: number; returning: number }> {
  const [row] = await prisma.$queryRaw<{ customers: number; returning: number }[]>`
    WITH owned AS (${OWNED}), buyers AS (
      SELECT owner, COUNT(*) AS orders FROM owned WHERE owner IS NOT NULL AND fulfilment <> 'CANCELLED' GROUP BY owner
    )
    SELECT COUNT(*)::int AS customers, COUNT(*) FILTER (WHERE orders > 1)::int AS returning FROM buyers`;
  return row ?? { customers: 0, returning: 0 };
}

export type RfmGroup = "prospect" | "new" | "active" | "loyal" | "champion" | "at_risk" | "dormant";
const DAY = 86_400_000;

/**
 * Where a customer stands by recency, frequency and money. Cancelled orders don't count.
 * `spent` is what they paid after refunds in the store currency.
 * - prospect: never ordered
 * - dormant: last order over a year ago
 * - at_risk: last order over 180 days ago
 * - champion: 5 orders or more, and spent at least the average of paying customers
 * - loyal: 3 orders or more
 * - active: 2 orders, or one that is over 60 days old
 * - new: one order in the last 60 days
 */
export async function rfmGroup(customer: Person, spent: Prisma.Decimal, currency: string): Promise<RfmGroup> {
  const { _count: orders, _max } = await prisma.order.aggregate({ where: { AND: [ordersOf(customer), { fulfilment: { not: "CANCELLED" } }] }, _count: true, _max: { createdAt: true } });
  if (!_max.createdAt) return "prospect";
  const days = (Date.now() - _max.createdAt.getTime()) / DAY;
  if (days > 365) return "dormant";
  if (days > 180) return "at_risk";
  if (orders >= 5) {
    const [row] = await prisma.$queryRaw<{ average: Prisma.Decimal | null }[]>`
      WITH owned AS (${OWNED})
      SELECT SUM(total - "refundedTotal") / NULLIF(COUNT(DISTINCT owner), 0) AS average
      FROM owned WHERE owner IS NOT NULL AND currency = ${currency} AND payment <> 'PENDING'`;
    if (row?.average && spent.gte(row.average)) return "champion";
  }
  if (orders >= 3) return "loyal";
  return orders === 2 || days > 60 ? "active" : "new";
}

/** The products of one order with their main image as it is now. */
export async function picturesOf(orderId: string) {
  const items = await prisma.orderItem.findMany({ where: { orderId }, orderBy: orderInclude.items.orderBy, include: orderInclude.items.include });
  return items.map((i) => ({ id: i.id, title: i.title, imageId: i.variant?.product.images[0]?.id ?? null }));
}

/** For a GDPR access request. Who handled the order is staff data, so it is left out. */
export async function ordersForExport(customer: Person) {
  const orders = await prisma.order.findMany({ where: ordersOf(customer), include: orderInclude, orderBy: { number: "asc" } });
  return orders.map(toDetail).map(({ id: _id, customerId: _customer, updatedAt: _updated, refundable: _refundable, affiliate: _affiliate, returns: _returns, items, refunds, notes, ...o }) => ({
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
  const openReturn = await tx.returnRequest.findFirst({ where: { order: where, status: { in: ["REQUESTED", "APPROVED", "RECEIVED"] } }, select: { number: true }, orderBy: { number: "asc" } });
  if (openReturn) throw conflict("CUSTOMER_HAS_OPEN_RETURNS", `Return RMA-${openReturn.number} of ${customer.name} is still open. Close or cancel it first, then delete the customer.`);
  const ids = (await tx.order.findMany({ where, select: { id: true } })).map((o) => o.id);
  if (!ids.length) return;
  await tx.orderNote.deleteMany({ where: { orderId: { in: ids } } });
  // Returns stay with their order for the accounts, without anything typed about the person.
  await tx.returnNote.deleteMany({ where: { returnReq: { orderId: { in: ids } } } });
  await tx.returnRequest.updateMany({ where: { orderId: { in: ids } }, data: { customerNote: null, decisionNote: null, trackingNumber: null, resolutionNote: null, ticketId: null } });
  await eraseEmails(tx, ids);
  await tx.orderRefund.updateMany({ where: { orderId: { in: ids } }, data: { reason: null } });
  await tx.order.updateMany({
    where: { id: { in: ids } },
    data: { customerId: null, customerName: "Deleted customer", email: null, phone: null, shippingAddress: Prisma.DbNull, billingAddress: Prisma.DbNull, trackingNumber: null, note: null },
  });
}
