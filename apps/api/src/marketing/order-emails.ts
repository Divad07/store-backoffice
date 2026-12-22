/** Turns an order into the values its emails use, and puts the email in the queue. */
import { ConflictException, NotFoundException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { toDetail, type FullOrder } from "../orders/orders.js";
import { dateFormat, moneyFormat, type StoreContext } from "../store/store-settings.js";
import { summaryFields } from "./emails.js";
import { escapeHtml, layoutHtml, MANUAL, publishedText, render, storeValues, textToHtml, withImages, type OrderStep, type ReturnStep, type Trigger, type Values } from "./templates.js";

type Details = Pick<
  ReturnType<typeof toDetail>,
  "number" | "customerName" | "currency" | "subtotal" | "shippingCost" | "discount" | "total" | "refundedTotal" | "payment" | "paymentMethod" | "carrier" | "trackingNumber" | "createdAt" | "shippingAddress"
> & {
  items: { title: string; optionValues: string[]; quantity: number; lineTotal: string }[];
  /** Newest first. */
  refunds: { amount: string }[];
};

const country = new Intl.DisplayNames(["en"], { type: "region", fallback: "code" });

/** How to pay, while there is something to pay: every method with instructions (Settings → Payments). Empty once paid. */
function paymentInstructions(o: Pick<Details, "payment">, store: StoreContext) {
  if (o.payment !== "pending") return "";
  return store.paymentMethods
    .filter((m) => m.instructions)
    .map((m) => `<p style="margin:0 0 12px;"><strong>${escapeHtml(m.name)}</strong><br>${textToHtml(m.instructions!)}</p>`)
    .join("");
}

export function orderValues(o: Details, store: StoreContext): Values {
  const money = moneyFormat(o.currency, store.locale);
  const a = o.shippingAddress as Record<string, string | null> | null;
  const address = a ? [a.recipient ?? o.customerName, a.line1, a.line2, [a.postalCode, a.city].filter(Boolean).join(" "), a.region, a.country && country.of(a.country)] : [];
  const cell = "padding:10px 0;border-bottom:1px solid #e7ebef;";
  const rows = o.items.map((i) => {
    const name = [i.title, i.optionValues.join(" / ")].filter(Boolean).join(", ");
    return `<tr><td style="${cell}">${escapeHtml(name)} × ${i.quantity}</td><td align="right" style="${cell}white-space:nowrap;">${escapeHtml(money(i.lineTotal))}</td></tr>`;
  });
  return {
    ...storeValues(store),
    customer_name: o.customerName,
    order_number: String(o.number),
    order_date: dateFormat(store.locale, store.timezone)(o.createdAt),
    order_items: `<table width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;font-size:15px;">${rows.join("")}</table>`,
    subtotal: money(o.subtotal),
    shipping_cost: money(o.shippingCost),
    // Empty when there is none, so {{#discount}} can leave the line out.
    discount: Number(o.discount) ? `-${money(o.discount)}` : "",
    total: money(o.total),
    shipping_address: address.flatMap((line) => (line ? [escapeHtml(line)] : [])).join("<br>"),
    payment_method: o.paymentMethod ?? "",
    payment_instructions: paymentInstructions(o, store),
    carrier: o.carrier ?? "",
    tracking_number: o.trackingNumber ?? "",
    refund_amount: o.refunds[0] ? money(o.refunds[0].amount) : "",
    refunded_total: money(o.refundedTotal),
  };
}

/** A made-up order, for previews and test emails. */
export const sampleValues = (store: StoreContext): Values =>
  orderValues(
    {
      number: 1001, customerName: "Ana Reyes", currency: store.currency, createdAt: new Date(),
      subtotal: "75", shippingCost: "5", discount: "10", total: "70", refundedTotal: "25",
      // Unpaid, so a preview shows how to pay; payment_method still shows what a paid order says.
      payment: "pending", paymentMethod: "Bank transfer", carrier: "DHL", trackingNumber: "JD014600003828",
      shippingAddress: { recipient: null, line1: "120 Congress Avenue", line2: "Apt 4", postalCode: "78701", city: "Austin", region: "TX", country: "US" },
      items: [
        { title: "Canvas tote", optionValues: ["Natural"], quantity: 2, lineTotal: "50" },
        { title: "Enamel mug", optionValues: [], quantity: 1, lineTotal: "25" },
      ],
      refunds: [{ amount: "25" }],
    },
    store,
  );

/** Null when the template was never published, or something in it can't be made into an email. `extra` adds values, such as a return's. */
async function makeEmail(tx: Prisma.TransactionClient, template: { key: string; trigger: string }, order: FullOrder, store: StoreContext, extra: Values = {}) {
  const text = await publishedText(tx, template.key);
  if (!text || !order.email) return null;
  const layout = await layoutHtml(tx);
  try {
    const email = render(template.trigger as Trigger, text, layout, { ...orderValues(toDetail(order), store), ...extra });
    return { kind: template.key, orderId: order.id, toEmail: order.email, subject: email.subject, text: email.text, html: await withImages(email.html) };
  } catch (err) {
    // An order must never fail because of its email.
    console.error(`[mail] could not make ${template.key} for order ${order.number}`, err);
    return null;
  }
}

/**
 * Queue every email that is switched on for this step. They are saved in the same transaction as the order
 * change, so there is never one without the other. Nothing happens when the buyer gave no address.
 */
export async function queueOrderEmails(tx: Prisma.TransactionClient, step: OrderStep | ReturnStep, order: FullOrder, store: StoreContext, extra: Values = {}): Promise<void> {
  if (!order.email) return;
  const templates = await tx.emailTemplate.findMany({ where: { trigger: step, enabled: true, deletedAt: null }, orderBy: [{ createdAt: "asc" }, { key: "asc" }], select: { key: true, trigger: true } });
  for (const template of templates) {
    const data = await makeEmail(tx, template, order, store, extra);
    if (data) await tx.emailMessage.create({ data });
  }
}

/** The emails staff can send from the order page. */
export const manualTemplates = (tx: Prisma.TransactionClient) =>
  tx.emailTemplate.findMany({ where: { trigger: MANUAL, enabled: true, deletedAt: null }, orderBy: { name: "asc" }, select: { key: true, name: true } });

export async function sendManualEmail(tx: Prisma.TransactionClient, key: string, order: FullOrder, store: StoreContext) {
  const template = await tx.emailTemplate.findFirst({ where: { key, trigger: MANUAL, enabled: true, deletedAt: null }, select: { key: true, trigger: true } });
  if (!template) throw new NotFoundException({ code: "TEMPLATE_NOT_FOUND", message: "This email was switched off or deleted. Reload the page and choose another." });
  if (!order.email) throw new ConflictException({ code: "NO_ADDRESS", message: "This customer gave no email address." });
  // Locked, so pressing the button twice sends one.
  await tx.$queryRaw`SELECT id FROM "order" WHERE id = ${order.id} FOR UPDATE`;
  if (await tx.emailMessage.count({ where: { orderId: order.id, kind: key, createdAt: { gt: new Date(Date.now() - 60_000) } } })) {
    throw new ConflictException({ code: "EMAIL_JUST_SENT", message: "This email was sent a moment ago. Wait a minute before sending it once more." });
  }
  const data = await makeEmail(tx, template, order, store);
  if (!data) throw new ConflictException({ code: "EMAIL_NOT_MADE", message: "This email can't be sent. Check its template under Marketing." });
  return tx.emailMessage.create({ data, select: summaryFields });
}
