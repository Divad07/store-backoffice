/** Emails to affiliates: welcome, new sale, payout. They never say who bought. */
import type { Affiliate, AffiliatePayout, Prisma } from "@prisma/client";
import type { FullOrder } from "../orders/orders.js";
import { moneyFormat, type StoreContext } from "../store/store-settings.js";
import { layoutHtml, publishedText, render, storeValues, withImages, type AffiliateStep, type Values } from "./templates.js";

const money = (amount: string, currency: string, store: StoreContext) => moneyFormat(currency, store.locale)(amount);

const affiliateValues = (a: Affiliate, store: StoreContext): Values => ({
  ...storeValues(store),
  affiliate_name: a.name,
  affiliate_code: a.code ?? "",
  commission_rate: `${a.commissionRate.toString()}%`,
  // Empty when there is none, so {{#customer_discount}} can leave the line out.
  customer_discount: a.discountRate.isZero() ? "" : `${a.discountRate.toString()}%`,
});

/** A made-up affiliate, for previews and test emails. Holds the fields of all three. */
export const sampleAffiliateValues = (store: StoreContext): Values => ({
  ...storeValues(store),
  affiliate_name: "Maria Santos",
  affiliate_code: "MARIA10",
  commission_rate: "10%",
  customer_discount: "5%",
  order_number: "1001",
  commission: money("7.5", store.currency, store),
  payout_amount: money("120", store.currency, store),
  payout_method: "Bank transfer",
});

/** Queue every email that is switched on for this step, in the same transaction as what it is about. */
async function queue(tx: Prisma.TransactionClient, step: AffiliateStep, affiliate: Affiliate, values: Values): Promise<void> {
  if (!affiliate.email) return;
  const templates = await tx.emailTemplate.findMany({ where: { trigger: step, enabled: true, deletedAt: null }, orderBy: [{ createdAt: "asc" }, { key: "asc" }], select: { key: true } });
  if (!templates.length) return;
  const layout = await layoutHtml(tx);
  for (const { key } of templates) {
    const text = await publishedText(tx, key);
    if (!text) continue;
    const email = render(step, text, layout, values);
    await tx.emailMessage.create({ data: { kind: key, affiliateId: affiliate.id, toEmail: affiliate.email, subject: email.subject, text: email.text, html: await withImages(email.html) } });
  }
}

export const queueWelcomeEmail = (tx: Prisma.TransactionClient, affiliate: Affiliate, store: StoreContext) =>
  queue(tx, "affiliate_welcome", affiliate, affiliateValues(affiliate, store));

/** Nothing happens when the order has no affiliate. */
export async function queueSaleEmail(tx: Prisma.TransactionClient, order: FullOrder, store: StoreContext): Promise<void> {
  const sale = order.affiliateSale;
  if (!sale || sale.commission.isZero()) return;
  const affiliate = await tx.affiliate.findUniqueOrThrow({ where: { id: sale.affiliateId } });
  await queue(tx, "affiliate_sale", affiliate, { ...affiliateValues(affiliate, store), order_number: String(order.number), commission: money(sale.commission.toString(), order.currency, store) });
}

export const queuePayoutEmail = (tx: Prisma.TransactionClient, affiliate: Affiliate, payout: AffiliatePayout, store: StoreContext) =>
  queue(tx, "affiliate_payout", affiliate, { ...affiliateValues(affiliate, store), payout_amount: money(payout.amount.toString(), payout.currency, store), payout_method: payout.method ?? "" });
